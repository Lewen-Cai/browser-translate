import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('~/messaging/client', async (orig) => ({
  // The rest of the module as it is: the translator asks it which failures are
  // configuration problems.
  ...((await orig()) as object),
  translateBatch: vi.fn(async (req: { segments: string[] }) => req.segments.map((s) => `译:${s}`)),
  abortTranslate: vi.fn(),
}));
vi.mock('./requestCaptionTracks', () => ({
  requestCaptionTracks: vi.fn(async () => ({
    source: 'bt-yt-captions-response',
    isLive: false,
    tracks: [{ baseUrl: 'u', languageCode: 'en' }],
  })),
}));
vi.mock('./fetchTranscript', async (orig) => {
  const actual = (await orig()) as object;
  return {
    ...actual,
    fetchTranscript: vi.fn(async () => [{ id: 0, startMs: 0, endMs: 5000, text: 'Hello' }]),
  };
});

import { createVideoSubTranslator, type VideoSubsStrings } from './index';
import { createYouTubeSite } from './sites/youtube';
import { DEFAULT_SUBTITLE_POSITION, DEFAULT_SUBTITLE_STYLE } from '~/core/subtitles/style';
import { requestCaptionTracks } from './requestCaptionTracks';
import { fetchTranscript } from './fetchTranscript';
import { translateBatch } from '~/messaging/client';
import { TranscriptTimeoutError } from './site';

const STRINGS: VideoSubsStrings = {
  titleOff: 'off',
  titleOn: 'on',
  noCaptions: 'nc',
  live: 'lv',
  failed: 'fail',
  loading: 'loading',
  timeout: 'timeout',
  translateError: 'not translated: {message}',
  placeholder: 'tr',
  dragHint: 'drag',
  subtitlesToggle: 'subs',
  source: 'Source',
  sourceOriginal: 'original',
  styleTitle: 'style',
  general: 'general',
  displayMode: 'mode',
  displayBilingual: 'bi',
  displayOriginalOnly: 'orig',
  displayTranslationOnly: 'trans',
  translationPosition: 'pos',
  positionAbove: 'above',
  positionBelow: 'below',
  backgroundOpacity: 'bg',
  mainSubtitle: 'main',
  translationSubtitle: 'translation',
  fontScale: 'size',
  color: 'color',
  fontFamily: 'font',
  fontDefault: 'default',
  fontWeight: 'weight',
  reset: 'reset',
  resetAll: 'reset all',
  back: 'back',
};

function make(overrides: { notify?: (m: string) => void; target?: string } = {}) {
  return createVideoSubTranslator({
    site: createYouTubeSite(),
    getTargetLang: () => overrides.target ?? 'zh-CN',
    strings: STRINGS,
    notify: overrides.notify ?? vi.fn(),
    concurrency: 1,
    getPosition: () => DEFAULT_SUBTITLE_POSITION,
    setPosition: vi.fn(),
    getStyle: () => DEFAULT_SUBTITLE_STYLE,
    setStyle: vi.fn(),
  });
}

/** The control-bar button opens the menu; the switch inside it starts translation. */
function subsSwitch(): HTMLElement {
  const host = document.querySelector<HTMLElement>('.bt-subs');
  const el = host?.shadowRoot?.querySelector<HTMLElement>('.switch');
  if (!el) throw new Error('subtitles switch not mounted');
  return el;
}

function openMenu(): void {
  document.querySelector<HTMLButtonElement>('.bt-subs-button')!.click();
}

function turnOn(): void {
  openMenu();
  subsSwitch().click();
}

const asrOnly = {
  source: 'bt-yt-captions-response',
  isLive: false,
  tracks: [{ baseUrl: 'u', languageCode: 'en', kind: 'asr' }],
};

const noTracks = { source: 'bt-yt-captions-response', isLive: false, tracks: [] };

/**
 * The shape of a well-translated talk, as YouTube gives it to a viewer with a
 * Chinese interface: sorted by the Chinese names, Arabic first, and the
 * viewer's own language switched on by the player itself.
 */
const manyTracks = {
  source: 'bt-yt-captions-response',
  isLive: false,
  activeVssId: '.zh-CN',
  activeLanguageCode: 'zh-CN',
  tracks: [
    { baseUrl: 'ar', languageCode: 'ar', vssId: '.ar', name: 'Arabic' },
    { baseUrl: 'en', languageCode: 'en', vssId: '.en', name: 'English' },
    { baseUrl: 'a', languageCode: 'en', kind: 'asr', vssId: 'a.en', name: 'English (auto-generated)' },
    { baseUrl: 'zh', languageCode: 'zh-CN', vssId: '.zh-CN', name: 'Chinese' },
  ],
};

function inMenu<T extends HTMLElement>(selector: string): T | null {
  const host = document.querySelector<HTMLElement>('.bt-subs');
  return host?.shadowRoot?.querySelector<T>(selector) ?? null;
}

/** The menu row that leads to the track list. */
const sourceEntry = () => inMenu('.source-entry');

/** Open the track list and pick one. */
function pickSource(id: string): void {
  sourceEntry()!.click();
  inMenu(`.source-option[data-id="${id}"]`)!.click();
}

/** The line over the picture: loading, or why translation stopped. */
function notice(): string {
  const el = inMenu('.notice');
  return el && el.dataset.empty !== 'true' ? el.textContent ?? '' : '';
}

/** Subtitle lines live in the overlay's shadow root. */
function subtitleLine(selector: string): string | undefined {
  const host = document.querySelector<HTMLElement>('.bt-subs');
  return host?.shadowRoot?.querySelector<HTMLElement>(selector)?.textContent ?? undefined;
}

/** Let queued microtasks (the chained awaits inside enable) settle. */
async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

beforeEach(() => {
  // Reset, not just clear: a test that changes what the bridge answers must not
  // leave that answer behind for the next one.
  vi.resetAllMocks();
  document.body.innerHTML =
    '<div id="movie_player">' +
    '<div class="ytp-right-controls"></div>' +
    '<video></video>' +
    '<div class="ytp-caption-window-container"><span class="ytp-caption-segment">Hello</span></div>' +
    '</div>';
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0 as unknown as number);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
});

describe('choosing the source track', () => {
  it('offers the tracks with the spoken language first and translates the original', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue(manyTracks as never);
    const t = make();
    await t.attachButton();
    openMenu();
    await flush();
    // The row shows the track in use; the list a page away has the spoken
    // language first, tagged, then a rule, then the rest.
    expect(sourceEntry()!.querySelector('.value')!.textContent).toBe('English');
    sourceEntry()!.click();
    const host = document.querySelector<HTMLElement>('.bt-subs')!.shadowRoot!;
    const options = [...host.querySelectorAll<HTMLElement>('.source-option')];
    expect(options.map((o) => [
      o.querySelector('.label')!.textContent,
      o.querySelector('.tag')?.textContent ?? null,
    ])).toEqual([
      ['English', 'original'],
      ['English (auto-generated)', 'original'],
      ['Arabic', null],
      ['Chinese', null],
    ]);
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'false']);
    expect(host.querySelectorAll('.source-rule')).toHaveLength(1);
    // Back to the main page to switch translation on.
    host.querySelector<HTMLElement>('.panel-header .icon-button')!.click();
    subsSwitch().click();
    await flush();
    expect(vi.mocked(fetchTranscript)).toHaveBeenLastCalledWith(
      expect.objectContaining({ vssId: '.en' }),
      expect.anything(),
    );
    t.teardown();
  });

  it('starts over from the track the reader picks', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue(manyTracks as never);
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    pickSource('.ar');
    await flush();
    expect(t.isOn()).toBe(true);
    expect(vi.mocked(fetchTranscript)).toHaveBeenLastCalledWith(
      expect.objectContaining({ vssId: '.ar' }),
      expect.anything(),
    );
    t.teardown();
  });

  it('drops a transcript that arrives after the reader picked another track', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue(manyTracks as never);
    let resolveFirst: (v: unknown) => void = () => {};
    vi.mocked(fetchTranscript)
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r as (v: unknown) => void; }))
      .mockResolvedValueOnce([{ id: 0, startMs: 0, endMs: 5000, text: 'Second' }]);
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    pickSource('.ar'); // while the first transcript is still on its way
    await flush();
    resolveFirst([{ id: 0, startMs: 0, endMs: 5000, text: 'First' }]);
    await flush();
    expect(subtitleLine('.line-main')).toBe('Second');
    // One translator, for the track the reader picked.
    expect(vi.mocked(translateBatch).mock.calls.flatMap((c) => (c[0] as { segments: string[] }).segments))
      .not.toContain('First');
    t.teardown();
  });

  it('does not start over when the reader picks the track already in use', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue(manyTracks as never);
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    const fetches = vi.mocked(fetchTranscript).mock.calls.length;
    pickSource('.en');
    await flush();
    expect(vi.mocked(fetchTranscript).mock.calls.length).toBe(fetches);
    expect(t.isOn()).toBe(true);
    t.teardown();
  });

  it('forgets the pick when the page moves to another video', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue(manyTracks as never);
    history.replaceState(null, '', '?v=first');
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    pickSource('.ar');
    await flush();
    t.disable();
    history.replaceState(null, '', '?v=second');
    subsSwitch().click();
    await flush();
    expect(vi.mocked(fetchTranscript)).toHaveBeenLastCalledWith(
      expect.objectContaining({ vssId: '.en' }),
      expect.anything(),
    );
    t.teardown();
    history.replaceState(null, '', location.pathname);
  });

  it('follows the original audio on an automatically dubbed video', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue({
      source: 'bt-yt-captions-response',
      isLive: false,
      originalAudioLang: 'en-US',
      tracks: [
        { baseUrl: 'ar', languageCode: 'ar', kind: 'asr', vssId: 'a.ar', name: 'Arabic (auto-generated)' },
        { baseUrl: 'de', languageCode: 'de', kind: 'asr', vssId: 'a.de', name: 'German (auto-generated)' },
        { baseUrl: 'en', languageCode: 'en', kind: 'asr', vssId: 'a.en', name: 'English (auto-generated)' },
      ],
    } as never);
    const t = make();
    await t.attachButton();
    openMenu();
    await flush();
    expect(sourceEntry()!.querySelector('.value')!.textContent).toBe('English (auto-generated)');
    sourceEntry()!.click();
    const host = document.querySelector<HTMLElement>('.bt-subs')!.shadowRoot!;
    const tagged = [...host.querySelectorAll<HTMLElement>('.source-option')]
      .filter((o) => o.querySelector('.tag'))
      .map((o) => o.dataset.id);
    expect(tagged).toEqual(['a.en']);
    t.teardown();
  });

  it('shows a single track too, with its page', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValue({
      ...asrOnly,
      tracks: [{ baseUrl: 'u', languageCode: 'de', kind: 'asr', vssId: 'a.de', name: 'German (auto-generated)' }],
    } as never);
    const t = make();
    await t.attachButton();
    openMenu();
    await flush();
    expect(sourceEntry()!.querySelector('.value')!.textContent).toBe('German (auto-generated)');
    sourceEntry()!.click();
    const option = inMenu('.source-option[data-id="a.de"]')!;
    expect(option.textContent).toContain('German (auto-generated)');
    expect(option.getAttribute('aria-checked')).toBe('true');
    // Picking the track already in use changes nothing.
    option.click();
    await flush();
    expect(sourceEntry()).not.toBeNull();
    t.teardown();
  });

});

describe('createVideoSubTranslator', () => {
  it('mounts the button (manual track present), enables, translates, injects, tears down', async () => {
    const t = make();
    await t.attachButton();
    const btn = document.querySelector<HTMLButtonElement>('.bt-subs-button');
    expect(btn).not.toBeNull();
    turnOn();
    await flush();
    expect(t.isOn()).toBe(true);
    // Both lines are ours: the transcript's own text on top, translation below.
    expect(subtitleLine('.line-main')).toBe('Hello');
    expect(subtitleLine('.line-translation')).toBe('译:Hello');
    t.teardown();
    expect(t.isOn()).toBe(false);
    expect(document.querySelector('.bt-subs')).toBeNull();
  });

  it.each(['en', 'en-GB', 'en-AU'])('translates English tracks even when the target is %s', async (target) => {
    const notify = vi.fn();
    const t = make({ target, notify });
    await t.attachButton();
    turnOn();
    await flush();
    expect(t.isOn()).toBe(true);
    expect(translateBatch).toHaveBeenCalledWith(expect.objectContaining({ targetLang: target }));
    expect(notify).not.toHaveBeenCalled();
    t.teardown();
  });

  it('mounts the button on a video that only has auto-generated captions', async () => {
    vi.mocked(requestCaptionTracks).mockResolvedValueOnce(asrOnly as never);
    const t = make();
    await t.attachButton();
    expect(document.querySelector('.bt-subs-button')).not.toBeNull();
  });

  it('removes a stale button left over from a previous video when the new one has no captions', async () => {
    document.querySelector('.ytp-right-controls')!.innerHTML =
      '<button class="ytp-button bt-yt-subs-button"></button>';
    vi.mocked(requestCaptionTracks).mockResolvedValueOnce(noTracks as never);
    const t = make();
    await t.attachButton();
    expect(document.querySelector('.bt-subs-button')).toBeNull();
  });

  it('mounts the button anyway when the up-front probe fails (graceful fallback)', async () => {
    vi.mocked(requestCaptionTracks).mockRejectedValueOnce(new Error('bridge timeout'));
    const t = make();
    await t.attachButton();
    expect(document.querySelector('.bt-subs-button')).not.toBeNull();
  });

  it('reads the captions afresh on enable, so a track switched on since is seen', async () => {
    const t = make();
    await t.attachButton();
    const before = vi.mocked(requestCaptionTracks).mock.calls.length;
    turnOn();
    await flush();
    expect(vi.mocked(requestCaptionTracks).mock.calls.length).toBeGreaterThan(before);
    expect(t.isOn()).toBe(true);
    t.disable(); // tear down the injector observer so it doesn't leak into later tests
  });

  it('reports no captions when a fallback-mounted button is clicked on a video without any', async () => {
    vi.mocked(requestCaptionTracks)
      .mockRejectedValueOnce(new Error('bridge timeout')) // probe fails → button mounts
      .mockResolvedValue(noTracks as never); // every later read → nothing to translate
    const notify = vi.fn();
    const t = make({ notify });
    await t.attachButton();
    turnOn();
    await flush();
    expect(notify).toHaveBeenCalledWith('nc');
    expect(t.isOn()).toBe(false);
  });

  it('does not start translation if toggled off during the transcript-fetch gap', async () => {
    let resolveFetch: (v: unknown) => void = () => {};
    vi.mocked(fetchTranscript).mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveFetch = r as (v: unknown) => void;
        }),
    );
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    expect(t.isOn()).toBe(true);
    t.disable(); // user toggles off while fetchTranscript is pending
    expect(t.isOn()).toBe(false);
    resolveFetch([{ id: 0, startMs: 0, endMs: 5000, text: 'Hello' }]);
    await flush();
    expect(t.isOn()).toBe(false);
    expect(document.querySelector('.bt-yt-translation')).toBeNull();
    expect(vi.mocked(translateBatch)).not.toHaveBeenCalled();
  });

  it('notifies failed when transcript fetch fails', async () => {
    vi.mocked(fetchTranscript).mockRejectedValueOnce(new Error('timedtext fetch failed: 404'));
    const notify = vi.fn();
    const t = make({ notify });
    await t.attachButton();
    turnOn();
    await flush();
    expect(notify).toHaveBeenCalledWith('fail');
    expect(t.isOn()).toBe(false);
  });

  it('says over the picture why it stopped, instead of switching off silently', async () => {
    vi.mocked(fetchTranscript).mockRejectedValueOnce(new Error('boom'));
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    expect(t.isOn()).toBe(false);
    expect(notice()).toBe('fail');
    t.teardown();
  });

  it('says YouTube did not answer when the transcript never came', async () => {
    vi.mocked(fetchTranscript).mockRejectedValueOnce(new TranscriptTimeoutError());
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    expect(t.isOn()).toBe(false);
    expect(notice()).toBe('timeout');
    t.teardown();
  });

  it('says why lines stay untranslated, and keeps translating', async () => {
    vi.mocked(translateBatch).mockRejectedValue(new Error('Key rejected'));
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const t = make();
    await t.attachButton();
    turnOn();
    await settle();
    expect(vi.mocked(translateBatch)).toHaveBeenCalledTimes(1);
    expect(notice()).toBe(''); // one refusal: the retry may yet work
    // The retry comes with the next playback tick.
    document.querySelector('video')!.dispatchEvent(new Event('timeupdate'));
    await settle();
    expect(vi.mocked(translateBatch)).toHaveBeenCalledTimes(2);
    expect(notice()).toBe('not translated: Key rejected');
    expect(t.isOn()).toBe(true);
    t.teardown();
  });

  it('shows that subtitles are loading until the transcript arrives', async () => {
    let resolveFetch!: (cues: { id: number; startMs: number; endMs: number; text: string }[]) => void;
    vi.mocked(fetchTranscript).mockImplementationOnce(() => new Promise((r) => { resolveFetch = r; }));
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    expect(notice()).toBe('loading');
    resolveFetch([{ id: 0, startMs: 0, endMs: 5000, text: 'Hello' }]);
    await flush();
    expect(t.isOn()).toBe(true);
    expect(notice()).toBe('');
    t.teardown();
  });

  it('takes the loading line down when the reader switches off while waiting', async () => {
    vi.mocked(fetchTranscript).mockImplementationOnce(() => new Promise(() => {}));
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    expect(notice()).toBe('loading');
    subsSwitch().click();
    await flush();
    expect(notice()).toBe('');
    t.teardown();
  });

  it('fetches a transcript once per video and track, however often it is switched on', async () => {
    vi.mocked(fetchTranscript).mockResolvedValue([{ id: 0, startMs: 0, endMs: 5000, text: 'Hello' }]);
    const t = make();
    await t.attachButton();
    turnOn();
    await flush();
    subsSwitch().click(); // off
    await flush();
    subsSwitch().click(); // on again
    await flush();
    expect(t.isOn()).toBe(true);
    expect(vi.mocked(fetchTranscript)).toHaveBeenCalledTimes(1);
    t.teardown();
  });
});
