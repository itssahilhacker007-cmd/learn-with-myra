import type { Express, Request, Response } from 'express';
import { composeSignal } from '../shared/composeSignal';

const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';
export const DEFAULT_MODEL = 'qwen3.5:4b';
const ALLOWED_MODELS = new Set([DEFAULT_MODEL, 'qwen3.5:9b']);
const TEACHER_INSTRUCTION = 'You are a patient teacher helping a Standard 5 learner. Explain clearly, use age-appropriate examples, and say when you are unsure. Reply in the language requested by the learner.';

/** Trusted backend options only. The internal HTTP prototype cannot set these. */
export type LocalGenerationOptions = { systemInstruction?: string; maxOutputTokens?: number; format?: Record<string, unknown> };

// Tags are small; a bounded 512-token chat reply needs far less than 256 KiB.
const MAX_TAGS_BODY_BYTES = 64 * 1024;
const MAX_CHAT_BODY_BYTES = 256 * 1024;

function cancelResponseBody(response: globalThis.Response): void {
  // Begin cleanup without waiting for a faulty stream; preserve the HTTP error.
  try { void response.body?.cancel().catch(() => {}); } catch { /* Preserve the original error. */ }
}

async function readBoundedJson(response: globalThis.Response, maxBytes: number, signal: AbortSignal): Promise<unknown> {
  if (!response.body) throw new EducationError('INVALID_RESPONSE', 'The local model returned an empty body.', 502);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let abortReading!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {
    abortReading = () => {
      void reader.cancel().catch(() => {});
      reject(new DOMException('Body reading was aborted.', 'AbortError'));
    };
  });
  signal.addEventListener('abort', abortReading, { once: true });
  try {
    if (signal.aborted) abortReading();
    while (true) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      if (value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new EducationError('INVALID_RESPONSE', 'The local model response exceeded the byte limit.', 502);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    let decoded: string;
    try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new EducationError('INVALID_RESPONSE', 'The local model returned invalid response bytes.', 502); }
    return JSON.parse(decoded) as unknown;
  } finally {
    signal.removeEventListener('abort', abortReading);
    reader.releaseLock();
  }
}

export type EducationalMessage = { role: 'user' | 'assistant'; content: string };
export type EducationalInput = { message: string; history?: EducationalMessage[]; model?: string };
export type EducationalResult = { explanation: string; model: string; latencyMs: number; inputTokens: number; outputTokens: number; tokensPerSecond: number | null };

export class EducationError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message);
  }
}

export interface EducationalProvider {
  generate(model: string, messages: EducationalMessage[], signal?: AbortSignal): Promise<EducationalResult>;
}

export class LocalOllamaProvider implements EducationalProvider {
  constructor(private readonly fetcher: typeof fetch = fetch, private readonly timeoutMs = 120_000) {}

  private checkProxy(): void {
    // Node can proxy fetch() when this opt-in is enabled. Fail closed rather than
    // allowing a local model request to travel through an environment proxy.
    if (process.env.NODE_USE_ENV_PROXY === '1' || process.env.NODE_OPTIONS?.includes('--use-env-proxy')
      || process.execArgv.includes('--use-env-proxy')) {
      throw new EducationError('PROXY_CONFIGURED', 'Local model requests cannot use environment proxy mode.', 503);
    }
  }

  /** A residency snapshot is advisory. Only a successful chat proves readiness. */
  async resident(signal: AbortSignal): Promise<boolean | undefined> {
    this.checkProxy();
    const response = await this.fetcher(`${OLLAMA_ORIGIN}/api/ps`, {
      signal, redirect: 'error',
    });
    if (!response.ok) {
      cancelResponseBody(response);
      if ([404, 405, 501].includes(response.status)) return undefined;
      throw new EducationError('OLLAMA_UNAVAILABLE', 'Local model status unavailable.', 503);
    }
    const data = await readBoundedJson(response, MAX_TAGS_BODY_BYTES, signal) as { models?: { name?: string }[] };
    if (!Array.isArray(data?.models)) throw new EducationError('INVALID_RESPONSE', 'Invalid model status.', 502);
    return data.models.some(item => item?.name === DEFAULT_MODEL);
  }

  async generate(model: string, messages: EducationalMessage[], callerSignal?: AbortSignal, options?: LocalGenerationOptions): Promise<EducationalResult> {
    this.checkProxy();
    const started = Date.now();
    const { signal, timedOut, cancelledByCaller, cleanup } = composeSignal({ signal: callerSignal, timeoutMs: this.timeoutMs });
    try {
      const listed = await this.fetcher(`${OLLAMA_ORIGIN}/api/tags`, { signal, redirect: 'error' });
      if (!listed.ok) {
        cancelResponseBody(listed);
        throw new EducationError('OLLAMA_UNAVAILABLE', 'The local model service is unavailable.', 503);
      }
      const catalogue = await readBoundedJson(listed, MAX_TAGS_BODY_BYTES, signal) as { models?: Array<{ name?: string }> };
      if (!Array.isArray(catalogue.models)) throw new EducationError('INVALID_RESPONSE', 'The local model list was invalid.', 502);
      if (!catalogue.models.some((item) => item?.name === model)) {
        throw new EducationError('MODEL_UNAVAILABLE', `The selected local model (${model}) is not installed.`, 503);
      }

      const response = await this.fetcher(`${OLLAMA_ORIGIN}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: options?.systemInstruction ?? TEACHER_INSTRUCTION }, ...messages], stream: false, think: false,
          ...(options?.format ? { format: options.format } : {}), options: { num_predict: Math.max(1, Math.min(512, options?.maxOutputTokens ?? 256)) } }),
        signal,
        redirect: 'error',
      });
      if (response.status === 404) {
        cancelResponseBody(response);
        throw new EducationError('MODEL_UNAVAILABLE', `The selected local model (${model}) is not installed.`, 503);
      }
      if (!response.ok) {
        cancelResponseBody(response);
        throw new EducationError('OLLAMA_ERROR', `The local model returned HTTP ${response.status}.`, 502);
      }
      const data = await readBoundedJson(response, MAX_CHAT_BODY_BYTES, signal) as {
        model?: string; done?: boolean; message?: { role?: string; content?: string; tool_calls?: unknown[] };
        prompt_eval_count?: number; eval_count?: number; eval_duration?: number;
      };
      if (data?.model !== model || data.done !== true || data.message?.role !== 'assistant'
        || typeof data.message.content !== 'string' || !data.message.content.trim() || data.message.content.length > 8_000
        || (data.message.tool_calls !== undefined && (!Array.isArray(data.message.tool_calls) || data.message.tool_calls.length > 0))) {
        throw new EducationError('INVALID_RESPONSE', 'The local model returned an invalid text response.', 502);
      }
      const outputTokens = Number.isFinite(data.eval_count) ? data.eval_count! : 0;
      const duration = Number.isFinite(data.eval_duration) ? data.eval_duration! : 0;
      return {
        explanation: data.message.content.trim(), model, latencyMs: Date.now() - started,
        inputTokens: Number.isFinite(data.prompt_eval_count) ? data.prompt_eval_count! : 0,
        outputTokens, tokensPerSecond: duration > 0 ? Math.round(outputTokens * 1e11 / duration) / 100 : null,
      };
    } catch (error) {
      if (error instanceof EducationError) throw error;
      if (cancelledByCaller()) throw new EducationError('CANCELLED', 'The request was cancelled.', 499);
      if (timedOut()) throw new EducationError('TIMEOUT', 'The local model took too long to respond.', 504);
      if (error instanceof SyntaxError) throw new EducationError('INVALID_RESPONSE', 'The local model returned invalid JSON.', 502);
      throw new EducationError('OLLAMA_UNAVAILABLE', 'Could not reach the local model service.', 503);
    } finally {
      cleanup();
    }
  }
}

function validateInput(value: unknown): { model: string; messages: EducationalMessage[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new EducationError('INVALID_REQUEST', 'Expected a JSON object.', 400);
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !['message', 'history', 'model'].includes(key))) {
    throw new EducationError('INVALID_REQUEST', 'Unsupported request field.', 400);
  }
  if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 2_000) {
    throw new EducationError('INVALID_REQUEST', 'Message must contain 1 to 2000 characters.', 400);
  }
  const model = input.model === undefined ? DEFAULT_MODEL : input.model;
  if (typeof model !== 'string' || !ALLOWED_MODELS.has(model)) throw new EducationError('INVALID_REQUEST', 'Choose an approved local model.', 400);
  const history = input.history === undefined ? [] : input.history;
  if (!Array.isArray(history) || history.length > 6 || history.some((item) => !item || typeof item !== 'object'
    || Array.isArray(item) || Object.keys(item).some((key) => !['role', 'content'].includes(key))
    || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string'
    || !item.content.trim() || item.content.length > 1_000)) {
    throw new EducationError('INVALID_REQUEST', 'History must contain at most six short text messages.', 400);
  }
  return { model, messages: [...history as EducationalMessage[], { role: 'user', content: input.message.trim() }] };
}

export class EducationalChatService {
  private busy = false;
  constructor(private readonly provider: EducationalProvider = new LocalOllamaProvider()) {}

  async chat(input: unknown, signal?: AbortSignal): Promise<EducationalResult> {
    const { model, messages } = validateInput(input);
    if (this.busy) throw new EducationError('BUSY', 'The local model is handling another request. Try again shortly.', 409);
    this.busy = true;
    try {
      return await this.provider.generate(model, messages, signal);
    } finally {
      this.busy = false;
    }
  }
}

export function registerEducationalRoutes(app: Express, service = new EducationalChatService()): void {
  app.post('/api/education/chat', async (req: Request, res: Response) => {
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      res.json(await service.chat(req.body, controller.signal));
    } catch (error) {
      if (res.writableEnded || res.destroyed) return;
      const failure = error instanceof EducationError ? error : new EducationError('INTERNAL', 'The educational request failed.', 500);
      res.status(failure.status).json({ error: { code: failure.code, message: failure.message } });
    } finally {
      res.removeListener('close', onClose);
    }
  });
}
