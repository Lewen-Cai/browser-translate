export const BT_REQ = 'bt-yt-captions-request';
export const BT_RES = 'bt-yt-captions-response';
export const BT_FETCH_REQ = 'bt-yt-transcript-request';
export const BT_FETCH_RES = 'bt-yt-transcript-response';

export interface CaptionTrack {
  baseUrl: string;
  languageCode: string; // e.g. 'en'
  kind?: string;        // 'asr' for auto-generated
  name?: string;        // display name
  vssId?: string;       // YouTube track id, e.g. '.en' or 'a.en' — used to match the active track
}

export interface CaptionsResponse {
  source: typeof BT_RES;
  isLive: boolean;
  tracks: CaptionTrack[];
  activeVssId?: string;        // vssId of the caption track the user currently has displayed
  activeLanguageCode?: string; // languageCode of the active track
  /**
   * vssId of the track YouTube itself would show by default. Often the viewer's
   * own language rather than the video's, so it is only a weak hint.
   */
  defaultVssId?: string;
  /**
   * Language of the original audio track (`en-US`), on a video with dubbed
   * audio tracks. The surest sign of what the video is spoken in.
   */
  originalAudioLang?: string;
}

/** Ask the MAIN-world bridge for the captured (pot-bearing) transcript of a language. */
export interface TranscriptRequest {
  source: typeof BT_FETCH_REQ;
  id: string;
  lang: string;
  /** The exact track wanted, so a manual and an ASR track in one language are not confused. */
  vssId?: string;
  kind?: string;
}

export interface TranscriptResponse {
  source: typeof BT_FETCH_RES;
  id: string;
  body: string;
  error?: string;
  /** YouTube never answered: worth saying so, and worth trying again later. */
  timeout?: boolean;
}
