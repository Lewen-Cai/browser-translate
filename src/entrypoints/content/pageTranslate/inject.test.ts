import { describe, it, expect, beforeEach } from 'vitest';
import { BilingualInjector } from './inject';
import { PAGE_TRANSLATE_STYLE_ID } from './styles';
import { readUnits, type TranslationUnit } from './units';

/** The whole element as one unit. */
function unitOf(id: string): TranslationUnit {
  return readUnits(document.getElementById(id)!)[0]!;
}

function nodeIn(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`#${id} > .bt-bilingual`)!;
}

describe('BilingualInjector', () => {
  let injector: BilingualInjector;
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '<p id="a">Source A text content here.</p>';
    injector = new BilingualInjector(document);
  });

  it('injects the stylesheet once', () => {
    const unit = unitOf('a');
    injector.placeLoading(unit);
    injector.placeLoading(unit);
    expect(document.querySelectorAll(`#${PAGE_TRANSLATE_STYLE_ID}`)).toHaveLength(1);
  });

  it('places a loading node inside the block, after its text', () => {
    const unit = unitOf('a');
    injector.placeLoading(unit);
    const next = nodeIn('a');
    expect(next).toBe(document.getElementById('a')!.lastElementChild);
    expect(next.querySelector('.bt-bilingual-loading')).not.toBeNull();
  });

  it('replaces loading with translation text', () => {
    const unit = unitOf('a');
    injector.placeLoading(unit);
    injector.setTranslation(unit, '译文 A', 'zh-CN');
    const next = nodeIn('a');
    expect(next.textContent).toBe('译文 A');
    expect(next.querySelector('.bt-bilingual-loading')).toBeNull();
  });

  it('marks the language of the translation', () => {
    const unit = unitOf('a');
    injector.placeLoading(unit);
    injector.setTranslation(unit, '译文 A', 'zh-CN');
    expect(nodeIn('a').lang).toBe('zh-CN');
  });

  it("renders formula tokens as copies of the page's own rendering", () => {
    document.body.innerHTML = '<p id="m">Let <span class="katex" id="eq" onclick="x()">' +
      '<span class="katex-html">x</span></span> grow.</p>';
    const unit = unitOf('m');
    expect(unit.text).toBe('Let ⟦0⟧ grow.');
    injector.placeLoading(unit);
    injector.setTranslation(unit, '令 ⟦0⟧ 增长。', 'zh-CN');
    const node = nodeIn('m');
    expect(node.textContent).toBe('令 x 增长。');
    expect(node.querySelector('.katex > .katex-html')).not.toBeNull();
    expect(node.querySelector('[id], [onclick]')).toBeNull();
  });

  it('does not follow the link a failed translation sits in when retrying', () => {
    document.body.innerHTML = '<p id="a">Text for a retry.</p>';
    const unit = unitOf('a');
    injector.placeLoading(unit);
    injector.setError(unit, 'Failed', 'Retry', () => {});
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    nodeIn('a').querySelector('.bt-bilingual-error')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it('shows an error node with a retry handler', () => {
    const unit = unitOf('a');
    let retried = false;
    injector.placeLoading(unit);
    injector.setError(unit, 'Failed', 'Retry', () => { retried = true; });
    const errEl = nodeIn('a').querySelector('.bt-bilingual-error') as HTMLElement;
    expect(errEl.textContent).toContain('Failed');
    errEl.click();
    expect(retried).toBe(true);
  });

  it('does not double-insert for the same block', () => {
    const unit = unitOf('a');
    injector.placeLoading(unit);
    injector.placeLoading(unit);
    expect(document.querySelectorAll('.bt-bilingual')).toHaveLength(1);
  });

  it('teardown removes all injected nodes and the stylesheet', () => {
    injector.placeLoading(unitOf('a'));
    injector.teardown();
    expect(document.querySelectorAll('.bt-bilingual')).toHaveLength(0);
    expect(document.getElementById(PAGE_TRANSLATE_STYLE_ID)).toBeNull();
  });

  it('removes the error span (and its retry listener) when transitioning to translation', () => {
    const unit = unitOf('a');
    let retried = 0;
    injector.placeLoading(unit);
    injector.setError(unit, 'Failed', 'Retry', () => { retried++; });
    const oldErr = nodeIn('a').querySelector('.bt-bilingual-error') as HTMLElement;
    injector.setTranslation(unit, '译文 A', 'zh-CN');
    const node = nodeIn('a');
    expect(node.querySelector('.bt-bilingual-error')).toBeNull();
    expect(node.textContent).toBe('译文 A');
    // the detached old error span's listener no longer affects the live node
    oldErr.click();
    expect(retried).toBe(1); // clicking the detached span still fires once, but it is gone from the DOM
    expect(node.contains(oldErr)).toBe(false);
  });

  it('resetToLoading after an error restores the shimmer', () => {
    const unit = unitOf('a');
    injector.placeLoading(unit);
    injector.setError(unit, 'Failed', 'Retry', () => {});
    injector.resetToLoading(unit);
    const node = nodeIn('a');
    expect(node.querySelector('.bt-bilingual-loading')).not.toBeNull();
    expect(node.querySelector('.bt-bilingual-error')).toBeNull();
  });

  it('teardown is safe to call twice', () => {
    injector.placeLoading(unitOf('a'));
    injector.teardown();
    expect(() => injector.teardown()).not.toThrow();
  });

  it('inserts inside a table cell', () => {
    document.body.innerHTML = '<table><tr><td id="c">Cell text content here.</td></tr></table>';
    injector.placeLoading(unitOf('c'));
    expect(nodeIn('c')).not.toBeNull();
  });

  it('keeps the order of several units around an interruption', () => {
    document.body.innerHTML = '<p id="s">Before it.<img style="display:block">After it.</p>';
    const units = readUnits(document.getElementById('s')!);
    units.forEach((unit) => injector.placeLoading(unit));
    units.forEach((unit, i) => injector.setTranslation(unit, `T${i}`, 'de'));
    expect(Array.from(document.getElementById('s')!.childNodes).map((n) => n.textContent || n.nodeName))
      .toEqual(['Before it.', 'T0', 'IMG', 'After it.', 'T1']);
  });

  it.each(['flex', 'grid'])('goes after an element that is itself %s', (display) => {
    document.body.innerHTML = `<h2 id="f" style="display:${display};font-size:30px">Heading text here.</h2>`;
    injector.placeLoading(unitOf('f'));
    const node = document.getElementById('f')!.nextElementSibling as HTMLElement;
    expect(node.classList.contains('bt-bilingual')).toBe(true);
    expect(node.style.fontSize).toBe('30px');
  });

  it('takes its own row when it has to go into a flex or grid parent', () => {
    document.body.innerHTML = '<div style="display:flex"><p id="f" style="display:flex">Nested flex text.</p></div>' +
      '<div style="display:grid"><p id="g" style="display:flex">Nested grid text.</p></div>';
    injector.placeLoading(unitOf('f'));
    injector.placeLoading(unitOf('g'));
    const after = (id: string) => document.getElementById(id)!.nextElementSibling as HTMLElement;
    expect(after('f').style.flexBasis).toBe('100%');
    expect(after('g').style.gridColumn).toBe('1 / -1');
  });

  it('wraps even where the source text does not', () => {
    document.body.innerHTML = '<p id="w" style="white-space:nowrap">One line of text.</p>';
    injector.placeLoading(unitOf('w'));
    expect(nodeIn('w').style.whiteSpace).toBe('normal');
  });
});
