import { BT_FETCH_REQ, BT_FETCH_RES, type TranscriptResponse } from './bridgeProtocol';
import { TranscriptTimeoutError } from './site';

/**
 * Longer than the bridge's own waits put together (up to 5 s for the player's
 * token, then 5 tries given 4 s each to start answering; see youtube-bridge),
 * so the bridge is the one that gives up and says why — with room left for a
 * long transcript to download.
 */
const TIMEOUT_MS = 45000;

let seq = 0;

/**
 * Get the transcript for a track via the MAIN-world bridge, as json3 — fetched
 * the way YouTube's own player fetches it (see `captionUrl`). Rejects with
 * TranscriptTimeoutError when YouTube never answered.
 */
export function fetchTranscriptText(
  lang: string,
  track: { vssId?: string; kind?: string } = {},
  timeoutMs = TIMEOUT_MS,
): Promise<string> {
  const id = `tx-${++seq}`;
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as Partial<TranscriptResponse> | undefined;
      if (d?.source !== BT_FETCH_RES || d.id !== id) return;
      cleanup();
      if (d.timeout) reject(new TranscriptTimeoutError());
      else if (d.error) reject(new Error(d.error));
      else resolve(d.body ?? '');
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new TranscriptTimeoutError());
    }, timeoutMs);
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    }
    window.addEventListener('message', onMessage);
    window.postMessage({ source: BT_FETCH_REQ, id, lang, vssId: track.vssId, kind: track.kind }, '*');
  });
}
