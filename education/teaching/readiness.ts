import { EducationError, LocalOllamaProvider } from '../teacher';
import { LocalTeachingModel } from './localModel';
import type { TeachingModel } from './types';

type State = 'idle' | 'checking' | 'warming' | 'ready' | 'busy' | 'draining' | 'unavailable' | 'stopped';

function unavailable() {
  return new EducationError('OLLAMA_UNAVAILABLE', 'Local teaching is not ready.', 503);
}

/** One per student runtime. No learner state, polling loop or persistent keep-alive. */
export class ReadyTeachingModel implements TeachingModel {
  private readonly model: LocalTeachingModel;
  private readonly lifetime = new AbortController();
  private phase: State = 'idle';
  private retryAt = 0;
  private failures = 0;
  private lastSuccess = 0;
  private recovery?: NodeJS.Timeout;

  constructor(private readonly provider: Pick<LocalOllamaProvider, 'resident' | 'generate'> = new LocalOllamaProvider(),
    private readonly now = () => performance.now()) {
    this.model = new LocalTeachingModel(provider);
  }

  get state(): State { return this.phase; }

  private inspect(signal: AbortSignal) {
    return this.provider.resident(AbortSignal.any([signal, AbortSignal.timeout(2_000)]));
  }

  prepare(): void {
    if (!['idle', 'unavailable', 'draining'].includes(this.phase) || this.now() < this.retryAt) return;
    clearTimeout(this.recovery);
    this.phase = 'checking';
    void this.warm().catch(error => this.failed(error, false));
  }

  private async warm() {
    const { signal } = this.lifetime;
    await this.inspect(signal);
    signal.throwIfAborted();
    // Even a resident model may be stalled or draining. Prove structured generation once.
    this.phase = 'warming';
    const result = await this.model.generate('Return the requested JSON only.',
      'A lamp is on. Set lit to true.', signal, {
        type: 'object', required: ['lit'], additionalProperties: false,
        properties: { lit: { type: 'boolean', enum: [true] } },
      }, 32);
    signal.throwIfAborted();
    const proof = JSON.parse(result);
    if (proof?.lit !== true || Object.keys(proof).length !== 1) throw unavailable();
    this.ready();
  }

  private ready() {
    this.lastSuccess = this.now();
    this.failures = 0;
    this.phase = 'ready';
  }

  private failed(error: unknown, interrupted: boolean) {
    if (this.lifetime.signal.aborted) return;
    const drain = interrupted || (error instanceof EducationError && ['CANCELLED', 'TIMEOUT'].includes(error.code));
    this.phase = drain ? 'draining' : 'unavailable';
    const delay = Math.min(60_000, 5_000 * 2 ** Math.min(this.failures++, 4));
    this.retryAt = this.now() + delay;
    // At most one automatic synthetic recheck after an interrupted learner operation.
    // Preparation failures themselves are retried only on subsequent demand.
    if (interrupted) this.recovery = setTimeout(() => this.prepare(), delay + 1).unref();
  }

  async generate(system: string, payload: string, caller?: AbortSignal, schema?: Record<string, unknown>) {
    caller?.throwIfAborted();
    if (this.phase !== 'ready') {
      this.prepare();
      throw unavailable();
    }
    this.phase = 'busy';
    const signal = caller ? AbortSignal.any([caller, this.lifetime.signal]) : this.lifetime.signal;
    let dispatched = false;
    try {
      const resident = await this.inspect(signal);
      signal.throwIfAborted();
      if (resident === false || (resident === undefined && this.now() - this.lastSuccess >= 240_000)) {
        this.phase = 'idle';
        this.prepare();
        throw unavailable();
      }
      dispatched = true;
      const text = await this.model.generate(system, payload, signal, schema);
      signal.throwIfAborted();
      this.ready();
      return text;
    } catch (error) {
      if (this.phase === 'busy') {
        this.failed(error, dispatched && (signal.aborted || (error instanceof EducationError && error.code === 'TIMEOUT')));
      }
      throw error;
    }
  }

  stop(): void {
    this.phase = 'stopped';
    clearTimeout(this.recovery);
    this.lifetime.abort();
  }
}
