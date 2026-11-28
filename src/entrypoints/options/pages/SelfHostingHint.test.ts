import { describe, it, expect } from 'vitest';
import { SELF_HOSTING_GUIDE } from '~/core/update/github';

describe('SELF_HOSTING_GUIDE', () => {
  it('links to the guide in this repository', () => {
    expect(SELF_HOSTING_GUIDE).toMatch(/^https:\/\/github\.com\/[^/]+\/browser-translate\/blob\/main\/readmes\/develop\/self-hosting\.md$/);
  });
});

describe('asideBrackets', () => {
  it('uses full-width brackets for Chinese and Japanese, ASCII elsewhere', async () => {
    const { asideBrackets } = await import('~/i18n/errors');
    expect(asideBrackets('zh-CN')).toEqual(['（', '）']);
    expect(asideBrackets('ja')).toEqual(['（', '）']);
    expect(asideBrackets('en')).toEqual([' (', ')']);
    expect(asideBrackets('ko')).toEqual([' (', ')']);
  });
});
