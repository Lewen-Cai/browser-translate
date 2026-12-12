import { hasProse } from '~/core/math/tokens';
import { extractBlockText, extractRunText, formulaKind, type ExtractedText } from '../math/formulas';
import { BLOCK_SELECTOR, isSkippable } from './collectBlocks';

/** A piece of a block that is translated as one, and where its translation goes. */
export interface TranslationUnit extends ExtractedText {
  host: HTMLElement;
  /** The translation goes before this child of `host`; null means at its end. */
  before: Node | null;
}

const UNREAD_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const CODE_SELECTOR = 'code, kbd, samp';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

/** True when the element takes its own line and so ends the text before it. */
function breaksLine(style: CSSStyleDeclaration): boolean {
  if (!style.display || /^(inline|contents|ruby)/u.test(style.display)) return false;
  // Taken out of the flow (a heading's "#" link, say), it interrupts nothing.
  if (style.position === 'absolute' || style.position === 'fixed') return false;
  return !style.cssFloat || style.cssFloat === 'none';
}

/**
 * Cut a block where something on its own line interrupts its text: a display
 * formula, a picture, a nested list. Each stretch of text in between is one
 * unit, so its translation can follow it directly instead of piling up below
 * the whole block, and the formula or picture is not shown twice.
 *
 * A block nothing interrupts is a single unit, read exactly as a whole. A
 * stretch of only formulas, code or numbers has nothing to translate and is left
 * out: its translation would repeat it.
 * Nested blocks that are collected on their own are left to themselves.
 */
export function readUnits(block: HTMLElement): TranslationUnit[] {
  const view = block.ownerDocument.defaultView!;
  const units: TranslationUnit[] = [];
  let first: Node | null = null;
  let last: Node | null = null;
  let worded = false; // the stretch has words outside its formulas and code
  let interrupted = false;

  const extend = (node: Node) => {
    first ??= node;
    last = node;
  };
  const close = (host: HTMLElement, before: Node | null) => {
    if (first && last && worded) {
      const range = block.ownerDocument.createRange();
      range.setStartBefore(first);
      range.setEndAfter(last);
      const extracted = extractRunText(range);
      if (hasProse(extracted.text)) units.push({ ...extracted, host, before });
    }
    first = last = null;
    worded = false;
  };
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const { data, parentElement } = node as Text;
      if (data.trim()) extend(node);
      worded ||= /\p{L}/u.test(data) && !parentElement?.closest(CODE_SELECTOR);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (UNREAD_TAGS.has(el.tagName)) return;
    const formula = formulaKind(el);
    if (formula === 'inline') {
      extend(el);
      return;
    }
    const style = view.getComputedStyle(el);
    if (style.display === 'none') return;
    if (formula !== 'display' && !breaksLine(style)) {
      el.childNodes.forEach(visit);
      return;
    }
    interrupted = true;
    close(el.parentElement!, el);
    const readable = !formula && el.namespaceURI === HTML_NS && !el.matches(BLOCK_SELECTOR) && !isSkippable(el);
    if (!readable) return;
    el.childNodes.forEach(visit);
    close(el, null);
  };

  block.childNodes.forEach(visit);
  close(block, null);
  if (interrupted || units.length === 0) return units;
  return [{ ...extractBlockText(block), host: block, before: null }];
}
