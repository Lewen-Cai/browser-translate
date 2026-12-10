import { describe, it, expect } from 'vitest';
import { createCueAssembler } from './rollingCues';
import type { Cue } from './types';

const STORY =
  'The weather was cold this morning. We walked down to the old harbour and watched the boats ' +
  'come in. Nobody said a word for a while. Then the rain started again.';

/**
 * Captions in the rolling form: a window of up to two lines, one new cue per
 * word, the top line scrolling off when the window is full.
 */
function rolling(text: string, { lineWords = 6, stepMs = 300, join = ' ' } = {}): Cue[] {
  const words = join ? text.split(' ') : [...text];
  const lines: string[][] = [[]];
  return words.map((word, i) => {
    if (lines[lines.length - 1]!.length >= lineWords) {
      lines.push([]);
      if (lines.length > 2) lines.shift();
    }
    lines[lines.length - 1]!.push(word);
    return {
      id: i,
      startMs: i * stepMs,
      endMs: (i + 1) * stepMs,
      text: lines.map((l) => l.join(join)).join('\n'),
    };
  });
}

function texts(cues: Cue[]): string[] {
  return cues.map((c) => c.text);
}

describe('createCueAssembler on a rolling track', () => {
  it('unwinds the window into sentences', () => {
    const assembler = createCueAssembler();
    assembler.update(rolling(STORY));
    expect(texts(assembler.settle())).toEqual([
      'The weather was cold this morning.',
      'We walked down to the old harbour and watched the boats come in.',
      'Nobody said a word for a while.',
      'Then the rain started again.',
    ]);
  });

  it('times each sentence from its first word to the next sentence', () => {
    const assembler = createCueAssembler();
    const cues = assembler.update(rolling(STORY));
    // "We" is the seventh word: it first appears in the seventh cue.
    expect(cues[0]!.startMs).toBe(0);
    expect(cues[0]!.endMs).toBe(6 * 300);
    expect(cues[1]!.startMs).toBe(6 * 300);
  });

  it('holds back only the sentence still being written', () => {
    // Its next word may be on its way, so translating it now would pay for a
    // draft; every sentence before it is finished.
    const assembler = createCueAssembler();
    const cues = assembler.update(rolling(STORY));
    expect(cues.map((c) => Boolean(c.provisional))).toEqual([false, false, false, true]);
  });

  it('closes a sentence as soon as the next one begins', () => {
    const track = rolling(STORY);
    const assembler = createCueAssembler();
    // Up to and including "Nobody", the first word after "come in.".
    const cues = assembler.update(track.slice(0, 20));
    expect(cues.find((c) => c.text.endsWith('come in.'))?.provisional).toBeUndefined();
    expect(cues[cues.length - 1]).toMatchObject({ text: 'Nobody', provisional: true });
  });

  it('lets them go once the track stops changing, and holds back again when it moves', () => {
    const track = rolling(STORY);
    const assembler = createCueAssembler();
    assembler.update(track.slice(0, -3));
    expect(assembler.settle().some((c) => c.provisional)).toBe(false);
    expect(assembler.update(track).some((c) => c.provisional)).toBe(true);
  });

  it('keeps the id of a finished sentence as the track grows', () => {
    // The translator keys translations by id: a sentence that changed id every
    // time a word arrived would be translated again with every word.
    const track = rolling(STORY);
    const assembler = createCueAssembler();
    const early = assembler.update(track.slice(0, 20)).filter((c) => !c.provisional);
    const later = assembler.update(track);
    expect(early.length).toBeGreaterThan(0);
    for (const cue of early) expect(later).toContainEqual(cue);
  });

  it('takes the newer reading where the recogniser revised a word', () => {
    const track = rolling('one two three four five six seven eight');
    const last = track[track.length - 1]!;
    track.push({
      ...last,
      id: track.length,
      startMs: last.endMs,
      endMs: last.endMs + 300,
      // The window as it was, with "seven" heard again as "heaven".
      text: 'one two three four five six\nheaven eight nine.',
    });
    const assembler = createCueAssembler();
    assembler.update(track);
    expect(texts(assembler.settle())).toEqual(['one two three four five six heaven eight nine.']);
  });

  it('ignores a change of punctuation or case when matching the window', () => {
    const track = rolling('alpha beta gamma delta epsilon zeta');
    const last = track[track.length - 1]!;
    track.push({ ...last, startMs: last.endMs, endMs: last.endMs + 300, text: 'alpha beta gamma, Delta epsilon zeta eta.' });
    const assembler = createCueAssembler();
    assembler.update(track);
    expect(texts(assembler.settle())).toEqual(['alpha beta gamma, Delta epsilon zeta eta.']);
  });

  it('rebuilds the same sentences when the player trims old cues', () => {
    const track = rolling(STORY);
    const assembler = createCueAssembler();
    const full = assembler.update(track);
    const trimmed = assembler.update(track.slice(10));
    // The words in the first cue left can only be dated to that cue, so the
    // sentence it opens on moves; every sentence after it is unchanged.
    expect(trimmed.slice(-2)).toEqual(full.slice(-2));
    expect(trimmed.length).toBeLessThanOrEqual(full.length);
  });

  it('writes Chinese and Japanese without spaces between characters', () => {
    const assembler = createCueAssembler();
    assembler.update(rolling('今天的天气很好。我们去公园散步吧。', { lineWords: 8, join: '' }));
    expect(texts(assembler.settle())).toEqual(['今天的天气很好。', '我们去公园散步吧。']);
  });

  it('drops sound annotations rather than translating them', () => {
    const assembler = createCueAssembler();
    assembler.update(rolling('[Music] The weather was cold this morning. [Applause]'));
    expect(texts(assembler.settle())).toEqual(['The weather was cold this morning.']);
  });
});

describe('createCueAssembler on ordinary subtitles', () => {
  const POP_ON: Cue[] = [
    'Good morning.', 'How are you today?', 'Fine, thank you.', 'Shall we start?',
    'Open the book at page ten.', 'Read the first line aloud.', 'Thank you, that was clear.',
  ].map((text, i) => ({ id: i, startMs: i * 2000, endMs: i * 2000 + 1800, text }));

  it('passes them through as they are', () => {
    const cues = createCueAssembler().update(POP_ON);
    expect(cues.map(({ startMs, endMs, text }) => ({ startMs, endMs, text })))
      .toEqual(POP_ON.map(({ startMs, endMs, text }) => ({ startMs, endMs, text })));
    expect(cues.some((c) => c.provisional)).toBe(false);
  });

  it('keeps speaker labels apart from the words', () => {
    const cues = createCueAssembler().update([{ ...POP_ON[0]!, speaker: 'Ana' }, ...POP_ON.slice(1)]);
    expect(cues[0]).toMatchObject({ speaker: 'Ana', text: 'Good morning.' });
  });

  it('gives the same line the same id on every read', () => {
    const assembler = createCueAssembler();
    const first = assembler.update(POP_ON.slice(0, 4));
    const again = assembler.update(POP_ON);
    expect(again.slice(0, 4)).toEqual(first);
  });

  it('does not take a track for rolling before it has seen enough of it', () => {
    // Two cues that happen to share their words prove nothing either way.
    const raw: Cue[] = [
      { id: 0, startMs: 0, endMs: 1000, text: 'so far' },
      { id: 1, startMs: 1000, endMs: 2000, text: 'so far so good' },
    ];
    expect(texts(createCueAssembler().update(raw))).toEqual(['so far', 'so far so good']);
  });
});
