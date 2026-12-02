import { describe, it, expect, beforeEach } from 'vitest';
import {
  extractBlockText, extractRangeText, formulaTextAsPlain, isFormulaOnly, renderFormulaText,
} from './formulas';

/** KaTeX's shape: hidden MathML with the TeX in an annotation, then the visible copy. */
function katex(tex: string, mathml: string, visible: string, display = false): string {
  const inner =
    '<span class="katex"><span class="katex-mathml">' +
    `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ''}>` +
    `<semantics><mrow>${mathml}</mrow><annotation encoding="application/x-tex">${tex}</annotation></semantics>` +
    `</math></span><span class="katex-html" aria-hidden="true"><span class="base">${visible}</span></span></span>`;
  return display ? `<span class="katex-display">${inner}</span>` : inner;
}

const X_EQ_2 = katex('x = 2', '<mi>x</mi><mo>=</mo><mn>2</mn>', '<span>x</span><span>=</span><span>2</span>');

function mount(html: string): HTMLElement {
  document.body.innerHTML = `<main>${html}</main>`;
  return document.querySelector('main')!;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('extractBlockText', () => {
  it('reads a paragraph without formulas exactly as before', () => {
    const p = mount('<p>  Plain  <b>words</b>\n here. </p>').querySelector('p')!;
    expect(extractBlockText(p)).toEqual({ text: (p.textContent ?? '').trim(), formulas: [] });
  });

  it('reads a KaTeX formula once, as a token, instead of three times', () => {
    const p = mount(`<p>We set ${X_EQ_2} here.</p>`).querySelector('p')!;
    const { text, formulas } = extractBlockText(p);
    expect(text).toBe('We set ⟦0⟧ here.');
    expect(formulas).toHaveLength(1);
    expect(formulas[0]).toMatchObject({ tex: 'x = 2', text: 'x=2', display: false });
  });

  it('numbers several formulas in reading order', () => {
    const y = katex('y', '<mi>y</mi>', 'y');
    const p = mount(`<p>From ${X_EQ_2} to ${y}.</p>`).querySelector('p')!;
    const { text, formulas } = extractBlockText(p);
    expect(text).toBe('From ⟦0⟧ to ⟦1⟧.');
    expect(formulas.map((f) => f.tex)).toEqual(['x = 2', 'y']);
  });

  it('reads MathJax 2, taking its TeX from the script and skipping the preview', () => {
    const p = mount(
      '<p>Let <span class="MathJax_Preview">y</span><span class="MathJax">' +
      '<span class="MJX_Assistive_MathML"><math><mi>y</mi></math></span>y</span>' +
      '<script type="math/tex">y</script> vary.</p>',
    ).querySelector('p')!;
    const { text, formulas } = extractBlockText(p);
    expect(text).toBe('Let ⟦0⟧ vary.');
    expect(formulas[0]?.tex).toBe('y');
  });

  it('reads MediaWiki math, taking its TeX from the alt text', () => {
    const p = mount(
      '<p>So <span class="mwe-math-element"><span class="mwe-math-mathml-inline" style="display: none;">' +
      '<math alttext="{\\displaystyle a+b}"><mi>a</mi><mo>+</mo><mi>b</mi></math></span>' +
      '<img alt="{\\displaystyle a+b}"></span> holds.</p>',
    ).querySelector('p')!;
    const { text, formulas } = extractBlockText(p);
    expect(text).toBe('So ⟦0⟧ holds.');
    expect(formulas[0]?.tex).toBe('a+b');
  });

  it('reads MathJax without assistive MathML by its speech label', () => {
    const p = mount('<p>Let <mjx-container class="MathJax" jax="CHTML" aria-label="x squared">' +
      '<mjx-math aria-hidden="true"><mjx-c></mjx-c></mjx-math></mjx-container> grow.</p>').querySelector('p')!;
    const { text, formulas } = extractBlockText(p);
    expect(text).toBe('Let ⟦0⟧ grow.');
    expect(formulas[0]).toMatchObject({ tex: null, math: null, text: 'x squared' });
  });

  it('reads text the old way when the page itself writes the token bracket', () => {
    const p = mount(`<p>The meaning ⟦1⟧ of a numeral is ${X_EQ_2}.</p>`).querySelector('p')!;
    expect(extractBlockText(p)).toEqual({ text: (p.textContent ?? '').trim(), formulas: [] });
    expect(isFormulaOnly(p)).toBe(false);
  });

  it('counts an equation with only its number as formula-only', () => {
    const p = mount(`<p>${katex('z', '<mi>z</mi>', 'z', true)} (1)</p>`).querySelector('p')!;
    expect(isFormulaOnly(p)).toBe(true);
  });

  it('marks display formulas', () => {
    const p = mount(`<p>${katex('z', '<mi>z</mi>', 'z', true)}</p>`).querySelector('p')!;
    expect(isFormulaOnly(p)).toBe(true);
  });

  it('does not call a block with prose formula-only', () => {
    const p = mount(`<p>We set ${X_EQ_2} here.</p>`).querySelector('p')!;
    expect(isFormulaOnly(p)).toBe(false);
    expect(isFormulaOnly(mount('<p>No math.</p>').querySelector('p')!)).toBe(false);
  });
});

describe('extractRangeText', () => {
  it('returns the browser text untouched when no formula is selected', () => {
    const p = mount(`<p>Before. <span id="a">Only this.</span> ${X_EQ_2}</p>`).querySelector('p')!;
    const range = document.createRange();
    range.selectNodeContents(p.querySelector('#a')!);
    expect(extractRangeText(range, 'browser text')).toEqual({ text: 'browser text', formulas: [] });
  });

  it('takes a formula the selection only touches as a whole', () => {
    const p = mount(`<p>We set ${X_EQ_2} here.</p>`).querySelector('p')!;
    const range = document.createRange();
    range.setStart(p.firstChild!, 3); // inside "We set "
    const visibleTwo = p.querySelector('.katex-html .base')!.lastChild!.firstChild!;
    range.setEnd(visibleTwo, 0);
    const { text, formulas } = extractRangeText(range, 'ignored');
    expect(text).toBe('set ⟦0⟧');
    expect(formulas).toHaveLength(1);
  });

  it('cuts the text at the selection ends', () => {
    const p = mount(`<p>We set ${X_EQ_2} here.</p>`).querySelector('p')!;
    const range = document.createRange();
    range.setStart(p.firstChild!, 0);
    range.setEnd(p.lastChild!, 3); // " he"
    expect(extractRangeText(range, 'ignored').text).toBe('We set ⟦0⟧ he');
  });

  it('sends the TeX for a selection inside one formula', () => {
    const p = mount(`<p>We set ${X_EQ_2} here.</p>`).querySelector('p')!;
    const range = document.createRange();
    range.selectNodeContents(p.querySelector('.katex-html')!);
    expect(extractRangeText(range, 'ignored')).toEqual({ text: '$x = 2$', formulas: [] });
  });

  it('keeps paragraph breaks across a multi-paragraph selection', () => {
    const main = mount(`<p>One ${X_EQ_2}.</p><p>Two.</p>`);
    const range = document.createRange();
    range.selectNodeContents(main);
    expect(extractRangeText(range, 'ignored').text).toBe('One ⟦0⟧.\n\nTwo.');
  });
});

describe('renderFormulaText', () => {
  it('puts the page formula back as clean MathML, between text nodes', () => {
    const p = mount(`<p>We set ${X_EQ_2} here.</p>`).querySelector('p')!;
    const { formulas } = extractBlockText(p);
    const target = document.createElement('div');
    renderFormulaText(target, '设 ⟦0⟧ 于此⟦9⟧。', formulas);
    expect(target.textContent).toBe('设 x=2 于此。');
    const math = target.querySelector('math')!;
    expect(math.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
    expect(target.querySelector('annotation')).toBeNull();
    expect(target.querySelector('.katex-html')).toBeNull();
  });

  it('copies presentation attributes only', () => {
    const p = mount(
      '<p>Take <math><mi id="dup" class="c" onclick="alert(1)" href="javascript:alert(1)" ' +
      'style="color:red" mathvariant="normal">x</mi></math> now.</p>',
    ).querySelector('p')!;
    const { formulas } = extractBlockText(p);
    const target = document.createElement('div');
    renderFormulaText(target, '⟦0⟧', formulas);
    const mi = target.querySelector('mi')!;
    expect(Array.from(mi.attributes).map((a) => a.name)).toEqual(['mathvariant']);
  });

  it('keeps letter styles browsers do not draw, by writing the styled letters', () => {
    const p = mount('<p>Let <math><mi mathvariant="bold">w</mi><mo>∈</mo>' +
      '<mi mathvariant="double-struck">R</mi></math> vary.</p>').querySelector('p')!;
    const target = document.createElement('div');
    renderFormulaText(target, '⟦0⟧', extractBlockText(p).formulas);
    expect(target.textContent).toBe('𝐰∈ℝ');
    expect(target.querySelector('[mathvariant]')).toBeNull();
  });

  it('shows a display formula as a block', () => {
    const p = mount(`<p>Then ${katex('z', '<mi>z</mi>', 'z', true)} follows.</p>`).querySelector('p')!;
    const { formulas } = extractBlockText(p);
    const target = document.createElement('div');
    renderFormulaText(target, '⟦0⟧', formulas);
    expect(target.querySelector('math')?.getAttribute('display')).toBe('block');
    // Its own line already: the breaks around it would be blank lines.
    renderFormulaText(target, '于是：\n⟦0⟧\n随后。', formulas);
    expect(Array.from(target.childNodes).map((n) => n.textContent)).toEqual(['于是：', 'z', '随后。']);
  });

  it('falls back to the formula text where there is no MathML', () => {
    const p = mount('<p>Plot <mjx-container display="true">q</mjx-container> here.</p>').querySelector('p')!;
    const { formulas } = extractBlockText(p);
    const target = document.createElement('div');
    renderFormulaText(target, 'a ⟦0⟧ b', formulas);
    expect(target.textContent).toBe('a q b');
  });
});

describe('formulaTextAsPlain', () => {
  it('writes formulas out as TeX for the clipboard', () => {
    const p = mount(`<p>We set ${X_EQ_2} and ${katex('z', '<mi>z</mi>', 'z', true)}.</p>`).querySelector('p')!;
    const { formulas } = extractBlockText(p);
    expect(formulaTextAsPlain('设 ⟦0⟧ 和 ⟦1⟧。', formulas)).toBe('设 $x = 2$ 和 $$z$$。');
    expect(formulaTextAsPlain('no formulas', [])).toBe('no formulas');
  });
});
