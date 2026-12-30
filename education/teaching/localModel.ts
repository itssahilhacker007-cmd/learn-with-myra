import { DEFAULT_MODEL, EducationError, LocalOllamaProvider } from '../teacher';
import type { TeachingModel } from './types';

let teachingInferenceBusy = false;

/** Backend-only adapter. No student DTO can select the model or system instruction. */
export class LocalTeachingModel implements TeachingModel {
  private readonly model: 'qwen3.5:4b' | 'qwen3.5:9b';
  constructor(
    private readonly provider: Pick<LocalOllamaProvider, 'generate'> = new LocalOllamaProvider(),
    options: { comparisonModel?: boolean } = {},
  ) {
    this.model = options.comparisonModel === true ? 'qwen3.5:9b' : DEFAULT_MODEL;
  }

  async generate(systemInstruction: string, userPayload: string, signal?: AbortSignal, schema?: Record<string, unknown>, maxOutputTokens = 512): Promise<string> {
    if (!systemInstruction || systemInstruction.length > 6_000 || !userPayload || userPayload.length > 10_000) {
      throw new EducationError('INVALID_REQUEST', 'The teaching context is too large.', 400);
    }
    if (teachingInferenceBusy) throw new EducationError('BUSY', 'The local model is handling another teaching request.', 409);
    teachingInferenceBusy = true;
    try {
      const result = await this.provider.generate(this.model, [{ role: 'user', content: userPayload }], signal,
        { systemInstruction, maxOutputTokens, format: schema });
      return result.explanation;
    } finally {
      teachingInferenceBusy = false;
    }
  }
}
