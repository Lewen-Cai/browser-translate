export interface TranslateOptions {
  systemPrompt: string;
  userPrompt: string;          // the complete, final user message — sent verbatim
  temperature?: number;        // omit → provider uses its own default
  maxTokens?: number;
  stream: boolean;
  signal?: AbortSignal;
}

export interface TranslationChunk {
  delta: string;                   // incremental text
  done: boolean;                   // true on the final chunk
}

export interface ProviderError {
  /** `model-gone`: the provider no longer offers the model (retired, renamed, never existed). */
  kind: 'auth' | 'network' | 'rate-limit' | 'server' | 'aborted' | 'parse' | 'model-gone' | 'unknown';
  message: string;
  retryable: boolean;
  status?: number;
  /**
   * The service takes no key, so an `auth` refusal is a block, not a bad key —
   * and must not be reported as one. Set by the free translation services.
   */
  keyless?: boolean;
}

export interface TranslationProvider {
  readonly id: string;
  translate(opts: TranslateOptions): AsyncIterable<TranslationChunk>;
}

export class TranslationProviderError extends Error {
  constructor(public readonly info: ProviderError) {
    super(info.message);
    this.name = 'TranslationProviderError';
  }
}
