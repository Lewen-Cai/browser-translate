import { useLayoutEffect, useRef } from 'preact/hooks';
import { renderFormulaText, type Formula } from './formulas';

interface Props {
  text: string;
  formulas: readonly Formula[];
  /** More text is still arriving, so a token cut off at the end is held back. */
  streaming?: boolean;
}

/**
 * Text with its formula tokens shown as the formulas. Without formulas it is
 * the bare string, rendered exactly as before. With them the DOM is built by
 * hand: MathML copies are not something Preact needs to diff.
 */
export function FormulaText({ text, formulas, streaming = false }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (ref.current && formulas.length > 0) renderFormulaText(ref.current, text, formulas, streaming);
  }, [text, formulas, streaming]);
  if (formulas.length === 0) return <>{text}</>;
  return <span ref={ref} />;
}
