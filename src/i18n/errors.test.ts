import { describe, it, expect } from 'vitest';
import { asideBrackets, describeFailure, failureKindForStatus, withAside } from './errors';
import { MESSAGES } from './strings';

describe('describeFailure', () => {
  it('words each kind of failure in the reader language', () => {
    expect(describeFailure({ kind: 'network' }, 'zh-CN')).toBe(MESSAGES['zh-CN'].errorNetwork);
    expect(describeFailure({ kind: 'timeout' }, 'ja')).toBe(MESSAGES.ja.errorTimeout);
    expect(describeFailure({ kind: 'aborted' }, 'en')).toBe(MESSAGES.en.errorTimeout);
    expect(describeFailure({ kind: 'parse' }, 'de')).toBe(MESSAGES.de.errorBadResponse);
  });

  it('never passes on a browser message such as "Failed to fetch"', () => {
    expect(describeFailure({ kind: 'network', detail: 'Failed to fetch' }, 'en')).toBe(MESSAGES.en.errorNetwork);
  });

  it('adds the status code, in the brackets the language uses', () => {
    expect(describeFailure({ kind: 'server', status: 503 }, 'en')).toBe(`${MESSAGES.en.errorServer} (HTTP 503)`);
    expect(describeFailure({ kind: 'server', status: 503 }, 'zh-CN')).toBe(`${MESSAGES['zh-CN'].errorServer}（HTTP 503）`);
    expect(describeFailure({ kind: 'server', status: 503 }, 'en', { withStatus: false })).toBe(MESSAGES.en.errorServer);
  });

  it("keeps the server's own words where the sentence alone would be too vague", () => {
    expect(describeFailure({ kind: 'auth', status: 401, detail: 'Invalid API Key' }, 'en'))
      .toBe(`${MESSAGES.en.errorAuth} (HTTP 401 · Invalid API Key)`);
    expect(describeFailure({ kind: 'unknown', status: 400, detail: 'context length exceeded' }, 'en'))
      .toBe(`${MESSAGES.en.errorUnknown} (HTTP 400 · context length exceeded)`);
    // Not where it would only repeat the status, nor for a kind that needs no more.
    expect(describeFailure({ kind: 'unknown', status: 400, detail: 'Google: HTTP 400' }, 'en'))
      .toBe(`${MESSAGES.en.errorUnknown} (HTTP 400)`);
    expect(describeFailure({ kind: 'rate-limit', status: 429, detail: 'Slow down' }, 'en'))
      .toBe(`${MESSAGES.en.errorRateLimit} (HTTP 429)`);
  });

  it('calls a free service refusing a block, not a bad key', () => {
    expect(describeFailure({ kind: 'auth', status: 403, keyless: true, detail: 'Google: HTTP 403' }, 'en'))
      .toBe(`${MESSAGES.en.errorRefused} (HTTP 403)`);
  });

  it('cuts a long server message short', () => {
    const text = describeFailure({ kind: 'unknown', detail: 'x'.repeat(500) }, 'en');
    expect(text.length).toBeLessThan(MESSAGES.en.errorUnknown.length + 210);
  });
});

describe('failureKindForStatus', () => {
  it('reads the common statuses', () => {
    expect(failureKindForStatus(401)).toBe('auth');
    expect(failureKindForStatus(403)).toBe('auth');
    expect(failureKindForStatus(404)).toBe('not-found');
    expect(failureKindForStatus(429)).toBe('rate-limit');
    expect(failureKindForStatus(502)).toBe('server');
    expect(failureKindForStatus(400)).toBe('unknown');
  });
});

describe('asides', () => {
  it('brackets per language, and adds nothing without an aside', () => {
    expect(asideBrackets('zh-TW')).toEqual(['（', '）']);
    expect(withAside('a', undefined, 'en')).toBe('a');
    expect(withAside('a', 'b', 'en')).toBe('a (b)');
  });
});

describe('the error sentences', () => {
  it('keep Base URL and API Key in English in every language', () => {
    for (const [locale, m] of Object.entries(MESSAGES)) {
      expect(m.errorNoBaseUrl, locale).toContain('Base URL');
      expect(m.errorNotFound, locale).toContain('Base URL');
      expect(m.errorNoKey, locale).toContain('API Key');
      expect(m.baseUrl, locale).toBe('Base URL');
      expect(m.apiKey, locale).toBe('API Key');
      expect(m.apiKeyOptional, locale).toMatch(/^API Key/);
      expect(m.includeApiKeys, locale).toMatch(/API Key/i);
    }
  });
});
