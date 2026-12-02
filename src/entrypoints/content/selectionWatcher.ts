import { containsFormula, extractBlockText, extractRangeText, type Formula } from './math/formulas';

export interface SelectionInfo {
  /** The text to translate, each formula in it a token. */
  text: string;
  /** The formulas those tokens stand for, in token order. */
  formulas: Formula[];
  rect: DOMRect;
}

/**
 * The current selection, formulas read once each; null when nothing is
 * selected, or when it is longer than `maxLen` — checked on the browser's own
 * text first, so an oversized selection is never walked.
 */
export function readSelection(maxLen = Infinity): SelectionInfo | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const plain = sel.toString().trim();
  if (!plain || plain.length > maxLen) return null;
  const range = sel.getRangeAt(0);
  // Firefox can hold several ranges (table cells picked with Ctrl); only the
  // browser's text covers them all.
  const { text, formulas } = sel.rangeCount > 1
    ? { text: plain, formulas: [] }
    : extractRangeText(range, plain);
  if (!text) return null;
  return { text, formulas, rect: range.getBoundingClientRect() };
}

export interface SelectionWatcher {
  start: () => void;
  stop: () => void;
}

const MAX_LEN = 5000;
const DEBOUNCE_MS = 100;

export function createSelectionWatcher(
  onSelect: (info: SelectionInfo | null) => void,
): SelectionWatcher {
  let timer: number | undefined;

  const handler = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      onSelect(readSelection(MAX_LEN));
    }, DEBOUNCE_MS);
  };

  return {
    start() {
      document.addEventListener('selectionchange', handler);
      document.addEventListener('mouseup', handler);
    },
    stop() {
      document.removeEventListener('selectionchange', handler);
      document.removeEventListener('mouseup', handler);
      window.clearTimeout(timer);
    },
  };
}

/**
 * Used in hotkey mode when selection is empty — returns the text of
 * the block element containing the caret.
 */
export function getCurrentParagraphText(): SelectionInfo | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  let node: Node | null = sel.focusNode;
  while (node && !(node instanceof HTMLElement)) node = node.parentNode;
  while (node && node instanceof HTMLElement && !isBlock(node)) node = node.parentElement;
  if (!node || !(node instanceof HTMLElement)) return null;
  const { text, formulas } = containsFormula(node)
    ? extractBlockText(node)
    : { text: node.innerText.trim(), formulas: [] };
  if (!text) return null;
  return { text, formulas, rect: node.getBoundingClientRect() };
}

function isBlock(el: HTMLElement): boolean {
  const display = window.getComputedStyle(el).display;
  return ['block', 'flex', 'grid', 'list-item'].includes(display);
}
