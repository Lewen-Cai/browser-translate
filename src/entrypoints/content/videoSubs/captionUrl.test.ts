import { describe, it, expect } from 'vitest';
import { buildCaptionUrl, findPot, findTrack } from './captionUrl';

const base = 'https://www.youtube.com/api/timedtext?v=VID&ei=x&caps=asr&lang=en&fmt=srv3';
const signed = (v: string | null, pot = 'TOKEN', potc = '1') =>
  `/api/timedtext?${v ? `v=${v}&` : ''}lang=en&pot=${pot}&potc=${potc}`;

describe('findPot', () => {
  it("takes the token off the player's caption URLs", () => {
    expect(findPot([signed('VID')], 'VID')).toEqual({ pot: 'TOKEN', potc: '1' });
  });

  it('passes over URLs without one', () => {
    expect(findPot(['/api/timedtext?v=VID&lang=en', signed('VID', 'LATER')], 'VID')?.pot).toBe('LATER');
    expect(findPot(['/api/timedtext?v=VID&lang=en'], 'VID')).toBeNull();
  });

  it("never takes a token minted for another video, such as an ad's", () => {
    expect(findPot([signed('AD')], 'VID')).toBeNull();
    expect(findPot([signed('AD', 'ADTOKEN'), signed('VID')], 'VID')?.pot).toBe('TOKEN');
  });

  it('accepts a URL that names no video', () => {
    expect(findPot([signed(null)], 'VID')?.pot).toBe('TOKEN');
  });

  it('ignores anything that is not a URL', () => {
    expect(findPot([undefined, 42, 'http://[bad'], 'VID')).toBeNull();
  });
});

describe('findTrack', () => {
  const tracks = [
    { baseUrl: 'de', languageCode: 'de', vssId: '.de' },
    { baseUrl: 'en-asr', languageCode: 'en', kind: 'asr', vssId: 'a.en' },
    { baseUrl: 'en', languageCode: 'en', vssId: '.en' },
  ];

  it('takes the exact track, then the same language and kind', () => {
    expect(findTrack(tracks, 'en', 'a.en', 'asr')?.baseUrl).toBe('en-asr');
    expect(findTrack(tracks, 'en', '.en.gone', undefined)?.baseUrl).toBe('en');
    expect(findTrack(tracks, 'en', undefined, 'asr')?.baseUrl).toBe('en-asr');
  });

  it('never falls back to another language', () => {
    expect(findTrack(tracks, 'fr', undefined, undefined)).toBeUndefined();
  });
});

describe('buildCaptionUrl', () => {
  it('asks for json3 as the web player, signed with the token', () => {
    const url = new URL(buildCaptionUrl(base, { pot: 'TOKEN', potc: '1' }, {
      device: 'cbr=Chrome&cbrver=140.0&cos=Windows&ignored=x',
      clientVersion: '2.20261128.00.00',
    }));
    const p = url.searchParams;
    expect(p.get('fmt')).toBe('json3');
    expect(p.get('c')).toBe('WEB');
    expect(p.get('cplayer')).toBe('UNIPLAYER');
    expect(p.get('pot')).toBe('TOKEN');
    expect(p.get('potc')).toBe('1');
    expect(p.get('cbr')).toBe('Chrome');
    expect(p.get('cos')).toBe('Windows');
    expect(p.get('ignored')).toBeNull();
    expect(p.get('cver')).toBe('2.20261128.00.00');
    // The track's own parameters stay.
    expect(p.get('v')).toBe('VID');
    expect(p.get('caps')).toBe('asr');
  });

  it('leaves out what it was not given', () => {
    const p = new URL(buildCaptionUrl(base, { pot: 'TOKEN', potc: null })).searchParams;
    expect(p.has('potc')).toBe(false);
    expect(p.has('cver')).toBe(false);
    expect(p.has('cbr')).toBe(false);
  });
});
