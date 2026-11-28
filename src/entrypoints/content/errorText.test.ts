import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { errorText } from './errorText';
import { TranslationRequestError } from '~/messaging/client';
import { MESSAGES } from '~/i18n/strings';

describe('errorText', () => {
  beforeEach(() => vi.stubGlobal('chrome', { runtime: { id: 'abc' } }));
  afterEach(() => vi.unstubAllGlobals());

  it('passes on what the background already worded', () => {
    expect(errorText(new TranslationRequestError('已本地化的原因', 'network'), 'zh-CN')).toBe('已本地化的原因');
  });

  it('words a timeout here, where it happened', () => {
    expect(errorText(new TranslationRequestError('Batch timeout', 'timeout'), 'zh-CN')).toBe(MESSAGES['zh-CN'].errorTimeout);
  });

  it('asks for a page reload once the extension has been reloaded', () => {
    expect(errorText(new Error('Extension context invalidated.'), 'ja')).toBe(MESSAGES.ja.cardRefreshNeeded);
    vi.stubGlobal('chrome', { runtime: {} });
    expect(errorText(new Error('anything'), 'en')).toBe(MESSAGES.en.cardRefreshNeeded);
  });

  it('falls back to a plain "failed" for anything else, never raw English', () => {
    expect(errorText(new TypeError('Cannot read properties of undefined'), 'de')).toBe(MESSAGES.de.translateFailed);
  });
});
