import { requestCaptionTracks } from '../requestCaptionTracks';
import { baseLanguage, fetchTranscript, pickTrack, spokenLanguage, trackId } from '../fetchTranscript';
import { fetchTranscriptText } from '../transcriptBridge';
import type { CaptionsResponse, CaptionTrack } from '../bridgeProtocol';
import type {
  SiteMatcher,
  SiteProbe,
  SourceChoice,
  SubtitleSite,
  TranscriptOptions,
} from '../site';
import type { Cue } from '~/core/subtitles/types';

/**
 * YouTube.
 *
 * The only adapter that does not read the page for its captions. The track list
 * comes from the player over the MAIN-world bridge, and the transcript through
 * the same bridge, requested as the player itself would — see
 * `requestCaptionTracks`, `transcriptBridge` and `captionUrl`.
 */

/** Transcripts kept per page, so turning translation off and on again, or
 *  switching back to a track, does not ask YouTube a second time. */
const TRANSCRIPT_CACHE_SIZE = 20;

export function createYouTubeSite(): SubtitleSite {
  // YouTube throttles its caption endpoint, and every request counts against
  // it. A transcript does not change while a page is open.
  const transcripts = new Map<string, Cue[]>();
  const videoId = () => new URLSearchParams(location.search).get('v') ?? '';

  // Read afresh every time: the reader may switch the player's captions, or the
  // player may only have loaded them, since the last look.
  async function captions(): Promise<CaptionsResponse | null> {
    try {
      return await requestCaptionTracks();
    } catch {
      return null; // bridge not ready / timed out
    }
  }

  function choose(found: CaptionsResponse, options: TranscriptOptions = {}): CaptionTrack | null {
    if (options.sourceId) {
      const picked = found.tracks.find((t) => trackId(t) === options.sourceId);
      if (picked) return picked;
    }
    return pickTrack(found.tracks, {
      activeVssId: found.activeVssId,
      activeLanguageCode: found.activeLanguageCode,
      defaultVssId: found.defaultVssId,
      targetLang: options.targetLang,
      originalAudioLang: found.originalAudioLang,
    });
  }

  return {
    id: 'youtube',
    selectors: {
      player: '#movie_player',
      nativeCaptions: '.ytp-caption-window-container',
      controls: '.ytp-chrome-bottom',
      autohideClass: 'ytp-autohide',
    },
    button: {
      container: '.ytp-right-controls',
      className: 'ytp-button',
      place: 'start',
      idleColor: '#fff',
      activeColor: '#3ea6ff',
      width: '48px',
    },

    findVideo: () => document.querySelector<HTMLVideoElement>('video.html5-main-video, video'),

    // YouTube swaps videos in place, so the id in the address is the only thing
    // that says the cues on screen belong to what is playing.
    mediaKey: videoId,

    async probe(): Promise<SiteProbe> {
      const found = await captions();
      // No answer from the bridge: the page script is not up yet. Captions
      // being off has nothing to do with it — the player lists its tracks and
      // signs their URLs either way — so there is nothing to ask of the reader.
      if (!found) return { kind: 'unknown' };
      if (found.isLive) return { kind: 'live' };
      const track = choose(found);
      if (!track) return { kind: 'none' };
      return { kind: 'ready', languageCode: track.languageCode };
    },

    async listSources(options: TranscriptOptions): Promise<SourceChoice | null> {
      const found = await captions();
      if (!found || found.isLive) return null;
      const selected = choose(found, options);
      if (!selected) return null;
      const spoken = spokenLanguage(found.tracks, found.originalAudioLang);
      const tracks = found.tracks.map((t) => ({
        id: trackId(t),
        label: t.name || t.languageCode,
        original: spoken !== null && baseLanguage(t.languageCode) === spoken,
      }));
      // The spoken language first: it is what almost everyone wants, and in a
      // list of sixty languages it is otherwise somewhere near the bottom.
      tracks.sort((a, b) => Number(b.original) - Number(a.original));
      return { tracks, selected: trackId(selected) };
    },

    async fetchTranscript(options?: TranscriptOptions): Promise<Cue[]> {
      const found = await captions();
      if (!found) throw new Error('caption bridge unavailable');
      const track = choose(found, options);
      if (!track) throw new Error('no caption track');
      const key = `${videoId()}|${trackId(track)}`;
      const cached = transcripts.get(key);
      if (cached) return cached;
      const cues = await fetchTranscript(track, fetchTranscriptText);
      if (cues.length > 0) {
        transcripts.set(key, cues);
        if (transcripts.size > TRANSCRIPT_CACHE_SIZE) {
          transcripts.delete(transcripts.keys().next().value!);
        }
      }
      return cues;
    },
  };
}

export const youtubeMatcher: SiteMatcher = {
  matches: (loc) => loc.hostname.endsWith('youtube.com') && loc.pathname === '/watch',
  create: createYouTubeSite,
};
