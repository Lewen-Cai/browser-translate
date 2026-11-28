import { describe, it, expect, vi, afterEach } from 'vitest';
import { baseLanguage, fetchTranscript, pickTrack, spokenLanguage, trackId } from './fetchTranscript';
import type { CaptionTrack } from './bridgeProtocol';

describe('pickTrack', () => {
  it('prefers a manual track over asr', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'a', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'b', languageCode: 'en' },
    ];
    expect(pickTrack(tracks)?.baseUrl).toBe('b');
  });
  it('uses the asr track when that is all the video has', () => {
    const tracks: CaptionTrack[] = [{ baseUrl: 'a', languageCode: 'fr', kind: 'asr' }];
    expect(pickTrack(tracks)?.baseUrl).toBe('a');
  });
  it('picks among asr tracks when every track is auto-generated', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'ja-asr', languageCode: 'ja', kind: 'asr' },
    ];
    expect(pickTrack(tracks)?.baseUrl).toBe('en-asr');
  });
  it('returns null for no tracks', () => {
    expect(pickTrack([])).toBeNull();
  });

  it('takes the displayed track when nothing says what the video speaks', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar' },
      { baseUrl: 'fr', languageCode: 'fr', vssId: '.fr' },
      { baseUrl: 'es', languageCode: 'es', vssId: '.es' },
    ];
    expect(pickTrack(tracks, { activeVssId: '.fr' })?.baseUrl).toBe('fr');
  });

  it('prefers the manual track in the spoken language over a displayed asr one', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
      { baseUrl: 'en', languageCode: 'en', vssId: '.en' },
    ];
    expect(pickTrack(tracks, { activeVssId: 'a.en' })?.baseUrl).toBe('en');
  });

  it('ignores the first track YouTube switched on by itself', () => {
    // A viewer with a Chinese interface on an English talk without Chinese
    // captions: YouTube turns captions on, in the first language of its list.
    const tracks: CaptionTrack[] = [
      { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar' },
      { baseUrl: 'km', languageCode: 'km', vssId: '.km' },
      { baseUrl: 'ja', languageCode: 'ja', vssId: '.ja' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
      { baseUrl: 'en', languageCode: 'en', vssId: '.en.eEY6OEpapPo' },
    ];
    const pref = { activeVssId: '.ar', activeLanguageCode: 'ar', targetLang: 'zh-CN' };
    expect(pickTrack(tracks, pref)?.baseUrl).toBe('en');
  });

  it('takes English over a displayed track when nothing else says what the video speaks', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'de', languageCode: 'de', vssId: '.de' },
      { baseUrl: 'en', languageCode: 'en', vssId: '.en' },
    ];
    expect(pickTrack(tracks, { activeVssId: '.de', targetLang: 'zh-CN' })?.baseUrl).toBe('en');
    // Not when English is what it is being translated into.
    expect(pickTrack(tracks, { activeVssId: '.de', targetLang: 'en' })?.baseUrl).toBe('de');
  });

  it('picks the active language (manual only) when no vssId match', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'ar', languageCode: 'ar' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'en', languageCode: 'en' },
    ];
    expect(pickTrack(tracks, { activeLanguageCode: 'en' })?.baseUrl).toBe('en');
  });

  it('uses the asr language as a hint to pick the original-language manual track', () => {
    // First track is an unrelated language (Arabic); original spoken language is
    // English (asr). The manual English track is the better source of the two.
    const tracks: CaptionTrack[] = [
      { baseUrl: 'ar', languageCode: 'ar' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'en', languageCode: 'en' },
    ];
    expect(pickTrack(tracks)?.baseUrl).toBe('en');
  });

  it('uses the asr track when the spoken language has no manual track', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'ja', languageCode: 'ja' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr' },
    ];
    // A Japanese translation is not the video's own words; the ASR track is.
    expect(pickTrack(tracks)?.baseUrl).toBe('en-asr');
  });

  it('matches a regional manual track to the asr language', () => {
    // The order YouTube gives a viewer with a Chinese interface: by the Chinese
    // name, so Albanian and Arabic come first.
    const tracks: CaptionTrack[] = [
      { baseUrl: 'sq', languageCode: 'sq', vssId: '.sq' },
      { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar' },
      { baseUrl: 'de', languageCode: 'de', vssId: '.de' },
      { baseUrl: 'en-US', languageCode: 'en-US', vssId: '.en-US' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
    ];
    expect(pickTrack(tracks)?.baseUrl).toBe('en-US');
  });

  it('prefers the exact asr language over a regional variant', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'en-GB', languageCode: 'en-GB' },
      { baseUrl: 'en', languageCode: 'en' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr' },
    ];
    expect(pickTrack(tracks)?.baseUrl).toBe('en');
  });

  it('ignores a displayed track already in the target language', () => {
    // YouTube switches on the viewer's own language by itself.
    const tracks: CaptionTrack[] = [
      { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar' },
      { baseUrl: 'en', languageCode: 'en', vssId: '.en' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
      { baseUrl: 'zh-CN', languageCode: 'zh-CN', vssId: '.zh-CN' },
    ];
    const pref = { activeVssId: '.zh-CN', activeLanguageCode: 'zh-CN', targetLang: 'zh-CN' };
    expect(pickTrack(tracks, pref)?.baseUrl).toBe('en');
  });

  it('keeps to the spoken language whatever track the player shows', () => {
    const tracks: CaptionTrack[] = [
      { baseUrl: 'en', languageCode: 'en', vssId: '.en' },
      { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
      { baseUrl: 'fr', languageCode: 'fr', vssId: '.fr' },
    ];
    expect(pickTrack(tracks, { activeVssId: '.fr', targetLang: 'zh-CN' })?.baseUrl).toBe('en');
  });

  describe('with dubbed audio tracks', () => {
    // YouTube's automatic dubbing: one asr track per dubbed language, listed by
    // the viewer's interface language, Arabic first.
    const autoDubbed: CaptionTrack[] = [
      { baseUrl: 'ar', languageCode: 'ar', kind: 'asr', vssId: 'a.ar' },
      { baseUrl: 'de', languageCode: 'de', kind: 'asr', vssId: 'a.de' },
      { baseUrl: 'ja', languageCode: 'ja', kind: 'asr', vssId: 'a.ja' },
      { baseUrl: 'en', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
    ];

    it('takes the asr track of the original audio, not the first one listed', () => {
      expect(pickTrack(autoDubbed, { originalAudioLang: 'en-US' })?.baseUrl).toBe('en');
    });

    it("falls back to YouTube's default track when the original is not marked", () => {
      expect(pickTrack(autoDubbed, { defaultVssId: 'a.en', targetLang: 'zh-CN' })?.baseUrl).toBe('en');
    });

    it('takes a manual track in the original language over the asr one', () => {
      const tracks: CaptionTrack[] = [
        { baseUrl: 'zh-Hans', languageCode: 'zh-Hans', vssId: '.zh-Hans' },
        { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar' },
        { baseUrl: 'en', languageCode: 'en', vssId: '.en' },
        { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
      ];
      // The default audio here is a dub in the viewer's language; the default
      // caption track follows it. Neither says anything about the original.
      const pref = { originalAudioLang: 'en-US', defaultVssId: '.zh-Hans', targetLang: 'zh-CN' };
      expect(pickTrack(tracks, pref)?.baseUrl).toBe('en');
    });

    it('marks only the original language as spoken', () => {
      expect(spokenLanguage(autoDubbed, 'en-US')).toBe('en');
      // Several asr tracks and no original marked: no language can be trusted.
      expect(spokenLanguage(autoDubbed)).toBeNull();
    });
  });

  describe('without an asr track', () => {
    it('takes the only manual track', () => {
      const tracks: CaptionTrack[] = [{ baseUrl: 'zh-CN', languageCode: 'zh-CN' }];
      expect(pickTrack(tracks, { targetLang: 'zh-CN' })?.baseUrl).toBe('zh-CN');
    });

    it('passes over the only manual track when it is in the target language', () => {
      // Dubbed, nothing marked original: several asr tracks, one manual
      // translation into the viewer's language.
      const tracks: CaptionTrack[] = [
        { baseUrl: 'zh', languageCode: 'zh-CN', vssId: '.zh-CN' },
        { baseUrl: 'a.ja', languageCode: 'ja', kind: 'asr', vssId: 'a.ja' },
        { baseUrl: 'a.en', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
      ];
      expect(pickTrack(tracks, { defaultVssId: 'a.en', targetLang: 'zh-CN' })?.baseUrl).toBe('a.en');
    });

    it("takes YouTube's default when it is not the target language", () => {
      const tracks: CaptionTrack[] = [
        { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar' },
        { baseUrl: 'ko', languageCode: 'ko', vssId: '.ko' },
      ];
      expect(pickTrack(tracks, { defaultVssId: '.ko', targetLang: 'zh-CN' })?.baseUrl).toBe('ko');
    });

    it("passes over a default and a first track in the target language", () => {
      const tracks: CaptionTrack[] = [
        { baseUrl: 'zh-TW', languageCode: 'zh-TW', vssId: '.zh-TW' },
        { baseUrl: 'ja', languageCode: 'ja', vssId: '.ja' },
        { baseUrl: 'zh-CN', languageCode: 'zh-CN', vssId: '.zh-CN' },
      ];
      expect(pickTrack(tracks, { defaultVssId: '.zh-CN', targetLang: 'zh-CN' })?.baseUrl).toBe('ja');
    });
  });
});

describe('track helpers', () => {
  it('reduces a language code to its base', () => {
    expect(baseLanguage('en-US')).toBe('en');
    expect(baseLanguage('zh-CN')).toBe('zh');
    expect(baseLanguage('fil')).toBe('fil');
  });

  it("uses YouTube's vssId as the track id, and builds one without it", () => {
    expect(trackId({ baseUrl: '', languageCode: 'en', vssId: '.en' })).toBe('.en');
    expect(trackId({ baseUrl: '', languageCode: 'en', kind: 'asr' })).toBe('a.en');
    expect(trackId({ baseUrl: '', languageCode: 'de' })).toBe('.de');
  });

  it('reads the spoken language off the asr track', () => {
    expect(spokenLanguage([
      { baseUrl: '', languageCode: 'de' },
      { baseUrl: '', languageCode: 'en-US', kind: 'asr' },
    ])).toBe('en');
    expect(spokenLanguage([{ baseUrl: '', languageCode: 'de' }])).toBeNull();
  });
});

describe('fetchTranscript', () => {
  afterEach(() => vi.restoreAllMocks());
  it('fetches the exact track and parses the body into cues', async () => {
    const body = JSON.stringify({
      events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'Hi' }] }],
    });
    const fetchText = vi.fn().mockResolvedValue(body);
    const cues = await fetchTranscript({ languageCode: 'en', vssId: 'a.en', kind: 'asr' }, fetchText);
    expect(fetchText).toHaveBeenCalledWith('en', { vssId: 'a.en', kind: 'asr' });
    expect(cues).toEqual([{ id: 0, startMs: 0, endMs: 1000, text: 'Hi' }]);
  });
  it('propagates fetcher errors', async () => {
    const fetchText = vi.fn().mockRejectedValue(new Error('bridge timeout'));
    await expect(fetchTranscript({ languageCode: 'en' }, fetchText)).rejects.toThrow('bridge timeout');
  });
  it('returns [] for an empty body', async () => {
    const fetchText = vi.fn().mockResolvedValue('');
    expect(await fetchTranscript({ languageCode: 'en' }, fetchText)).toEqual([]);
  });
});
