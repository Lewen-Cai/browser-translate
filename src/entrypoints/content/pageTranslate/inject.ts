import { PAGE_TRANSLATE_CSS, PAGE_TRANSLATE_STYLE_ID } from './styles';
import { cloneFormula, renderFormulaText } from '../math/formulas';
import type { TranslationUnit } from './units';

/**
 * Inserts and manages the bilingual translation nodes in the page DOM. One node
 * per translation unit, tracked in a Map for clean teardown.
 */
export class BilingualInjector {
  private nodes = new Map<TranslationUnit, HTMLElement>();
  private styleInjected = false;

  constructor(private readonly doc: Document) {}

  private ensureStyles(): void {
    if (this.styleInjected || this.doc.getElementById(PAGE_TRANSLATE_STYLE_ID)) {
      this.styleInjected = true;
      return;
    }
    const style = this.doc.createElement('style');
    style.id = PAGE_TRANSLATE_STYLE_ID;
    style.textContent = PAGE_TRANSLATE_CSS;
    this.doc.head.appendChild(style);
    this.styleInjected = true;
  }

  /** Insert a shimmer placeholder node right after the unit's text. Idempotent per unit. */
  placeLoading(unit: TranslationUnit): void {
    this.ensureStyles();
    if (this.nodes.has(unit)) return;
    // A <span>, since a <div> is not allowed inside a paragraph or heading.
    const node = this.doc.createElement('span');
    node.className = 'bt-bilingual';
    const shimmer = this.doc.createElement('span');
    shimmer.className = 'bt-bilingual-loading';
    node.appendChild(shimmer);
    this.insertNode(unit, node);
    this.nodes.set(unit, node);
  }

  /**
   * Put the node inside the element whose text it translates, so it takes on
   * that element's font, size, colour and spacing: a heading's translation looks
   * like a heading. Where a new line inside would not work — the element lays
   * its children out in a row or grid, or cuts its text off after a few lines —
   * the node goes after it instead and copies the font.
   */
  private insertNode({ host, before }: TranslationUnit, node: HTMLElement): void {
    const style = this.doc.defaultView!.getComputedStyle(host);
    const clamp = style.getPropertyValue('-webkit-line-clamp');
    if (!/flex|grid/u.test(style.display) && (!clamp || clamp === 'none')) {
      host.insertBefore(node, before);
      if (style.whiteSpace === 'nowrap') node.style.whiteSpace = 'normal';
      else if (style.whiteSpace === 'pre') node.style.whiteSpace = 'pre-wrap';
      return;
    }
    let after: Element = host;
    while (after.nextElementSibling?.classList.contains('bt-bilingual')) after = after.nextElementSibling;
    after.insertAdjacentElement('afterend', node);
    node.style.setProperty('font', style.font, 'important');
    node.style.setProperty('color', style.color, 'important');
    this.applyParentLayout(host, node);
  }

  /** Make the node take its own full-width row inside flex/grid parents. */
  private applyParentLayout(host: HTMLElement, node: HTMLElement): void {
    const parent = host.parentElement;
    if (!parent) return;
    const display = this.doc.defaultView?.getComputedStyle(parent).display ?? '';
    if (display === 'flex' || display === 'inline-flex') {
      node.style.flexBasis = '100%';
      node.style.width = '100%';
    } else if (display === 'grid' || display === 'inline-grid') {
      node.style.gridColumn = '1 / -1';
    }
  }

  setTranslation(unit: TranslationUnit, text: string, lang: string): void {
    const node = this.nodes.get(unit);
    if (!node) return;
    node.lang = lang; // picks the right glyphs for Chinese, Japanese and Korean
    if (unit.formulas.length === 0) node.textContent = text;
    else renderFormulaText(node, text, unit.formulas, false, cloneFormula);
  }

  setError(unit: TranslationUnit, message: string, retryLabel: string, onRetry: () => void): void {
    const node = this.nodes.get(unit);
    if (!node) return;
    node.textContent = '';
    const err = this.doc.createElement('span');
    err.className = 'bt-bilingual-error';
    err.textContent = `${message} · ${retryLabel}`;
    err.addEventListener('click', (event) => {
      // The text may sit inside a link; retrying must not follow it.
      event.preventDefault();
      event.stopPropagation();
      onRetry();
    });
    node.appendChild(err);
  }

  /** Reset a unit back to loading (used by retry). */
  resetToLoading(unit: TranslationUnit): void {
    const node = this.nodes.get(unit);
    if (!node) return;
    node.textContent = '';
    const shimmer = this.doc.createElement('span');
    shimmer.className = 'bt-bilingual-loading';
    node.appendChild(shimmer);
  }

  teardown(): void {
    for (const node of this.nodes.values()) node.remove();
    this.nodes.clear();
    this.doc.getElementById(PAGE_TRANSLATE_STYLE_ID)?.remove();
    this.styleInjected = false; // load-bearing: lets a later enable() re-inject the stylesheet
  }
}
