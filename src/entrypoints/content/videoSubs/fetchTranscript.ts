import { parseJson3 } from '~/core/subtitles/parseJson3';
import type { Cue } from '~/core/subtitles/types';
import type { CaptionTrack } from './bridgeProtocol';

export interface TrackPreference {
  /** The track the viewer has displayed in the player. */
  activeVssId?: string;
  activeLanguageCode?: string;
  /** The track YouTube would show by default — a weak hint, see `pickTrack`. */
  defaultVssId?: string;
  /**
   * The language being translated into. A track already in it is no source —
   * unless the video is spoken in it, when the original is still the original.
   */
  targetLang?: string;
  /** Language of the original audio track, where the video has dubbed ones. */
  originalAudioLang?: string;
}

/** `en-US` → `en`. YouTube mixes bare and regional codes for one language. */
export function baseLanguage(code: string): string {
  return code.split('-')[0]!.toLowerCase();
}

/** A stable id for a track: YouTube's own where it has one. */
export function trackId(track: CaptionTrack): string {
  return track.vssId ?? `${track.kind === 'asr' ? 'a' : ''}.${track.languageCode}`;
}

/**
 * The language the video is spoken in, as a base code (`en`).
 *
 * The original audio track says it outright, on a video with dubbed audio —
 * see `originalAudioLanguage`. Otherwise an auto-generated (`asr`) track is
 * speech recognition run on the audio, so its language is the audio's. That
 * second signal is only sound with a single `asr` track: YouTube's automatic
 * dubbing adds one per dubbed language, listed in no useful order.
 */
export function spokenLanguage(tracks: CaptionTrack[], originalAudioLang?: string): string | null {
  if (originalAudioLang) return baseLanguage(originalAudioLang);
  const asr = tracks.filter((t) => t.kind === 'asr');
  return asr.length === 1 ? baseLanguage(asr[0]!.languageCode) : null;
}

/**
 * Choose the source caption track to translate: the video's own language,
 * never an arbitrary one. The list's order means nothing — YouTube sorts it by
 * the viewer's interface language, so its first entry is often Albanian or
 * Arabic. Priority:
 *  1. A track in the spoken language (`spokenLanguage`): manual before `asr`,
 *     the exact code before a regional variant (`en` before `en-GB`).
 *  2. With no spoken language to go on — no `asr` track, or several with no
 *     original marked: the only manual track, else YouTube's default when it is
 *     not in the target language, else an English one, else the track the
 *     player shows, else the first one not in the target language. This is a
 *     guess, and why the reader can pick the source.
 *
 * The track the player shows comes late on purpose. YouTube switches captions
 * on by itself for a viewer whose language the video lacks, and then shows the
 * first track of that meaningless list — so "displayed" says nothing about
 * what the reader wants. They pick the source in our own menu instead. Nor is
 * it taken when it is in the target language: that would translate a language
 * into itself.
 *
 * English, with nothing else to go on, because it is by far the commonest
 * original language on YouTube; any other track in the list is as likely a
 * translation as not.
 *
 * Returns null only when the video has no caption track at all.
 */
export function pickTrack(tracks: CaptionTrack[], pref: TrackPreference = {}): CaptionTrack | null {
  if (tracks.length === 0) return null;
  const target = pref.targetLang ? baseLanguage(pref.targetLang) : null;
  const notTarget = (t: CaptionTrack) => baseLanguage(t.languageCode) !== target;
  const manual = tracks.filter((t) => t.kind !== 'asr');

  const spoken = spokenLanguage(tracks, pref.originalAudioLang);
  if (spoken) {
    const inSpoken = tracks.filter((t) => baseLanguage(t.languageCode) === spoken);
    const spokenManual = inSpoken.filter((t) => t.kind !== 'asr');
    const spokenAsr = inSpoken.find((t) => t.kind === 'asr');
    // The exact code is whatever the audio or its recognition calls it.
    const exact = [pref.originalAudioLang, spokenAsr?.languageCode];
    const found = spokenManual.find((t) => exact.includes(t.languageCode))
      ?? spokenManual[0]
      ?? spokenAsr;
    if (found) return found;
  }

  if (manual.length === 1 && notTarget(manual[0]!)) return manual[0]!;
  // YouTube's default track: on a dubbed video without the original marked
  // it is the default audio's own recognition, the best remaining guess
  // unless it is a dub into the viewer's — the target — language.
  const byDefault = pref.defaultVssId ? tracks.find((t) => t.vssId === pref.defaultVssId) : undefined;
  if (byDefault && notTarget(byDefault)) return byDefault;
  const english = manual.find((t) => baseLanguage(t.languageCode) === 'en');
  if (english && notTarget(english)) return english;
  const shown = (pref.activeVssId ? tracks.find((t) => t.vssId === pref.activeVssId) : undefined)
    ?? (pref.activeLanguageCode
      ? manual.find((t) => t.languageCode === pref.activeLanguageCode)
        ?? tracks.find((t) => t.languageCode === pref.activeLanguageCode)
      : undefined);
  if (shown && notTarget(shown)) return shown;
  return manual.find(notTarget) ?? manual[0] ?? tracks.find(notTarget) ?? tracks[0]!;
}

/** Which track to fetch, as the bridge needs it. */
export interface TranscriptTrack {
  languageCode: string;
  vssId?: string;
  kind?: string;
}

/**
 * Get + parse the transcript for a track into cues. The fetch is injected
 * (`fetchText`) because it must go through the MAIN-world bridge — see
 * `transcriptBridge`. Tests pass a stub.
 */
export async function fetchTranscript(
  track: TranscriptTrack,
  fetchText: (lang: string, track: { vssId?: string; kind?: string }) => Promise<string>,
): Promise<Cue[]> {
  const body = await fetchText(track.languageCode, { vssId: track.vssId, kind: track.kind });
  return parseJson3(body);
}
