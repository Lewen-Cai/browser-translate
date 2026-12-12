/**
 * Styles for the bilingual nodes injected into the PAGE's real DOM (not the
 * selection card's Shadow DOM). Namespaced under .bt-bilingual and defended
 * against page CSS with !important on the few critical properties. Injected once;
 * removed on teardown.
 *
 * A translation sits inside the element it translates and inherits its looks.
 * The small top margin keeps it close to its source; the space below is the
 * element's own.
 */
export const PAGE_TRANSLATE_STYLE_ID = 'bt-page-translate-style';

export const PAGE_TRANSLATE_CSS = `
.bt-bilingual {
  display: block !important;
  margin: 0.4em 0 0 !important;
  padding: 0 !important;
  color: inherit !important;
  font: inherit !important;
  letter-spacing: normal !important;
  overflow-wrap: anywhere;
  border: none !important;
  background: none !important;
}
.bt-bilingual-loading {
  display: inline-block !important;
  min-width: 64px;
  height: 0.7em;
  border-radius: 3px;
  background: linear-gradient(90deg, rgba(127,127,127,0.18) 25%, rgba(127,127,127,0.32) 37%, rgba(127,127,127,0.18) 63%);
  background-size: 400% 100%;
  animation: bt-shimmer 1.2s ease-in-out infinite;
}
@keyframes bt-shimmer { 0% { background-position: 100% 50%; } 100% { background-position: 0 50%; } }
.bt-bilingual-error {
  color: #dc2626 !important;
  font-size: 13px !important;
  font-weight: 400 !important;
  cursor: pointer;
}
.bt-bilingual-error:hover { text-decoration: underline; }
`;
