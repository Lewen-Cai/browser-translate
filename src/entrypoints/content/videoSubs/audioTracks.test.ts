import { describe, it, expect } from 'vitest';
import { originalAudioLanguage, parseXtags } from './audioTracks';

// Real `xtags` values from a video with YouTube's automatic dubbing.
const ORIGINAL_EN_US = 'ChEKBWFjb250EghvcmlnaW5hbAoICgNkcmMSATEKDQoEbGFuZxIFZW4tVVM';
const AUTO_DUBBED_AR = 'ChQKBWFjb250EgtkdWJiZWQtYXV0bwoKCgRsYW5nEgJhcg';
const AUTO_DUBBED_DE_DE = 'ChQKBWFjb250EgtkdWJiZWQtYXV0bwoNCgRsYW5nEgVkZS1ERQ';

describe('parseXtags', () => {
  it('reads the key/value pairs', () => {
    expect(parseXtags(ORIGINAL_EN_US)).toEqual({ acont: 'original', drc: '1', lang: 'en-US' });
    expect(parseXtags(AUTO_DUBBED_DE_DE)).toEqual({ acont: 'dubbed-auto', lang: 'de-DE' });
  });

  it('returns nothing for input that is not xtags', () => {
    expect(parseXtags('')).toEqual({});
    expect(parseXtags('%%%')).toEqual({});
    expect(parseXtags('aGVsbG8')).toEqual({}); // base64 of "hello", not a protobuf
  });
});

describe('originalAudioLanguage', () => {
  it('finds the original among dubbed tracks, wherever it is listed', () => {
    const formats = [
      { itag: 140, audioTrack: { id: 'ar.10' }, xtags: AUTO_DUBBED_AR },
      { itag: 140, audioTrack: { id: 'de-DE.10' }, xtags: AUTO_DUBBED_DE_DE },
      { itag: 140, audioTrack: { id: 'en-US.4' }, xtags: ORIGINAL_EN_US },
    ];
    expect(originalAudioLanguage(formats)).toBe('en-US');
  });

  it('is null for a video with a single audio track', () => {
    expect(originalAudioLanguage([{ itag: 140 }, { itag: 251 }])).toBeNull();
  });

  it('is null when no track is marked original', () => {
    expect(originalAudioLanguage([{ audioTrack: { id: 'ar.10' }, xtags: AUTO_DUBBED_AR }])).toBeNull();
  });

  it('is null for missing or malformed data', () => {
    expect(originalAudioLanguage(undefined)).toBeNull();
    expect(originalAudioLanguage({})).toBeNull();
    expect(originalAudioLanguage([{ audioTrack: { id: 'x' }, xtags: '%%%' }])).toBeNull();
  });
});
