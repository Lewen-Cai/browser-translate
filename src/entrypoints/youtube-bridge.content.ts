import {
  BT_REQ,
  BT_RES,
  BT_FETCH_REQ,
  BT_FETCH_RES,
  type CaptionTrack,
  type TranscriptRequest,
  type TranscriptResponse,
} from './content/videoSubs/bridgeProtocol';
import { originalAudioLanguage } from './content/videoSubs/audioTracks';
import { buildCaptionUrl, findPot, findTrack, type ListedTrack, type PotToken } from './content/videoSubs/captionUrl';

/**
 * MAIN-world bridge (page context). Two jobs:
 *  1. BT_REQ  → read the player's caption track list + the active displayed track.
 *  2. BT_FETCH_REQ → fetch a transcript the way the web player itself does: the
 *     track's URL, signed with the token the player mints (see `captionUrl`).
 *     Nothing is intercepted and the player's own captions are left alone.
 */

/**
 * How many times to ask for a transcript, and how long each request may take
 * to start answering. A good answer starts within a second; a throttled one
 * never starts at all.
 */
const ATTEMPTS = 5;
const FIRST_BYTE_TIMEOUT_MS = 4000;
/** The player mints its token within a second or two of the page loading. */
const POT_WAIT_MS = 5000;
const POT_POLL_MS = 250;

interface Player extends HTMLElement {
  getPlayerResponse?: () => unknown;
  getOption?: (module: string, option: string) => unknown;
  getAudioTrack?: () => { captionTracks?: { url?: unknown }[] } | undefined;
  getWebPlayerContextConfig?: () => { innertubeContextClientVersion?: string } | undefined;
}

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    const player = () => document.getElementById('movie_player') as Player | null;

    interface PlayerResponse {
      videoDetails?: { videoId?: string };
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: ListedTrack[] } };
    }

    /**
     * The response body, or a throw when the server has not started answering
     * within `ms`. Only the wait for the answer is timed, not its download: the
     * transcript of a long video runs to megabytes, and a slow connection must
     * not turn that into a timeout. An error status throws too: a throttled
     * answer is an HTML page, not a transcript, and is worth asking again.
     */
    async function fetchWithin(url: string, ms: number): Promise<string> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      let res: Response;
      try {
        res = await fetch(url, { signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    }

    /**
     * The player's token for this video, once it has one. Null when it has
     * none after a few seconds, or has moved on to another video meanwhile.
     */
    async function waitForPot(videoId: string): Promise<PotToken | null> {
      const deadline = Date.now() + POT_WAIT_MS;
      for (;;) {
        const p = player();
        const onVideo = (p?.getPlayerResponse?.() as PlayerResponse | undefined)?.videoDetails?.videoId === videoId;
        if (onVideo) {
          const urls = (p?.getAudioTrack?.()?.captionTracks ?? []).map((t) => t?.url);
          const token = findPot(urls, videoId);
          if (token) return token;
        }
        if (Date.now() >= deadline) return null;
        await new Promise((r) => setTimeout(r, POT_POLL_MS));
      }
    }

    /**
     * YouTube's caption endpoint often takes the connection and then never
     * answers — throttling, by the look of it, and it comes and goes within
     * seconds. Waiting it out does not help; asking again often does. So each
     * attempt gets a few seconds to start answering, and there are a few of them.
     */
    async function fetchTranscript(
      lang: string,
      vssId: string | undefined,
      kind: string | undefined,
    ): Promise<{ body: string } | { timeout: true }> {
      const videoId = new URLSearchParams(location.search).get('v');
      if (!videoId) throw new Error('no videoId in URL');
      const token = await waitForPot(videoId);
      if (!token) throw new Error('the player has no caption token');

      const p = player();
      const tracks = (p?.getPlayerResponse?.() as PlayerResponse | undefined)
        ?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      const track = findTrack(tracks, lang, vssId, kind);
      if (!track?.baseUrl) throw new Error(`no caption track for lang ${lang}`);
      const device = (window as unknown as { ytcfg?: { get?: (k: string) => unknown } }).ytcfg?.get?.('DEVICE');
      const url = buildCaptionUrl(track.baseUrl, token, {
        device: typeof device === 'string' ? device : null,
        clientVersion: p?.getWebPlayerContextConfig?.()?.innertubeContextClientVersion ?? null,
      });

      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        try {
          const body = await fetchWithin(url, FIRST_BYTE_TIMEOUT_MS);
          // An empty body is YouTube refusing the token, which asking again
          // with the same one will not change.
          if (!body) throw new Error('empty transcript');
          return { body };
        } catch (err) {
          if (err instanceof Error && err.message === 'empty transcript') throw err;
          // A hang, a dropped connection or an error status: ask again.
        }
      }
      return { timeout: true };
    }

    window.addEventListener('message', (e) => {
      const ds = (e.data as { source?: string })?.source;
      if (e.source !== window) return;

      if (ds === BT_FETCH_REQ) {
        const { id, lang, vssId, kind } = e.data as TranscriptRequest;
        fetchTranscript(lang, vssId, kind)
          .then((result) =>
            window.postMessage(
              ('body' in result
                ? { source: BT_FETCH_RES, id, body: result.body }
                : { source: BT_FETCH_RES, id, body: '', error: 'timeout', timeout: true }) as TranscriptResponse,
              '*',
            ),
          )
          .catch((err) =>
            window.postMessage(
              { source: BT_FETCH_RES, id, body: '', error: String(err) } as TranscriptResponse,
              '*',
            ),
          );
        return;
      }

      if (ds !== BT_REQ) return;

      const shown = player();
      const pr =
        (shown?.getPlayerResponse?.() as Record<string, unknown> | undefined) ??
        (window as unknown as { ytInitialPlayerResponse?: Record<string, unknown> }).ytInitialPlayerResponse ??
        {};

      const renderer = (pr as {
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: unknown[];
            audioTracks?: { defaultCaptionTrackIndex?: number }[];
            defaultAudioTrackIndex?: number;
          };
        };
      }).captions?.playerCaptionsTracklistRenderer;
      const captions = renderer?.captionTracks ?? [];
      // On air now. `isLiveContent` is also true of a finished stream's replay,
      // which has its captions like any other video.
      const isLive = Boolean((pr as { videoDetails?: { isLive?: boolean } }).videoDetails?.isLive);

      const tracks: CaptionTrack[] = (captions as Record<string, unknown>[])
        .filter((t) => typeof t.baseUrl === 'string')
        .map((t) => ({
          baseUrl: String(t.baseUrl),
          languageCode: String(t.languageCode ?? ''),
          kind: t.kind ? String(t.kind) : undefined,
          vssId: t.vssId ? String(t.vssId) : undefined,
          name:
            (t.name as { simpleText?: string; runs?: { text?: string }[] } | undefined)?.simpleText ??
            (t.name as { runs?: { text?: string }[] } | undefined)?.runs?.[0]?.text,
        }));

      const audio = renderer?.audioTracks?.[renderer.defaultAudioTrackIndex ?? 0];
      const defaultTrack = captions[audio?.defaultCaptionTrackIndex ?? -1] as { vssId?: unknown } | undefined;
      const defaultVssId = defaultTrack?.vssId ? String(defaultTrack.vssId) : undefined;
      const originalAudioLang =
        originalAudioLanguage(
          (pr as { streamingData?: { adaptiveFormats?: unknown } }).streamingData?.adaptiveFormats,
        ) ?? undefined;

      let activeVssId: string | undefined;
      let activeLanguageCode: string | undefined;
      try {
        // The player reports the displayed track in snake case (`vss_id`); the
        // camel-case spelling is the track list's, and kept as a fallback.
        const active = shown?.getOption?.('captions', 'track') as
          | { vss_id?: string; vssId?: string; languageCode?: string }
          | undefined;
        if (active && typeof active === 'object') {
          const vss = active.vss_id ?? active.vssId;
          activeVssId = vss ? String(vss) : undefined;
          activeLanguageCode = active.languageCode ? String(active.languageCode) : undefined;
        }
      } catch {
        /* captions module not ready */
      }

      window.postMessage(
        { source: BT_RES, isLive, tracks, activeVssId, activeLanguageCode, defaultVssId, originalAudioLang },
        '*',
      );
    });
  },
});
