const BLOCK_TAGS = new Set([
  'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'TD', 'TH', 'BLOCKQUOTE', 'FIGCAPTION', 'DD', 'DT', 'CAPTION', 'SUMMARY',
]);
export const BLOCK_SELECTOR = Array.from(BLOCK_TAGS).join(',');

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'SVG', 'CANVAS',
  'TEXTAREA', 'INPUT', 'SELECT', 'BUTTON',
]);

const MIN_TEXT_LEN = 3;

export function isSkippable(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest('[contenteditable="true"]')) return true;
  if (el.closest('code, pre, script, style, textarea')) return true;
  if (el.closest('.bt-bilingual')) return true;
  if (el.closest('nav, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"]')) return true;
  // A header at the top of the page is chrome; one inside an article holds its title.
  const header = el.closest('header');
  return header !== null && !header.parentElement?.closest('article, main, section');
}

/** True if the element has text of its own, outside the blocks nested in it. */
function hasOwnText(el: Element): boolean {
  let len = 0;
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) len += (node as Text).data.trim().length;
    else if (node.nodeType === Node.ELEMENT_NODE && !(node as Element).matches(BLOCK_SELECTOR)) {
      node.childNodes.forEach(visit);
    }
  };
  el.childNodes.forEach(visit);
  return len >= MIN_TEXT_LEN;
}

/**
 * Walk `root` and return block-level elements worth translating. Skips
 * code/editable/non-content nodes, already-injected bilingual nodes,
 * and whitespace-only/too-short text. Language never suppresses a request.
 *
 * Nesting: a block with no text outside its nested blocks (a <blockquote>
 * wrapping a <p>) is skipped. One that has text of its own (an <li> with lead-in
 * text before a nested list) is collected along with the nested blocks, and
 * `readUnits` reads only its own part, if there is anything in it to translate.
 */
export function collectBlocks(root: ParentNode): HTMLElement[] {
  // Prefer the main-content landmark so page chrome is excluded wholesale; fall
  // back to the given root (chrome is still filtered per-element in isSkippable).
  const scope: ParentNode = root.querySelector('main, [role="main"]') ?? root;
  const candidates: HTMLElement[] = [];
  const all = scope.querySelectorAll<HTMLElement>(BLOCK_SELECTOR);
  all.forEach((el) => {
    if (isSkippable(el)) return;
    if (!hasOwnText(el)) return;
    candidates.push(el);
  });
  return candidates;
}
