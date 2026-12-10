export interface Cue {
  /** The same for the same line every time the track is read. */
  id: number;
  startMs: number;
  endMs: number;
  /** What was said, with any speaker label taken off — see `speaker.ts`. */
  text: string;
  /**
   * Who said it, where the transcript says. Kept apart from the text so it is
   * never translated: a model renders a transliterated name differently almost
   * every time, and the same person arriving under a new name every few seconds
   * reads as a fault.
   */
  speaker?: string;
  /**
   * A sentence still being written, in captions produced while the speaker
   * talks. It is shown as it grows but not translated until it is finished:
   * translating every draft would pay for the sentence once per word.
   */
  provisional?: boolean;
}
