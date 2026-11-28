import {
  type TranslateOptions,
  type TranslationChunk,
  type TranslationProvider,
  TranslationProviderError,
} from './types';
import { ThinkFilter, stripThinking } from './thinkFilter';

export interface OpenAIProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  customHeaders?: Record<string, string>;
  /** Extra top-level request-body fields (e.g. provider-specific thinking control). */
  extraBody?: Record<string, unknown>;
}

export class OpenAICompatibleProvider implements TranslationProvider {
  readonly id = 'openai-compatible';
  private readonly endpoint: string;

  constructor(private readonly cfg: OpenAIProviderConfig) {
    this.endpoint = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  }

  async *translate(opts: TranslateOptions): AsyncIterable<TranslationChunk> {
    // extraBody is spread FIRST so it can never override model/stream/messages.
    const body = {
      ...this.cfg.extraBody,
      model: this.cfg.model,
      stream: opts.stream,
      ...(opts.temperature !== undefined && { temperature: opts.temperature }),
      ...(opts.maxTokens !== undefined && { max_tokens: opts.maxTokens }),
      messages: [
        { role: 'system', content: opts.systemPrompt },
        { role: 'user', content: opts.userPrompt },
      ],
    };

    let response: Response;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...this.cfg.customHeaders,
      };
      if (this.cfg.apiKey) {
        headers['Authorization'] = `Bearer ${this.cfg.apiKey}`;
      }
      response = await fetch(this.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: opts.signal,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        throw new TranslationProviderError({ kind: 'aborted', message: 'Request aborted', retryable: false });
      }
      throw new TranslationProviderError({ kind: 'network', message: (e as Error).message, retryable: true });
    }

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    if (opts.stream) {
      const filter = new ThinkFilter();
      for await (const chunk of parseStream(response)) {
        const delta = filter.push(chunk.delta) + (chunk.done ? filter.flush() : '');
        if (chunk.done && filter.unfinished) throw unfinishedReasoning();
        if (delta || chunk.done) yield { delta, done: chunk.done };
      }
    } else {
      const json = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const text = stripThinking(json?.choices?.[0]?.message?.content ?? '');
      if (text === null) throw unfinishedReasoning();
      yield { delta: text, done: true };
    }
  }
}

/**
 * The answer stopped inside its reasoning block — the model ran out of tokens
 * while still thinking — so there is nothing to show. An error, rather than an
 * empty translation that would look like success and be cached as one.
 */
function unfinishedReasoning(): TranslationProviderError {
  return new TranslationProviderError({
    kind: 'parse',
    message: 'The answer ended while the model was still reasoning',
    retryable: false,
  });
}

/**
 * How the OpenAI-compatible servers we know say a model is not (or no longer)
 * offered: OpenAI's `model_not_found`, Groq's `model_decommissioned`, and the
 * plain wording of the rest ("Model Not Exist", "The model `x` does not
 * exist", "model not found").
 */
const MODEL_GONE_CODE = /model_(not_found|decommissioned|not_exist)/i;
const MODEL_GONE_TEXT = /\bmodel\b.*\b(not[ _]?found|not[ _]?exist|does not exist|no such|decommissioned|deprecated|retired|no longer|not available|unavailable)/i;

export function isModelGoneError(status: number, code: string, message: string): boolean {
  if (status !== 400 && status !== 404 && status !== 410) return false;
  return MODEL_GONE_CODE.test(code) || MODEL_GONE_TEXT.test(message);
}

async function parseErrorResponse(response: Response): Promise<TranslationProviderError> {
  let message = `HTTP ${response.status}`;
  let code = '';
  try {
    const json = await response.json() as { error?: { message?: unknown; code?: unknown; type?: unknown } };
    if (json?.error?.message) message = String(json.error.message).slice(0, 200);
    code = `${String(json?.error?.code ?? '')} ${String(json?.error?.type ?? '')}`;
  } catch {
    // body not JSON
  }
  const kind = response.status === 401 || response.status === 403 ? 'auth'
    : response.status === 429 ? 'rate-limit'
    : response.status >= 500 ? 'server'
    : isModelGoneError(response.status, code, message) ? 'model-gone'
    : 'unknown';
  const retryable = kind === 'rate-limit' || kind === 'server';
  return new TranslationProviderError({ kind, message, retryable, status: response.status });
}

async function* parseStream(response: Response): AsyncIterable<TranslationChunk> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new TranslationProviderError({ kind: 'parse', message: 'No response body', retryable: false });
  }
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          yield { delta: '', done: true };
          return;
        }
        try {
          const json = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
          const delta: string = json?.choices?.[0]?.delta?.content ?? '';
          if (delta) yield { delta, done: false };
        } catch {
          // ignore unparseable line (some providers send keepalives)
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  // stream ended without [DONE]
  yield { delta: '', done: true };
}
