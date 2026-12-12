import { describe, it, expect } from 'vitest';
import { readUnits } from './units';

const formula = (tex: string) =>
  `<span class="katex"><span class="katex-mathml"><math><semantics><mi>${tex}</mi>` +
  `<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>` +
  `<span class="katex-html" aria-hidden="true">${tex}</span></span>`;
const display = (tex: string) => `<span class="katex-display" style="display:block">${formula(tex)}</span>`;

function read(html: string) {
  document.body.innerHTML = html;
  const block = document.body.firstElementChild as HTMLElement;
  return { block, units: readUnits(block) };
}

describe('readUnits', () => {
  it('reads an uninterrupted block whole, exactly as its text', () => {
    const { block, units } = read('<p>  Plain <b>words</b>\n and <a href="#">links</a>. </p>');
    expect(units).toEqual([{ text: block.textContent!.trim(), formulas: [], host: block, before: null }]);
  });

  it('cuts a paragraph at a display formula, leaving the formula out', () => {
    const { block, units } = read(`<p>The model is ${display('y')} where ${formula('x')} is the input.</p>`);
    expect(units.map((u) => u.text)).toEqual(['The model is', 'where ⟦0⟧ is the input.']);
    expect(units[0]!.before).toBe(block.querySelector('.katex-display'));
    expect(units[1]).toMatchObject({ host: block, before: null });
    expect(units[1]!.formulas.map((f) => f.tex)).toEqual(['x']);
  });

  it('cuts at a picture on its own line but not at one inside the text', () => {
    expect(read('<p>Above. <img style="display:block"> Below.</p>').units.map((u) => u.text))
      .toEqual(['Above.', 'Below.']);
    expect(read('<p>Press <img> to go on.</p>').units).toHaveLength(1);
  });

  it('drops stretches with nothing to translate', () => {
    expect(read(`<p>${display('a')}, ${display('b')} (1)</p>`).units).toEqual([]);
  });

  it('leaves out blocks of only a formula, code or numbers', () => {
    expect(read(`<p>${formula('x')}</p>`).units).toEqual([]);
    expect(read(`<p>${display('x')} (1)</p>`).units).toEqual([]);
    expect(read('<li><code>row-reverse</code></li>').units).toEqual([]);
    expect(read('<p>1,185 (66.6%)</p>').units).toEqual([]);
  });

  it('keeps code and numbers that stand among words', () => {
    expect(read('<li><code>row</code>: left to right</li>').units.map((u) => u.text)).toEqual(['row: left to right']);
    expect(read('<p>In 2026</p>').units).toHaveLength(1);
    expect(read('<p>第 3 章</p>').units).toHaveLength(1);
  });

  it('leaves nested blocks and code to themselves', () => {
    const { units } = read('<li>Lead-in text<ul><li>Nested item</li></ul><pre>code()</pre>Closing text</li>');
    expect(units.map((u) => u.text)).toEqual(['Lead-in text', 'Closing text']);
  });

  it('reads text held by a plain nested element inside that element', () => {
    const { block, units } = read('<li><div>Wrapped item text</div></li>');
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ text: 'Wrapped item text', host: block.firstElementChild, before: null });
  });

  it('keeps inline markup and line breaks together in one stretch', () => {
    const { units } = read('<p>One <b>bold</b><br>two<img style="display:block">three</p>');
    expect(units.map((u) => u.text)).toEqual(['One bold\ntwo', 'three']);
  });

  it('is not interrupted by something taken out of the flow', () => {
    expect(read('<h2>Title<a href="#t" style="display:block;position:absolute">#</a></h2>').units).toHaveLength(1);
    expect(read('<h2><a href="#t" style="display:block;float:left">#</a>Title</h2>').units).toHaveLength(1);
  });
});
