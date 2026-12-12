import { cuesFromTextTrack, pickTextTrack, watchTextTrack } from '../textTracks';
import { findControls } from '../controlBar';
import type { SiteMatcher, SiteProbe, SubtitleSite } from '../site';
import type { Cue } from '~/core/subtitles/types';

/**
 * Any page with an HTML5 video that carries its own caption track.
 *
 * This is the adapter that makes the feature about video rather than about
 * YouTube. A `<track>` is the standard way a page ships captions, the browser
 * has already parsed it, and reading the cues out costs one property access —
 * so anywhere a player uses one, subtitles work with no site-specific code at
 * all. Zoom's recordings and most video.js and Video-embed players land here.
 *
 * The overlay attaches to the video's own offset parent rather than to a named
 * container: every player wraps its video in something positioned, because it
 * has to draw controls over the picture itself.
 */

/** Players whose wrapper is worth preferring over a bare offset parent. */
const KNOWN_WRAPPERS = '.video-js, .vjs-tech ~ *, .plyr, .jwplayer, .video-container';

export function createGenericSite(): SubtitleSite {
  return {
    id: 'generic',
    selectors: {
      // Resolved live: the wrapper is found from the video, and the video may
      // not exist yet when the adapter is built.
      player: `${KNOWN_WRAPPERS}, [data-bt-player]`,
      controls: '.vjs-control-bar, .plyr__controls, .jw-controlbar, [data-bt-controls]',
      // Only the containers a known player draws its captions in. A page whose
      // markup we cannot name is left alone: ours goes over the picture either
      // way, and hiding the wrong element would take part of the player with it.
      nativeCaptions: '.vjs-text-track-display, .plyr__captions, .jw-captions',
      autohideClass: 'vjs-user-inactive',
    },
    button: {
      container: '.vjs-control-bar, .plyr__controls, .jw-controlbar',
      // Beside the player's own fullscreen control, which is reliably the last
      // one, so ours lands among the settings rather than after everything.
      before: '.vjs-fullscreen-control, .plyr__control[data-plyr="fullscreen"], .jw-icon-fullscreen',
      // A player we do not recognise: its bar is looked for by its fullscreen
      // control, and without one the button goes in the corner of the
      // picture rather than nowhere — the menu is only reachable through it.
      fallback: 'player-corner',
      place: 'end',
      width: '40px',
    },

    findVideo: () => findVideo(),

    // One page, one recording, in every player this adapter is meant for. A
    // site that swaps media in place gets its own adapter, where the key can
    // say so.
    mediaKey: () => location.pathname + location.search,

    // A player builds its captions after its video, so waiting for the video
    // alone would probe into the gap between the two and get a "no" that is
    // then believed for good.
    readyToProbe: () => {
      const video = findVideo();
      return Boolean(video && (video.textTracks.length > 0 || video.querySelector('track')));
    },

    async probe(): Promise<SiteProbe> {
      const video = findVideo();
      if (!video) return { kind: 'none' };
      markPlayer(video);
      const track = pickTextTrack(video.textTracks);
      if (!track) {
        // Tracks are declared in the markup but their cues load lazily, and a
        // player may add the track only once playback starts. Absent tracks
        // this early are not proof there are none.
        return video.textTracks.length === 0 && !video.querySelector('track')
          ? { kind: 'none' }
          : { kind: 'unknown' };
      }
      return { kind: 'ready', languageCode: track.language || undefined };
    },

    async fetchTranscript(): Promise<Cue[]> {
      const video = findVideo();
      if (!video) throw new Error('no video');
      markPlayer(video);
      const track = pickTextTrack(video.textTracks);
      if (!track) throw new Error('no caption track');
      return cuesFromTextTrack(track);
    },

    // A live stream's track grows as it plays, and so does the track of a
    // player that fetches captions alongside the video segments.
    watchTranscript(onChange) {
      const track = pickTextTrack(findVideo()?.textTracks);
      return track ? watchTextTrack(track, onChange) : () => {};
    },
  };
}

/**
 * The video being watched, on a page with more than one: the biggest of those
 * that have captions. A talk is often a speaker video beside a slides video,
 * and the reader may make the slides the bigger of the two; going by size
 * alone would put the subtitles on the slides and read captions from a video
 * that has none.
 */
function findVideo(): HTMLVideoElement | null {
  // The browser maintains this live collection. Avoid a fresh selector scan
  // and array allocation on every poll when there are zero or one videos.
  const live = document.getElementsByTagName('video');
  if (live.length <= 1) return live[0] ?? null;
  const videos = Array.from(live);
  const captioned = videos.filter(hasCaptions);
  return biggest(captioned.length > 0 ? captioned : videos);
}

function hasCaptions(video: HTMLVideoElement): boolean {
  // A `<track>` declared in the markup counts before the browser has loaded
  // it; a track a player added from script only shows in `textTracks`.
  return pickTextTrack(video.textTracks) !== null
    || video.querySelector('track:not([kind]), track[kind="subtitles"], track[kind="captions"]') !== null;
}

function biggest(videos: HTMLVideoElement[]): HTMLVideoElement {
  return videos.reduce((best, v) =>
    v.clientWidth * v.clientHeight > best.clientWidth * best.clientHeight ? v : best);
}

/**
 * Mark the element the overlay should attach to, so a plain CSS selector can
 * find it later. The wrapper differs per player and can only be found from the
 * video outwards, but the UI takes a selector — this is the join between them.
 *
 * For a player we know only by its fullscreen control, the wrapper is the one
 * that holds the controls as well as the video, and the controls' row is
 * marked too: the overlay measures the bar so the subtitles and the menu sit
 * clear of it, and it can only measure what is inside its own wrapper.
 */
function markPlayer(video: HTMLVideoElement): void {
  const known = video.closest<HTMLElement>(KNOWN_WRAPPERS);
  const found = known ? null : findControls(video);
  const wrapper = known
    ?? found?.player
    ?? (video.offsetParent as HTMLElement | null)
    ?? video.parentElement;
  markOnly('data-bt-player', wrapper);
  markOnly('data-bt-controls', found?.player ? found.row : null);
}

/** Put a marker on this element and take it off any other. */
function markOnly(attribute: string, el: Element | null): void {
  for (const marked of document.querySelectorAll(`[${attribute}]`)) {
    if (marked !== el) marked.removeAttribute(attribute);
  }
  el?.setAttribute(attribute, '');
}

export const genericMatcher: SiteMatcher = {
  // Last in the list, so a site with an adapter of its own is never handled
  // here. Whether this page actually has a video is probe()'s question.
  matches: () => true,
  create: createGenericSite,
};
