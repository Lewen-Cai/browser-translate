import { describe, it, expect } from 'vitest';
import { styleMathText } from './variants';

const ALL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const GREEK = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρςστυφχψω∇∂';

describe('styleMathText', () => {
  it('writes vectors, number sets and script letters as their own characters', () => {
    expect(styleMathText('x', 'bold')).toBe('𝐱');
    expect(styleMathText('R', 'double-struck')).toBe('ℝ');
    expect(styleMathText('L', 'script')).toBe('ℒ');
    expect(styleMathText('θ', 'bold-italic')).toBe('𝜽');
    expect(styleMathText('10', 'bold')).toBe('𝟏𝟎');
  });

  // Unicode defines each styled letter as compatible with its plain one, so
  // normalizing must lead back to exactly what went in.
  it.each([
    'bold', 'italic', 'bold-italic', 'script', 'bold-script', 'fraktur', 'double-struck', 'bold-fraktur',
    'sans-serif', 'bold-sans-serif', 'sans-serif-italic', 'sans-serif-bold-italic', 'monospace',
  ])('maps every letter of %s to the right character', (variant) => {
    const styled = styleMathText(ALL, variant);
    expect(Array.from(styled)).toHaveLength(ALL.length);
    expect(styled.normalize('NFKC')).toBe(ALL);
    expect(Array.from(styled).some((char) => ALL.includes(char))).toBe(false);
  });

  it.each(['bold', 'italic', 'bold-italic', 'bold-sans-serif', 'sans-serif-bold-italic'])(
    'maps the Greek letters of %s', (variant) => {
      const styled = styleMathText(GREEK, variant);
      expect(styled.normalize('NFKC')).toBe(GREEK);
      expect(Array.from(styled).some((char) => GREEK.includes(char))).toBe(false);
    },
  );

  it('leaves alone what has no styled form, and unknown styles', () => {
    expect(styleMathText('=+中', 'bold')).toBe('=+中');
    expect(styleMathText('x', 'normal')).toBe('x');
    expect(styleMathText('x', 'constructor')).toBe('x');
  });
});
