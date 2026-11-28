/**
 * The caption URL YouTube's own web player would request.
 *
 * A caption track's `baseUrl` is not enough on its own: without a proof-of-origin
 * token (`pot`) YouTube answers with an empty body. The player mints that token
 * in the browser and puts it on the caption URLs of its current audio track —
 * whether or not captions are switched on, within a second or so of the page
 * loading. One token serves every track of the video, so the track being
 * fetched does not have to be the one the token came with.
 *
 * Pure functions; the MAIN-world bridge reads the player and passes the parts in.
 */

export interface PotToken {
  pot: string;
  potc: string | null;
}

/**
 * The token for this video, from the caption URLs of the player's audio track.
 * During a pre-roll ad the audio track is the ad's, and its token is minted for
 * the ad: a URL naming another video does not count.
 */
export function findPot(urls: readonly unknown[], videoId: string): PotToken | null {
  for (const url of urls) {
    if (typeof url !== 'string') continue;
    let params: URLSearchParams;
    try {
      params = new URL(url, 'https://www.youtube.com').searchParams;
    } catch {
      continue;
    }
    const pot = params.get('pot');
    const v = params.get('v');
    if (pot && (v === null || v === videoId)) return { pot, potc: params.get('potc') };
  }
  return null;
}

export interface ListedTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
  vssId?: string;
}

/**
 * The listed track to fetch: the exact one first, then the same language and
 * kind. Never another language — a transcript in the wrong language is worse
 * than an error.
 */
export function findTrack(
  tracks: readonly ListedTrack[],
  lang: string,
  vssId: string | undefined,
  kind: string | undefined,
): ListedTrack | undefined {
  const inLang = tracks.filter((t) => t.languageCode === lang);
  const sameKind = (t: ListedTrack) => (t.kind === 'asr') === (kind === 'asr');
  return (vssId ? tracks.find((t) => t.vssId === vssId) : undefined)
    ?? inLang.find(sameKind)
    ?? inLang[0];
}

/** The client fields the player sends along, so the request reads as its own. */
export interface WebClient {
  /** `ytcfg.get('DEVICE')`: a query string of browser and OS fields. */
  device?: string | null;
  /** The web client version the player reports. */
  clientVersion?: string | null;
}

const DEVICE_KEYS = ['cbrand', 'cbr', 'cbrver', 'cos', 'cosver', 'cplatform'] as const;

/** `baseUrl` as json3, signed with the token and dressed as the web player. */
export function buildCaptionUrl(baseUrl: string, token: PotToken, client: WebClient = {}): string {
  const url = new URL(baseUrl, 'https://www.youtube.com');
  const params = url.searchParams;
  params.set('fmt', 'json3');
  params.set('c', 'WEB');
  params.set('cplayer', 'UNIPLAYER');
  params.set('xorb', '2');
  params.set('xobt', '3');
  params.set('xovt', '3');
  if (client.device) {
    const device = new URLSearchParams(client.device);
    for (const key of DEVICE_KEYS) {
      const value = device.get(key);
      if (value) params.set(key, value);
    }
  }
  if (client.clientVersion) params.set('cver', client.clientVersion);
  params.set('pot', token.pot);
  if (token.potc) params.set('potc', token.potc);
  return url.toString();
}
