import { createCueTranslator } from './translateCues';
import {
  createSubtitlesUi,
  type SubtitleLines,
  type SubtitleUiStrings,
} from './subtitlesUi';
import { mountSubsButton, removeSubsButton, type SubsButtonHandle } from './button';
import { TranscriptTimeoutError, type SourceChoice, type SubtitleSite } from './site';
import { activeCue } from '~/core/subtitles/activeCue';
import { createCueAssembler } from '~/core/subtitles/rollingCues';
import type { Cue } from '~/core/subtitles/types';
import type { SubtitlePosition, SubtitleStyle } from '~/core/subtitles/style';
import { translateBatch, abortTranslate } from '~/messaging/client';
import type { TranslateBatchRequest } from '~/messaging/types';

export interface VideoSubsStrings extends SubtitleUiStrings {
  titleOff: string; titleOn: string; noCaptions: string;
  live: string; failed: string;
  /** Over the picture while the transcript is on its way. */
  loading: string;
  /** The site never sent the transcript; trying again later may work. */
  timeout: string;
  /** Lines keep failing to translate; `{message}` is the reason. */
  translateError: string;
}

/** How long a reason for stopping stays over the picture. */
const NOTICE_MS = 6000;

/**
 * How long a growing track has to stay unchanged before the sentence still
 * being written is taken as finished. Longer than the few seconds a live
 * stream's captions arrive in, so a stream that is merely between deliveries
 * is not mistaken for one that has stopped.
 */
const SETTLE_MS = 10_000;

/** The lines worth paying to translate: not a sentence that is still growing. */
function settledOnly(cues: Cue[]): Cue[] {
  return cues.filter((cue) => !cue.provisional);
}

export interface VideoSubTranslatorDeps {
  /** Which player this is. Everything site-shaped lives behind it. */
  site: SubtitleSite;
  getTargetLang: () => string;
  strings: VideoSubsStrings;
  /** Also told every reason translation stops, which the player shows too. */
  notify: (msg: string) => void;
  /** A failed translation, in the reader's language. */
  describeError?: (error: unknown) => string;
  concurrency: number;
  /** Read live so a settings change reaches an already-playing video. */
  getPosition: () => SubtitlePosition;
  setPosition: (next: SubtitlePosition) => void;
  getStyle: () => SubtitleStyle;
  setStyle: (next: SubtitleStyle) => void;
}

export interface VideoSubTranslator {
  attachButton: () => Promise<void>;
  disable: () => void;
  /** Stop translating and take the whole in-player UI back down. */
  teardown: () => void;
  isOn: () => boolean;
}

export function createVideoSubTranslator(deps: VideoSubTranslatorDeps): VideoSubTranslator {
  const { site } = deps;
  let on = false;
  let button: SubsButtonHandle | null = null;
  let attachment = 0;
  let translator: ReturnType<typeof createCueTranslator> | null = null;
  // The in-player UI outlives on/off: the menu that turns translation on lives
  // inside it, so it has to be there before there is anything to translate.
  let ui: ReturnType<typeof createSubtitlesUi> | null = null;
  let cues: Cue[] = [];
  let rafId = 0;
  let pumpTarget: HTMLVideoElement | null = null;
  let unwatch: (() => void) | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let enabledMediaKey = '';
  // Which enable() is current. Every await in enable() is followed by a check
  // against it: being "on" again is not enough, because switching the source
  // turns translation off and straight back on, and the run it replaced is
  // still waiting on its own transcript.
  let run = 0;
  // The source track: what the site offers, and what the reader picked. A pick
  // belongs to one video — the next one has its own tracks.
  let sources: SourceChoice | null = null;
  let picked: { mediaKey: string; id: string } | null = null;

  function pickedSource(): string | undefined {
    return picked && picked.mediaKey === site.mediaKey() ? picked.id : undefined;
  }

  function transcriptOptions() {
    const sourceId = pickedSource();
    return { ...(sourceId && { sourceId }), targetLang: deps.getTargetLang() };
  }

  async function loadSources(): Promise<void> {
    if (!site.listSources) return;
    const key = site.mediaKey();
    const next = await site.listSources(transcriptOptions()).catch(() => null);
    if (site.mediaKey() !== key) return; // the page moved on while we asked
    sources = next;
    ui?.refreshPanel();
  }

  function selectSource(id: string): void {
    // The track already in use: restarting would drop every translated cue
    // and pay for them again.
    if (id === (pickedSource() ?? sources?.selected)) return;
    picked = { mediaKey: site.mediaKey(), id };
    if (sources) sources = { ...sources, selected: id };
    // Already translating: start over from the new track.
    if (on) {
      disable();
      void enable();
    }
  }

  function currentTimeMs(): number {
    return Math.round((site.findVideo()?.currentTime ?? 0) * 1000);
  }

  // The lines to draw right now, straight from the transcript's own timing.
  // Stable closure so the overlay (created before the cues are fetched) always
  // sees the latest state.
  function getLines(): SubtitleLines | null {
    const cue = activeCue(currentTimeMs(), cues);
    if (!cue) return null;
    return {
      ...(cue.speaker && { speaker: cue.speaker }),
      original: cue.text,
      translation: translator?.get(cue.id) ?? null,
      failed: translator?.isFailed(cue.id) ?? false,
    };
  }

  function ensureUi(): ReturnType<typeof createSubtitlesUi> {
    if (ui) return ui;
    ui = createSubtitlesUi({
      selectors: site.selectors,
      getLines,
      getTargetLang: deps.getTargetLang,
      strings: deps.strings,
      getPosition: deps.getPosition,
      onPositionChange: deps.setPosition,
      getStyle: deps.getStyle,
      onStyleChange: deps.setStyle,
      isActive: () => on,
      onActiveChange: (next) => { if (next) void enable(); else disable(); },
      getSources: () => sources,
      onSourceChange: selectSource,
    });
    return ui;
  }

  function tick(): void {
    // The page moved to different media → drop everything, or the previous
    // video's cues would be drawn over the new one.
    if (on && site.mediaKey() !== enabledMediaKey) {
      disable();
      return;
    }
    ui?.refresh();
    rafId = requestAnimationFrame(tick);
  }

  async function enable(): Promise<void> {
    if (on) return;
    on = true;
    const mine = ++run;
    const stale = () => !on || mine !== run;
    enabledMediaKey = site.mediaKey();
    button?.setActive(true);

    // Show the subtitles immediately. Until the transcript arrives getLines()
    // returns null, and once it does the original shows straight away with the
    // "translating…" placeholder beneath it — the subtitle is never blank while
    // a translation is in flight.
    ensureUi().setActive(true);
    ui?.showNotice(deps.strings.loading);
    rafId = requestAnimationFrame(tick);

    const probe = await site.probe();
    if (stale()) return; // toggled off, or superseded, during the await
    if (probe.kind === 'live') { stop(deps.strings.live); return; }
    if (probe.kind === 'none') { stop(deps.strings.noCaptions); return; }

    // `unknown` goes ahead and asks. Some sites can only answer by fetching the
    // transcript, and doing that before the reader has asked for a translation
    // would be a request we have no business making on every page.
    let fetched: Cue[];
    try {
      fetched = await site.fetchTranscript(transcriptOptions());
    } catch (err) {
      if (stale()) return;
      stop(err instanceof TranscriptTimeoutError ? deps.strings.timeout : deps.strings.failed);
      return;
    }
    if (stale()) return; // toggled off, or superseded, during the await
    if (fetched.length === 0) { stop(deps.strings.noCaptions); return; }
    // A track that may still grow goes through the assembler, which turns
    // captions written word by word into sentences and holds back the one
    // still being written. A transcript that arrives whole is used as it is.
    const assembler = site.watchTranscript ? createCueAssembler() : null;
    cues = assembler ? assembler.update(fetched) : fetched;
    ui?.showNotice(null);

    translator = createCueTranslator({
      translateBatchFn: (req) => translateBatch(req as TranslateBatchRequest),
      abortFn: abortTranslate,
      getTargetLang: deps.getTargetLang,
      getCurrentTimeMs: currentTimeMs,
      getPlaybackRate: () => site.findVideo()?.playbackRate ?? 1,
      onUpdate: () => ui?.refresh(),
      onConfigError: (message) => stop(message),
      onTranslateError: (error) => {
        const message = deps.describeError?.(error) ?? (error instanceof Error ? error.message : String(error));
        deps.notify(message);
        ui?.showNotice(deps.strings.translateError.replace('{message}', () => message), NOTICE_MS);
      },
      concurrency: deps.concurrency,
    });
    translator.start(settledOnly(cues));

    if (assembler && site.watchTranscript) {
      const apply = (next: Cue[]) => {
        if (stale()) return;
        cues = next;
        translator?.update(settledOnly(cues));
        pump();
        ui?.refresh();
      };
      // Once the track has been still for a while, nothing more is coming for
      // the last sentence — the stream paused or ended, or the whole track
      // was there from the start.
      const scheduleSettle = () => {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => apply(assembler.settle()), SETTLE_MS);
      };
      unwatch = site.watchTranscript((raw) => {
        apply(assembler.update(raw));
        scheduleSettle();
      });
      scheduleSettle();
    }

    // Translation follows the playhead rather than draining the track, so it has
    // to be nudged as the video moves. timeupdate fires a few times a second,
    // which is plenty to keep the look-ahead window filled.
    pumpTarget = site.findVideo();
    pumpTarget?.addEventListener('timeupdate', pump);
    pumpTarget?.addEventListener('seeked', pump);
    pumpTarget?.addEventListener('ratechange', pump);
    pump();
  }

  function pump(): void {
    translator?.pump();
  }

  function detachPump(): void {
    pumpTarget?.removeEventListener('timeupdate', pump);
    pumpTarget?.removeEventListener('seeked', pump);
    pumpTarget?.removeEventListener('ratechange', pump);
    pumpTarget = null;
  }

  /**
   * Turn translation off and say why, over the picture. Switching itself off
   * without a word looks like the button is broken.
   */
  function stop(reason: string): void {
    deps.notify(reason);
    disable();
    ui?.showNotice(reason, NOTICE_MS);
  }

  function disable(): void {
    if (!on) return;
    on = false;
    run++;
    button?.setActive(false);
    cancelAnimationFrame(rafId);
    detachPump();
    unwatch?.();
    unwatch = null;
    clearTimeout(settleTimer);
    translator?.teardown();
    translator = null;
    cues = [];
    // The UI stays: its menu is how translation gets turned back on.
    ui?.setActive(false);
    ui?.showNotice(null);
  }

  function teardown(): void {
    attachment++;
    disable();
    ui?.teardown();
    ui = null;
  }

  async function attachButton(): Promise<void> {
    // Probe up front so the toggle is never offered on media that has nothing to
    // translate. Only a definite no hides it — a site that cannot tell yet gets
    // the button, and says so when it is pressed.
    const mine = ++attachment;
    const probe = await site.probe();
    if (mine !== attachment) return; // navigation or settings replaced this player
    if (probe.kind === 'none') {
      removeSubsButton();
      teardown();
      return;
    }
    if (site.button) {
      button = mountSubsButton(site.button, {
        titleOff: deps.strings.titleOff,
        titleOn: deps.strings.titleOn,
        // The button opens the menu rather than translating outright: the same
        // press has to reach the style settings, which are useless once the video
        // has moved on and the reader has to hunt for them.
        onToggle: () => {
          ensureUi().togglePanel();
          void loadSources(); // the player's captions may have changed since
        },
      }, site.selectors, site.findVideo());
      button.setActive(on);
    }
    ensureUi();
    void loadSources();
  }

  return { attachButton, disable, teardown, isOn: () => on };
}
