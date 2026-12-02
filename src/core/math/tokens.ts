/**
 * Formula placeholders.
 *
 * A rendered formula is not text to translate. KaTeX and MathJax also keep two
 * or three copies of each formula in the DOM (MathML for screen readers, the
 * TeX source, the visible rendering), so reading it as text sends all of them.
 * Extraction replaces each formula with a numbered token instead, the model is
 * told to keep the tokens, and rendering puts the page's own formula back.
 *
 * The brackets are U+27E6/U+27E7: never typed in prose, not markdown, not JSON
 * structure, and kept by the services we send them to — nearly always. The
 * opening bracket is what identifies a token: Microsoft has been seen to turn
 * the closing one into a slash, so a token is still read without it.
 */
const FORMULA_TOKEN_RE = /⟦\s*(\d{1,3})(?:\s*([⟧\]】/]))?/gu;

export function formulaToken(index: number): string {
  return `⟦${index}⟧`;
}

export function hasFormulaTokens(texts: readonly string[]): boolean {
  return texts.some((text) => /⟦\s*\d{1,3}\s*⟧/u.test(text));
}

/** True when the text says something besides its formulas and their numbers. */
export function hasProse(text: string): boolean {
  const rest = text.replace(FORMULA_TOKEN_RE, '').replace(/\(\s*\d+(?:\.\d+)*\s*\)/gu, '');
  return /[\p{L}\p{N}]/u.test(rest);
}

function tokenIndexes(text: string): number[] {
  return Array.from(text.matchAll(FORMULA_TOKEN_RE), (m) => Number(m[1])).sort((a, b) => a - b);
}

/**
 * True when the output names the source's formulas, each as often as the
 * source does. A result that lost or repeated one is still worth showing, but
 * not worth remembering: a retranslation may well get it right.
 */
export function formulaTokensIntact(source: string, output: string): boolean {
  const want = tokenIndexes(source);
  const got = tokenIndexes(output);
  return want.length === got.length && want.every((index, i) => index === got[i]);
}

type FormulaPart =
  | { kind: 'text'; text: string }
  | { kind: 'formula'; index: number };

/**
 * Split text at its tokens. A token naming no formula is dropped rather than
 * shown: it is the model's invention, not the reader's content. While text is
 * still `streaming`, a token cut off at the end is held back until the rest of
 * it arrives; in finished text the same unclosed token is a formula.
 */
export function splitFormulaText(text: string, formulaCount: number, streaming = false): FormulaPart[] {
  const parts: FormulaPart[] = [];
  const pushText = (value: string) => {
    if (!value) return;
    const last = parts[parts.length - 1];
    if (last?.kind === 'text') last.text += value;
    else parts.push({ kind: 'text', text: value });
  };
  let at = 0;
  for (const match of text.matchAll(FORMULA_TOKEN_RE)) {
    // Unclosed at the very end of a stream: more of it may be on its way.
    if (streaming && !match[2] && match.index + match[0].length === text.length) break;
    pushText(text.slice(at, match.index));
    const index = Number(match[1]);
    if (index < formulaCount) parts.push({ kind: 'formula', index });
    at = match.index + match[0].length;
  }
  const tail = text.slice(at);
  pushText(streaming ? tail.replace(/⟦\s*\d{0,3}\s*$/u, '') : tail);
  return parts;
}

/** Replace each token with the text standing for its formula. */
export function replaceFormulaTokens(text: string, plain: readonly string[]): string {
  return splitFormulaText(text, plain.length)
    .map((part) => (part.kind === 'text' ? part.text : plain[part.index] ?? ''))
    .join('');
}

/** The output-protocol rule, added only to requests that carry tokens. */
const FORMULA_PROMPT_RULE =
  'Tokens like ⟦0⟧ stand for mathematical formulas. Keep every token exactly as written, ' +
  'once each, at the grammatically correct place in the translation; never translate, ' +
  'renumber, explain or remove them.';

/** Requests without tokens keep their prompt, and so their cache keys, unchanged. */
export function withFormulaRule(systemPrompt: string, texts: readonly string[]): string {
  return hasFormulaTokens(texts) ? `${systemPrompt}\n${FORMULA_PROMPT_RULE}` : systemPrompt;
}
