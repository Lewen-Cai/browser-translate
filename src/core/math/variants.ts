/**
 * Letter styles in MathML. `mathvariant="bold"` and its like carry meaning — a
 * bold x is a vector, a double-struck R the real numbers — but browsers only
 * honour "normal" and draw every other style as a plain letter. Unicode has the
 * styled letters as characters of their own, which any math font draws.
 */
interface Alphabet {
  /** Where A–Z then a–z start. */
  latin: number;
  greek?: number;
  digits?: number;
}

const ALPHABETS: Record<string, Alphabet> = {
  bold: { latin: 0x1d400, greek: 0x1d6a8, digits: 0x1d7ce },
  italic: { latin: 0x1d434, greek: 0x1d6e2 },
  'bold-italic': { latin: 0x1d468, greek: 0x1d71c },
  script: { latin: 0x1d49c },
  'bold-script': { latin: 0x1d4d0 },
  fraktur: { latin: 0x1d504 },
  'double-struck': { latin: 0x1d538, digits: 0x1d7d8 },
  'bold-fraktur': { latin: 0x1d56c },
  'sans-serif': { latin: 0x1d5a0, digits: 0x1d7e2 },
  'bold-sans-serif': { latin: 0x1d5d4, greek: 0x1d756, digits: 0x1d7ec },
  'sans-serif-italic': { latin: 0x1d608 },
  'sans-serif-bold-italic': { latin: 0x1d63c, greek: 0x1d790 },
  monospace: { latin: 0x1d670, digits: 0x1d7f6 },
};

/** Letters Unicode already had elsewhere, so their place in the alphabet is empty. */
const ELSEWHERE: Record<string, Record<string, string>> = {
  italic: { h: 'ℎ' },
  script: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
  'double-struck': { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
};

/** The order of every Greek alphabet in the block. */
const GREEK = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ';
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** `text` in the letters of `variant`; characters without a styled form stay. */
export function styleMathText(text: string, variant: string): string {
  const alphabet = ALPHABETS[variant];
  if (!alphabet) return text;
  const place = (start: number | undefined, index: number) =>
    start === undefined || index < 0 ? null : String.fromCodePoint(start + index);
  return Array.from(text, (char) =>
    ELSEWHERE[variant]?.[char] ??
    place(alphabet.latin, LATIN.indexOf(char)) ??
    place(alphabet.greek, GREEK.indexOf(char)) ??
    place(alphabet.digits, '0123456789'.indexOf(char)) ??
    char,
  ).join('');
}
