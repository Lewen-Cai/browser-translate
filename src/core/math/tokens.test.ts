import { describe, it, expect } from 'vitest';
import {
  withFormulaRule, formulaToken, formulaTokensIntact, hasFormulaTokens, hasProse, replaceFormulaTokens, splitFormulaText,
} from './tokens';

describe('formula tokens', () => {
  it('detects tokens, tolerating spaces a service may add inside them', () => {
    expect(hasFormulaTokens(['plain', `x ${formulaToken(0)}`])).toBe(true);
    expect(hasFormulaTokens(['⟦ 2 ⟧'])).toBe(true);
    expect(hasFormulaTokens(['[0] a citation', 'no tokens'])).toBe(false);
  });

  it('knows a formula-only text has nothing to translate', () => {
    expect(hasProse('⟦0⟧, ⟦1⟧.')).toBe(false);
    expect(hasProse('⟦0⟧ (1.2)')).toBe(false); // an equation and its number
    expect(hasProse('We use ⟦0⟧.')).toBe(true);
    expect(hasProse('第⟦0⟧步')).toBe(true);
  });

  it('splits text around tokens in order, repeating a token the model repeated', () => {
    expect(splitFormulaText('a ⟦1⟧ b ⟦0⟧⟦1⟧', 2)).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'formula', index: 1 },
      { kind: 'text', text: ' b ' },
      { kind: 'formula', index: 0 },
      { kind: 'formula', index: 1 },
    ]);
  });

  it('reads a token whose closing bracket a service mangled', () => {
    expect(splitFormulaText('范围是⟦0/，但⟦1⟧', 2)).toEqual([
      { kind: 'text', text: '范围是' },
      { kind: 'formula', index: 0 },
      { kind: 'text', text: '，但' },
      { kind: 'formula', index: 1 },
    ]);
    // The space after an unclosed token belongs to the sentence.
    expect(splitFormulaText('a ⟦0 b', 1)).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'formula', index: 0 },
      { kind: 'text', text: ' b' },
    ]);
  });

  it('drops tokens naming no formula and joins the text around them', () => {
    expect(splitFormulaText('a ⟦7⟧b', 1)).toEqual([{ kind: 'text', text: 'a b' }]);
  });

  it('holds back a token still arriving, but reads it in finished text', () => {
    expect(splitFormulaText('value ⟦', 1, true)).toEqual([{ kind: 'text', text: 'value ' }]);
    expect(splitFormulaText('value ⟦1', 2, true)).toEqual([{ kind: 'text', text: 'value ' }]);
    expect(splitFormulaText('答案是 ⟦0', 1)).toEqual([
      { kind: 'text', text: '答案是 ' },
      { kind: 'formula', index: 0 },
    ]);
  });

  it('leaves text without tokens alone', () => {
    expect(splitFormulaText('just [1] text', 0)).toEqual([{ kind: 'text', text: 'just [1] text' }]);
    expect(splitFormulaText('', 0)).toEqual([]);
  });

  it('adds the prompt rule only when a text carries tokens, leaving other prompts byte-identical', () => {
    expect(withFormulaRule('SYSTEM', ['plain text'])).toBe('SYSTEM');
    expect(withFormulaRule('SYSTEM', ['plain', 'with ⟦0⟧'])).toMatch(/^SYSTEM\nTokens like ⟦0⟧ stand for mathematical formulas\./u);
  });

  it('checks that a result kept every formula exactly as often as the source', () => {
    expect(formulaTokensIntact('a ⟦0⟧ b ⟦1⟧', '乙 ⟦1⟧ 甲 ⟦0⟧')).toBe(true);
    expect(formulaTokensIntact('a ⟦0⟧ b ⟦1⟧', '甲乙 ⟦0/')).toBe(false); // lost one
    expect(formulaTokensIntact('a ⟦0⟧', '⟦0⟧ 甲 ⟦0⟧')).toBe(false); // repeated
    expect(formulaTokensIntact('a ⟦0⟧', '甲 ⟦0/')).toBe(true); // mangled but readable
    expect(formulaTokensIntact('plain', 'plain')).toBe(true);
  });

  it('replaces tokens with plain stand-ins', () => {
    expect(replaceFormulaTokens('取 ⟦0⟧ 与 ⟦1⟧', ['$\\omega$', '$\\alpha$'])).toBe('取 $\\omega$ 与 $\\alpha$');
  });
});
