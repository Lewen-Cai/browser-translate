import { formulaToken, hasProse, replaceFormulaTokens, splitFormulaText } from '~/core/math/tokens';
import { styleMathText } from '~/core/math/variants';

/**
 * Rendered math, read and written back.
 *
 * Math renderers keep several copies of a formula in the DOM: KaTeX has a
 * visually hidden MathML copy whose <annotation> holds the TeX source, next to
 * the visible HTML rendering; MathJax keeps assistive MathML and, in version 2,
 * the TeX in a <script>; MediaWiki keeps hidden MathML beside an image. Read as
 * text, one formula arrives two or three times over. Here each formula is one
 * token in the text, and the page's own MathML comes back at render time.
 *
 * Only a text with a formula in it takes this path. Everything else is read
 * exactly as before, so ordinary pages see no change at all.
 */
const ROOT_SELECTOR = [
  '.katex',                                     // KaTeX
  'mjx-container',                              // MathJax 3 and 4
  '.MathJax_Display', '.MathJax', '.MathJax_SVG_Display', '.MathJax_SVG', '.MathJax_CHTML', // MathJax 2
  '.mwe-math-element',                          // MediaWiki
  'math',                                       // MathML written by hand
].join(',');

/** Left out of the text: never rendered, or a renderer's leftover. */
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export interface Formula {
  /** The page's own element for it. */
  source: Element;
  /** The TeX source, when the page kept one. */
  tex: string | null;
  /** The page's MathML for it, copied at render time. */
  math: Element | null;
  /** What the formula reads as, for when there is no MathML. */
  text: string;
  /** Set apart on its own line rather than inside a sentence. */
  display: boolean;
}

export interface ExtractedText {
  text: string;
  formulas: Formula[];
}

/** The outermost formula `node` sits inside, if any. */
function enclosingFormula(node: Node): Element | null {
  let el = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  let found: Element | null = null;
  while (el) {
    const root: Element | null = el.closest(ROOT_SELECTOR);
    if (!root) break;
    found = root;
    el = root.parentElement;
  }
  return found;
}

export function containsFormula(el: Element): boolean {
  return el.querySelector(ROOT_SELECTOR) !== null || enclosingFormula(el) !== null;
}

function texSource(root: Element): string | null {
  const annotation = root.querySelector('annotation[encoding="application/x-tex"]');
  if (annotation?.textContent?.trim()) return annotation.textContent.trim();
  const math = root.localName === 'math' ? root : root.querySelector('math');
  const alt = math?.getAttribute('alttext')?.trim();
  if (alt) return alt.replace(/^\{\\displaystyle\s*([\s\S]*)\}$/u, '$1').trim();
  // MathJax 2 keeps the source in a script right after the rendering.
  const next = root.nextElementSibling;
  if (next?.localName === 'script' && /^math\/tex/u.test(next.getAttribute('type') ?? '')) {
    return next.textContent?.trim() || null;
  }
  return null;
}

function isDisplay(root: Element): boolean {
  const math = root.localName === 'math' ? root : root.querySelector('math');
  return math?.getAttribute('display') === 'block' ||
    root.closest('.katex-display') !== null ||
    root.matches('.MathJax_Display, .MathJax_SVG_Display, mjx-container[display="true"]') ||
    root.querySelector('.mwe-math-mathml-display') !== null;
}

/** Whether `el` is a formula, and if so one inside a sentence or on its own line. */
export function formulaKind(el: Element): 'inline' | 'display' | null {
  if (!el.matches(ROOT_SELECTOR)) return null;
  return isDisplay(el) ? 'display' : 'inline';
}

function describe(root: Element): Formula {
  const math = root.localName === 'math' ? root : root.querySelector('math');
  const visible = root.querySelector('.katex-html') ?? math ?? root;
  // MathJax without assistive MathML draws its glyphs with CSS, leaving no
  // text; its speech label is then the only reading of the formula.
  const label = root.getAttribute('aria-label') ?? root.querySelector('[aria-label]')?.getAttribute('aria-label');
  return {
    source: root,
    tex: texSource(root),
    math,
    text: ((visible.textContent ?? '').trim() || label || '').replace(/\s+/gu, ' ').trim(),
    display: isDisplay(root),
  };
}

/** What a formula becomes in plain text: TeX in dollars where the page kept it. */
function formulaPlainText(formula: Formula): string {
  if (formula.tex) return formula.display ? `$$${formula.tex}$$` : `$${formula.tex}$`;
  return formula.text;
}

/**
 * Text from `root` — all of it, or only what `range` covers — with every
 * formula as a token. A formula the range only touches counts whole: half of a
 * formula means nothing. Line breaks follow the rendered blocks, the way the
 * browser's own selection text does.
 *
 * Null when the page's own text holds the token bracket: its `⟦1⟧` could not be
 * told apart from ours, so such text is read the old way.
 */
function serialize(root: Element, range: Range | null): ExtractedText | null {
  const formulas: Formula[] = [];
  const view = root.ownerDocument.defaultView;
  let out = '';
  let clash = false;

  const visit = (node: Node): void => {
    if (range && !range.intersectsNode(node)) return;
    if (node.nodeType === Node.TEXT_NODE) {
      let data = (node as Text).data;
      if (range && node === range.endContainer) data = data.slice(0, range.endOffset);
      if (range && node === range.startContainer) data = data.slice(range.startOffset);
      const parent = node.parentElement;
      const pre = parent && view ? view.getComputedStyle(parent).whiteSpace.startsWith('pre') : false;
      if (data.includes('⟦')) clash = true;
      out += pre ? data : data.replace(/\s+/gu, ' ');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.matches(ROOT_SELECTOR)) {
      out += formulaToken(formulas.length);
      formulas.push(describe(el));
      return;
    }
    if (SKIP_TAGS.has(el.tagName) || el.matches('.MathJax_Preview')) return;
    const style = view?.getComputedStyle(el);
    if (style?.display === 'none' || (el as HTMLElement).hidden) return;
    if (el.tagName === 'BR') { out += '\n'; return; }
    const block = !!style?.display && !style.display.startsWith('inline') && style.display !== 'contents';
    if (block) out += '\n';
    el.childNodes.forEach(visit);
    if (block) out += '\n';
  };
  visit(root);
  if (clash) return null;

  const text = out
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/gu, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  return { text, formulas };
}

/**
 * Nothing but formulas is nothing to translate. Rather than send bare tokens,
 * send what the formulas say, so the reader still sees an answer about them.
 */
function settle(extracted: ExtractedText): ExtractedText {
  if (extracted.formulas.length === 0 || hasProse(extracted.text)) return extracted;
  return { text: replaceFormulaTokens(extracted.text, extracted.formulas.map(formulaPlainText)), formulas: [] };
}

/** A page block's text, as full-page translation sends it. */
export function extractBlockText(block: Element): ExtractedText {
  const extracted = containsFormula(block) ? serialize(block, null) : null;
  return extracted ? settle(extracted) : { text: (block.textContent ?? '').trim(), formulas: [] };
}

/** The text of one stretch of a page block, for a block translated in parts. */
export function extractRunText(range: Range): ExtractedText {
  const ancestor = range.commonAncestorContainer;
  const scope = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor as Element : ancestor.parentElement!;
  return serialize(scope, range) ?? { text: range.toString().trim(), formulas: [] };
}

/**
 * The text a selection covers. `plain` is the browser's own reading of it, and
 * is what comes back whenever no formula is involved.
 */
export function extractRangeText(range: Range, plain: string): ExtractedText {
  const ancestor = range.commonAncestorContainer;
  const inside = enclosingFormula(ancestor);
  if (inside) return settle(serialize(inside, null)!); // a formula root: no page text in it
  const scope = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor as Element : ancestor.parentElement;
  if (!scope) return { text: plain, formulas: [] };
  const touched = Array.from(scope.querySelectorAll(ROOT_SELECTOR)).some((el) => range.intersectsNode(el));
  if (!touched) return { text: plain, formulas: [] };
  const extracted = serialize(scope, range);
  return extracted ? settle(extracted) : { text: plain, formulas: [] };
}

const MATHML_TAGS = new Set([
  'math', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace', 'msub', 'msup', 'msubsup',
  'munder', 'mover', 'munderover', 'mfrac', 'msqrt', 'mroot', 'mstyle', 'mpadded',
  'mphantom', 'menclose', 'mtable', 'mtr', 'mtd', 'mlabeledtr', 'mmultiscripts',
  'mprescripts', 'none', 'semantics', 'merror', 'mfenced',
]);

/** Presentation attributes only: no ids, handlers, links, classes or styles. */
const MATHML_ATTRS = new Set([
  'display', 'displaystyle', 'scriptlevel', 'mathvariant', 'mathsize', 'dir',
  'stretchy', 'fence', 'separator', 'separators', 'form', 'largeop', 'movablelimits',
  'symmetric', 'accent', 'accentunder', 'lspace', 'rspace', 'minsize', 'maxsize',
  'linethickness', 'width', 'height', 'depth', 'voffset', 'notation', 'open', 'close',
  'columnalign', 'rowalign', 'columnspacing', 'rowspacing', 'columnlines', 'rowlines',
  'frame', 'framespacing', 'rowspan', 'columnspan', 'align', 'bevelled',
]);

/** Rebuild MathML element by element, keeping presentation and nothing else. */
function copyMathml(source: Element, doc: Document): Element | null {
  const name = source.localName;
  if (name === 'annotation' || name === 'annotation-xml') return null;
  // An element we do not know still holds content: keep that as a plain row.
  const copy = doc.createElementNS(MATHML_NS, MATHML_TAGS.has(name) ? name : 'mrow');
  for (const attr of Array.from(source.attributes)) {
    if (MATHML_ATTRS.has(attr.name)) copy.setAttribute(attr.name, attr.value);
  }
  // Browsers only know "normal"; every other letter style goes into the letters.
  const variant = source.closest('[mathvariant]')?.getAttribute('mathvariant') ?? 'normal';
  if (variant !== 'normal') copy.removeAttribute('mathvariant');
  source.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) copy.appendChild(doc.createTextNode(styleMathText((child as Text).data, variant)));
    else if (child.nodeType === Node.ELEMENT_NODE) {
      const inner = copyMathml(child as Element, doc);
      if (inner) copy.appendChild(inner);
    }
  });
  return copy;
}

/** A fresh, inert copy of the formula to show beside the translation. */
function renderFormula(formula: Formula, doc: Document): Node {
  if (formula.math) {
    const copy = copyMathml(formula.math, doc);
    if (copy) {
      if (formula.display) copy.setAttribute('display', 'block');
      return copy;
    }
  }
  return doc.createTextNode(formula.text || formulaPlainText(formula));
}

/**
 * The formula as the page itself draws it, for a translation placed in the page
 * where the renderer's stylesheet and fonts apply. Ids must stay unique and are
 * dropped: what refers to them still finds the original.
 */
export function cloneFormula(formula: Formula): Node {
  const clone = formula.source.cloneNode(true) as Element;
  clone.querySelectorAll('script').forEach((script) => script.remove());
  for (const el of [clone, ...Array.from(clone.querySelectorAll('*'))]) {
    for (const { name } of Array.from(el.attributes)) {
      if (name === 'id' || name.startsWith('on')) el.removeAttribute(name);
    }
  }
  return clone;
}

/**
 * Fill `target` with `text`, its tokens replaced by the formulas. Text goes in
 * as text nodes only: a model cannot add markup, it can only point at formulas
 * the page already had. `streaming` holds back a token still arriving; `render`
 * decides how a formula is drawn.
 */
export function renderFormulaText(
  target: Element, text: string, formulas: readonly Formula[], streaming = false,
  render: (formula: Formula, doc: Document) => Node = renderFormula,
): void {
  const doc = target.ownerDocument;
  const parts = splitFormulaText(text, formulas.length, streaming);
  const isDisplay = (i: number) => {
    const part = parts[i];
    return part?.kind === 'formula' && formulas[part.index]!.display;
  };
  const nodes = parts.map((part, i) => {
    if (part.kind === 'formula') return render(formulas[part.index]!, doc);
    // A display formula is its own line already; the line breaks around it
    // would add a blank line under `white-space: pre-wrap`.
    let value = part.text;
    if (isDisplay(i - 1)) value = value.replace(/^[^\S\n]*\n/u, '');
    if (isDisplay(i + 1)) value = value.replace(/\n[^\S\n]*$/u, '');
    return doc.createTextNode(value);
  });
  target.replaceChildren(...nodes);
}

/** The text with formulas written out, for the clipboard. */
export function formulaTextAsPlain(text: string, formulas: readonly Formula[]): string {
  return formulas.length === 0 ? text : replaceFormulaTokens(text, formulas.map(formulaPlainText));
}
