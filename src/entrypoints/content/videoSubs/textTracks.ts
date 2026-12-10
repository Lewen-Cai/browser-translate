import { attachSpeakers } from '~/core/subtitles/speaker';
import type { Cue } from '~/core/subtitles/types';

/**
 * Reading captions the browser has already parsed.
 *
 * A `<track>` element is the standard way a page ships subtitles, and by the
 * time we look the browser has fetched and parsed the WebVTT for us. That makes
 * this the cheapest transcript source there is — no network, no parser of our
 * own, and it works on any player that uses the platform rather than painting
 * captions itself.
 */

/** Track kinds that carry what is being said, as opposed to chapters or metadata. */
const SPOKEN_KINDS = ['subtitles', 'captions'];

/**
 * The track to translate. A showing track is the reader's own choice and wins;
 * otherwise the first spoken-word track, whatever its language, since a page
 * that ships one track ships the one it has.
 */
export function pickTextTrack(tracks: TextTrackList | null | undefined): TextTrack | null {
  if (!tracks) return null;
  const all = [...(tracks as unknown as Iterable<TextTrack>)];
  const spoken = all.filter((t) => SPOKEN_KINDS.includes(t.kind));
  return spoken.find((t) => t.mode === 'showing') ?? spoken[0] ?? null;
}

/**
 * Pull every cue out of a track.
 *
 * The cues are only populated once the track has been loaded, which the browser
 * does lazily — a track left `disabled` never loads at all. Switching it to
 * `hidden` starts that load without putting the site's own captions on screen,
 * which matters because we draw our own; the wait below is for the load to
 * land. The mode is restored afterwards so a reader who had captions showing
 * still has them.
 */
export async function cuesFromTextTrack(track: TextTrack, timeoutMs = 4000): Promise<Cue[]> {
  const previousMode = track.mode;
  if (track.mode === 'disabled') track.mode = 'hidden';

  await waitForCues(track, timeoutMs);
  // Leave a track we woke up in `hidden`, not back in `disabled`: the browser
  // would drop the cues again, and this same track is about to be read on every
  // seek. A track the reader had showing is left showing.
  if (previousMode === 'showing') track.mode = 'showing';
  return readTextTrack(track);
}

/** Every cue the track holds right now. */
function readTextTrack(track: TextTrack): Cue[] {
  const list = track.cues;
  if (!list) return [];
  const cues = [...(list as unknown as Iterable<TextTrackCue>)]
    .map((cue, i) => ({
      id: i,
      startMs: Math.round(cue.startTime * 1000),
      endMs: Math.round(cue.endTime * 1000),
      text: cueText(cue).trim(),
    }))
    .filter((c) => c.text.length > 0);
  return attachSpeakers(cues);
}

/** How often a track is looked at for new cues. */
const WATCH_INTERVAL_MS = 500;

/**
 * Keep reading a track that is still being written.
 *
 * A live stream's captions arrive with the video, a few seconds at a time, and
 * players that load captions segment by segment do the same on a recording.
 * Read once, such a track gives the few lines that had arrived when the reader
 * switched translation on, and the subtitles stop there. This calls back with
 * the whole track whenever it has changed, until the returned function is
 * called.
 *
 * It looks on a timer as well as on `cuechange`: that event is about which cues
 * are on screen, not about cues being added, and a track the player has hidden
 * fires it irregularly if at all.
 */
export function watchTextTrack(
  track: TextTrack,
  onChange: (cues: Cue[]) => void,
  intervalMs = WATCH_INTERVAL_MS,
): () => void {
  // Empty, so the first look always reports: cues may have arrived between the
  // first read and the start of watching.
  let seen = '';
  const look = () => {
    const now = signature(track);
    if (now === seen) return;
    seen = now;
    onChange(readTextTrack(track));
  };
  const timer = setInterval(look, intervalMs);
  track.addEventListener?.('cuechange', look);
  return () => {
    clearInterval(timer);
    track.removeEventListener?.('cuechange', look);
  };
}

/**
 * Enough of a track to tell that it changed, without reading every cue: cues
 * are added at the end and trimmed from the front, and a recogniser revises
 * the newest one in place.
 */
function signature(track: TextTrack): string {
  const list = track.cues;
  const count = list?.length ?? 0;
  if (!list || count === 0) return '0';
  const first = list[0]!;
  const last = list[count - 1]!;
  return `${count}|${first.startTime}|${last.startTime}|${last.endTime}|${cueText(last)}`;
}

function waitForCues(track: TextTrack, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now();
    const check = () => {
      if ((track.cues?.length ?? 0) > 0 || Date.now() - started >= timeoutMs) return resolve();
      setTimeout(check, 100);
    };
    check();
  });
}

/**
 * A cue's words. VTTCue carries `text`, which may hold the voice and styling
 * tags WebVTT allows (`<v Speaker>`, `<i>`); those are markup, not speech, so
 * they come out before the line is translated.
 */
function cueText(cue: TextTrackCue): string {
  const raw = (cue as VTTCue).text;
  if (typeof raw !== 'string') return '';
  return raw.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
}
