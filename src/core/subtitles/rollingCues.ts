import type { Cue } from './types';
import { groupIntoSentences, isNoise, type Word } from './parseAsr';

/**
 * Turning a caption track that is still being written into sentences.
 *
 * Captions produced while someone is speaking — a live stream's, or a
 * recording of one — usually come in the rolling form a broadcast uses: the
 * screen holds a window of a line or two, every new word is a new cue that
 * repeats the window with that word added, and when the window is full its top
 * line scrolls off. Read one cue at a time that is a new "subtitle" every
 * fraction of a second, each a fragment of the one before; translated that way
 * it costs a request per word and the translation never stops changing.
 *
 * Nothing about this is particular to a site. Whether a track rolls is read off
 * the cues themselves — in a rolling track each one carries on from the last —
 * and a track that does not roll (ordinary subtitles, one line after another)
 * is passed through untouched.
 *
 * A rolling track is unwound into the single stream of words it was written
 * from, and that stream is cut into sentences the same way YouTube's
 * word-by-word captions are. The last sentence is still being written, so it
 * is marked provisional until the next one begins or the track stops changing.
 * Every sentence before it is closed and can be translated straight away: a
 * live stream's captions are often only seconds ahead of the picture, and
 * waiting for the window to scroll past a sentence would put it on screen
 * before its translation could be ready. A recogniser does occasionally
 * revise a closed sentence; it then reads as a new line and is translated
 * again, which costs far less than holding every sentence back.
 */

/** Pairs of neighbouring cues needed before deciding whether a track rolls. */
const DECIDE_AFTER_PAIRS = 6;
/** Pairs looked at when deciding. */
const SAMPLE_PAIRS = 40;
/** Share of neighbouring cues that must carry on from each other. */
const ROLLING_SHARE = 0.5;
/** How far back past a cue's own length to look for where it continues. */
const ANCHOR_SLACK = 40;
/** Words a revised cue has to agree on before the rest is taken as a revision. */
const MIN_AGREEMENT = 3;

export interface CueAssembler {
  /**
   * The lines to show and translate, given every cue the track holds now,
   * in start order. Cheap to call again with a list that has only grown.
   */
  update(raw: readonly Cue[]): Cue[];
  /**
   * The track has stopped changing: nothing will add to the last sentence, so
   * it is closed too.
   */
  settle(): Cue[];
}

interface Token { text: string; norm: string }
interface StreamWord extends Word { norm: string }

export function createCueAssembler(): CueAssembler {
  let form: 'undecided' | 'rolling' | 'plain' = 'undecided';
  let latest: readonly Cue[] = [];

  // The rolling stream, and how much of the track it was built from.
  let words: StreamWord[] = [];
  let settled = false;
  let consumed = 0;
  let firstKey = '';
  let lastKey = '';

  function restart(): void {
    words = [];
    consumed = 0;
    firstKey = '';
    lastKey = '';
  }

  function update(raw: readonly Cue[]): Cue[] {
    latest = raw;
    if (form === 'undecided') form = classify(raw);
    if (form !== 'rolling') return plain(raw);
    if (ingest(raw)) settled = false;
    return assemble();
  }

  function settle(): Cue[] {
    if (form !== 'rolling') return plain(latest);
    settled = true;
    return assemble();
  }

  /**
   * Feed the cues not yet seen. Only a list that has grown at the end is read
   * incrementally; anything else — cues dropped from the front as a player
   * trims its buffer, cues inserted after a seek — rebuilds the stream, which
   * gives the same sentences, and so the same ids, wherever nothing changed.
   */
  function ingest(raw: readonly Cue[]): boolean {
    const grewAtEnd = consumed > 0
      && consumed <= raw.length
      && keyOf(raw[0]!) === firstKey
      && keyOf(raw[consumed - 1]!) === lastKey;
    if (!grewAtEnd) restart();
    if (consumed === raw.length) return false;
    for (let i = consumed; i < raw.length; i++) feed(raw[i]!);
    consumed = raw.length;
    firstKey = keyOf(raw[0]!);
    lastKey = keyOf(raw[raw.length - 1]!);
    return true;
  }

  function feed(cue: Cue): void {
    const tokens = tokenize(cue.text);
    if (tokens.length === 0) return;
    const anchor = findAnchor(tokens);
    if (!anchor) {
      // Nothing to carry on from: the window was cleared, after a pause or
      // at the very start.
      append(tokens, cue.startMs);
      return;
    }
    // The words both agree on may still differ in punctuation, which a
    // recogniser adds after the word: the cue is the newer reading.
    for (let i = 0; i < anchor.matched; i++) words[anchor.at + i]!.text = tokens[i]!.text;
    if (anchor.matched === tokens.length) return; // nothing new
    // Past the words both agree on, the cue is the newer reading: it replaces
    // whatever the stream had there.
    words.length = anchor.at + anchor.matched;
    append(tokens.slice(anchor.matched), cue.startMs);
  }

  function append(tokens: readonly Token[], startMs: number): void {
    for (const token of tokens) words.push({ text: token.text, norm: token.norm, startMs });
  }

  /**
   * Where in the stream this cue's window begins, and how many of its words
   * agree with what is already there. A window that agrees all the way to the
   * end of the stream is a continuation; one that agrees on a few words and
   * then differs is a revision of the words after them.
   */
  function findAnchor(tokens: readonly Token[]): { at: number; matched: number } | null {
    const lowest = Math.max(0, words.length - tokens.length - ANCHOR_SLACK);
    let best: { at: number; matched: number } | null = null;
    for (let at = words.length - 1; at >= lowest; at--) {
      let matched = 0;
      while (
        matched < tokens.length
        && at + matched < words.length
        && words[at + matched]!.norm === tokens[matched]!.norm
      ) matched++;
      if (matched === 0) continue;
      const reachesEnd = at + matched === words.length;
      if (!reachesEnd && matched < MIN_AGREEMENT) continue;
      if (!best || matched > best.matched) best = { at, matched };
    }
    return best;
  }

  function assemble(): Cue[] {
    // Sound annotations are dropped before grouping, so they neither become a
    // line of their own nor get swallowed into the sentence beside them.
    const kept = words.filter((word) => !isNoise(word.text));
    const sentences = groupIntoSentences(kept, isMostlyHanOrKana(kept));
    return sentences.map((sentence, i) => {
      const cue: Cue = { ...sentence, id: cueId(sentence.startMs, sentence.text) };
      if (!settled && i === sentences.length - 1) cue.provisional = true;
      return cue;
    });
  }

  return { update, settle };
}

/** Ordinary subtitles: as they are, with ids that survive a re-read. */
function plain(raw: readonly Cue[]): Cue[] {
  const seen = new Set<number>();
  const cues: Cue[] = [];
  for (const cue of raw) {
    const id = cueId(cue.startMs, cue.text);
    if (seen.has(id)) continue;
    seen.add(id);
    cues.push({ ...cue, id });
  }
  return cues;
}

/**
 * Whether the track rolls: in a rolling track each cue starts with the words
 * the one before it ended on. Ordinary subtitles share a word with their
 * neighbour only by chance, and a single word is not enough to count.
 */
function classify(raw: readonly Cue[]): 'undecided' | 'rolling' | 'plain' {
  let pairs = 0;
  let rolling = 0;
  let previous: string[] = [];
  for (const cue of raw) {
    if (pairs >= SAMPLE_PAIRS) break;
    const current = tokenize(cue.text).map((t) => t.norm);
    if (current.length === 0) continue;
    if (previous.length > 0) {
      pairs++;
      if (carriesOn(previous, current)) rolling++;
    }
    previous = current;
  }
  if (pairs < DECIDE_AFTER_PAIRS) return 'undecided';
  return rolling / pairs >= ROLLING_SHARE ? 'rolling' : 'plain';
}

function carriesOn(previous: readonly string[], current: readonly string[]): boolean {
  for (let m = Math.min(previous.length, current.length); m >= 1; m--) {
    let same = true;
    for (let i = 0; i < m && same; i++) {
      same = previous[previous.length - m + i] === current[i];
    }
    if (same) return m >= 2 || m === previous.length;
  }
  return false;
}

/** Han and kana are written without spaces, so each character is a word. */
const HAN_KANA = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff';
const TOKEN = new RegExp(`[${HAN_KANA}]|[^\\s${HAN_KANA}]+`, 'gu');
const HAN_KANA_CHAR = new RegExp(`[${HAN_KANA}]`, 'gu');

/**
 * Words, each with a form to compare by. Comparison ignores case and
 * punctuation, which is what a recogniser revises most ("ways. And" becomes
 * "ways, and"); punctuation standing on its own goes onto the word before it.
 */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let lead = '';
  for (const raw of text.match(TOKEN) ?? []) {
    const norm = raw.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!norm) {
      const last = tokens[tokens.length - 1];
      if (last) last.text += raw;
      else lead += raw;
      continue;
    }
    tokens.push({ text: lead + raw, norm });
    lead = '';
  }
  return tokens;
}

function isMostlyHanOrKana(words: readonly Word[]): boolean {
  const text = words.map((w) => w.text).join('');
  const cjk = text.match(HAN_KANA_CHAR)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return cjk > latin;
}

function keyOf(cue: Cue): string {
  return `${cue.startMs}|${cue.text}`;
}

/**
 * An id that is the same whenever the same line is read again, so a line keeps
 * its translation across re-reads of a growing track. 53 bits (cyrb53): no
 * collision in any transcript a person could sit through.
 */
function cueId(startMs: number, text: string): number {
  const input = `${startMs}|${text}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
