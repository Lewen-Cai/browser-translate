import { backgroundMessages } from './catalogs';
import type { Locale } from './localeInfo';
import type { ProviderError } from '~/core/providers/types';

/**
 * What a failure is called in the reader's language.
 *
 * The sentence is ours and localized; what the server itself said stays as it
 * said it, in brackets, and only where it adds something: a status code, or
 * the server's own words when the sentence alone would be too vague to act
 * on. A browser's "Failed to fetch" never does, and is left out.
 *
 * Technical terms — Base URL, API Key, HTTP — stay in English in every
 * language: they are what the settings fields are called, and what anyone
 * configuring an API reads in its documentation.
 */

/** Chinese and Japanese bracket an aside with full-width marks; the rest with ASCII. */
export function asideBrackets(locale: Locale): readonly [string, string] {
  return locale === 'zh-CN' || locale === 'zh-TW' || locale === 'ja' ? ['（', '）'] : [' (', ')'];
}

/** `text`, with `aside` bracketed after it when there is one. */
export function withAside(text: string, aside: string | undefined, locale: Locale): string {
  if (!aside) return text;
  const [open, close] = asideBrackets(locale);
  return `${text}${open}${aside}${close}`;
}

export interface Failure {
  /** A provider error's kind, `timeout`, or `not-found` (nothing at the address). */
  kind: ProviderError['kind'] | 'timeout' | 'not-found';
  status?: number;
  /** A free service, which has no key to get wrong. */
  keyless?: boolean;
  /** What the server said, if anything. */
  detail?: string;
}

export interface DescribeOptions {
  /** Put the status code in the brackets. Off where it is shown beside the text already. */
  withStatus?: boolean;
}

function sentence(failure: Failure, locale: Locale): string {
  const m = backgroundMessages[locale];
  switch (failure.kind) {
    case 'network': return m.errorNetwork;
    case 'aborted':
    case 'timeout': return m.errorTimeout;
    case 'rate-limit': return m.errorRateLimit;
    case 'server': return m.errorServer;
    case 'auth': return failure.keyless ? m.errorRefused : m.errorAuth;
    case 'parse': return m.errorBadResponse;
    case 'model-gone': return m.errorModelGone;
    case 'not-found': return m.errorNotFound;
    case 'unknown': return m.errorUnknown;
  }
}

/** The server's words are worth showing for these; for the rest the sentence says it all. */
const KEEPS_DETAIL = new Set<Failure['kind']>(['auth', 'unknown', 'not-found', 'model-gone']);

export function describeFailure(failure: Failure, locale: Locale, options: DescribeOptions = {}): string {
  const { withStatus = true } = options;
  const parts: string[] = [];
  if (withStatus && failure.status) parts.push(`HTTP ${failure.status}`);
  const detail = failure.detail?.trim();
  // A detail that only repeats the status ("HTTP 500", "Google: HTTP 500")
  // adds nothing; nor does a refusal from a free service, which has no key
  // for the server's words to be about.
  if (
    detail
    && KEEPS_DETAIL.has(failure.kind)
    && !(failure.kind === 'auth' && failure.keyless)
    && !/^(?:[\w ]+: )?HTTP \d{3}$/.test(detail)
  ) {
    parts.push(detail.length > 200 ? `${detail.slice(0, 200)}…` : detail);
  }
  return withAside(sentence(failure, locale), parts.join(' · ') || undefined, locale);
}

/** The failure an HTTP status reports, for answers that are not otherwise classified. */
export function failureKindForStatus(status: number): Failure['kind'] {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not-found';
  if (status === 429) return 'rate-limit';
  if (status >= 500) return 'server';
  return 'unknown';
}
