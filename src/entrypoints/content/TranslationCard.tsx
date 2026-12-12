import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import {
  X, AlertCircle, Loader2, Pin, ChevronDown, Copy, Check, RefreshCw, Languages,
} from '~/ui/icons';
import { streamTranslate, abortTranslate } from '~/messaging/client';
import { clampCardPosition, computeCardBasePosition } from './cardLayout';
import type { ResultFormat } from '~/core/selection/response';
import { advanceReveal } from './reveal';
import { parseDictionaryEntry } from '~/core/dictionary/parse';
import { DictionaryView } from './DictionaryView';
import { CardMenu, type CardMenuItem, type MenuAnchor } from './CardMenu';
import { writeClipboard } from './clipboard';
import { FormulaText } from './math/FormulaText';
import { formulaTextAsPlain, type Formula } from './math/formulas';
import { ProviderIcon } from '~/ui/ProviderIcon';
import { routeOptions } from '~/ui/engineOptions';
import { effectiveRouteKey, parseRouteKey, routeConfig, routeProblem } from '~/core/engines/routing';
import { translationAttribution } from '~/ui/attribution';
import { languageEndonym } from '~/core/language/targets';
import { languageChoices } from '~/core/language/search';
import { identifyLanguage, sourceLanguageEndonym } from '~/core/language/identify';
import { PROVIDERS } from '~/core/providers/registry';
import { cardT as t } from '~/i18n/runtime';
import { pageErrors } from '~/i18n/catalogs';
import type { EngineRoute, ProvidersConfig } from '~/storage/schema';
import type { CardSize } from '~/core/card/size';
import type { Locale } from '~/i18n/strings';

interface Props {
  text: string;
  /** Formulas the text's tokens stand for; empty for most selections. */
  formulas?: Formula[];
  rect: DOMRect;
  locale: Locale;
  onClose: () => void;
  /** Every provider row, so the card can offer the ones switched on. */
  providers: ProvidersConfig;
  /** Who routing picked for the selection surface — the card's starting point;
   *  `null` when the user has not chosen one. */
  defaultRoute: EngineRoute | null;
  /** The configured target language — likewise a starting point, not a rule. */
  defaultTargetLang: string;
  /** How big the card is, from settings. */
  size: CardSize;
  /** Pinning is enforced outside the card — the content script owns the
   *  outside-click and new-selection handling that pinning suppresses. */
  onPinChange?: (pinned: boolean) => void;
}

let requestSeq = 0;

function friendlyError(raw: string, locale: Locale): string {
  if (/context invalidated|extension context/i.test(raw)) {
    return pageErrors[locale].cardRefreshNeeded;
  }
  return raw;
}

const NO_FORMULAS: Formula[] = [];

export function TranslationCard({
  text, formulas = NO_FORMULAS, rect, locale, onClose,
  providers, defaultRoute, defaultTargetLang, size, onPinChange,
}: Props) {
  const [pinned, setPinned] = useState(false);
  /**
   * Both overrides live and die with this card. A reader trying another
   * provider on one paragraph, or reading one line in a third language, is
   * answering a question about that paragraph — not changing their mind about
   * how the extension should work — so neither is written back to settings.
   */
  const [routeOverride, setRouteOverride] = useState<EngineRoute | null>(null);
  const [langOverride, setLangOverride] = useState<string | null>(null);
  const [menu, setMenu] = useState<'provider' | 'lang' | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const refreshNext = useRef(false);
  // Viewport-space position frozen at the moment of pinning; non-null means the
  // card is positioned against the screen rather than the document.
  const [pin, setPin] = useState<{ left: number; top: number } | null>(null);
  const [received, setReceived] = useState('');   // full text received so far
  const [displayed, setDisplayed] = useState(''); // progressively revealed slice
  const [streaming, setStreaming] = useState(true);
  const [format, setFormat] = useState<ResultFormat>('text');
  // The formulas the answer on screen refers to. A pinned card gets the next
  // selection's formulas at once, but its old answer until the new run clears
  // it, and the two must not be mixed for even one frame.
  const [answerFormulas, setAnswerFormulas] = useState(formulas);
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);   // drives open animation
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number; baseX: number; baseY: number } | null>(null);
  const currentReqId = useRef<string>('');
  /**
   * Which run owns the card. A number rather than a cancelled flag: a flag is
   * shared between runs, so the run that supersedes another would clear the very
   * mark that tells the old one to stop, and its remaining chunks would land on
   * top of the new answer. Switching provider or language makes that easy to do
   * on purpose — press twice quickly and both are in flight.
   */
  const runToken = useRef(0);
  const receivedRef = useRef('');
  const displayedLenRef = useRef(0);
  const doneRef = useRef(false);

  // Fixed for as long as the card is showing this selection. See
  // computeCardBasePosition: it reads the scroll position, so recomputing it per
  // render would slide the card whenever a chunk arrived mid-scroll.
  const base = useMemo(() => computeCardBasePosition(rect, size), [rect, size]);

  // Detected from the selection alone, so it is on the card the moment it
  // opens rather than one round trip later.
  const sourceLang = useMemo(() => identifyLanguage(text), [text]);
  const route = routeOverride ?? defaultRoute;
  // Keyed as a string so the effect below re-runs on a change of model as well
  // as of provider, without re-running for a fresh but equal route object.
  const routeId = route ? effectiveRouteKey(route) : '';
  const targetLang = langOverride ?? defaultTargetLang;
  // A route that is not configured is credited to nobody: the background
  // refuses it, and naming its provider would suggest otherwise.
  const attribution = route && !routeProblem(route, providers)
    ? translationAttribution(route.provider, routeConfig(route, providers))
    : null;

  useEffect(() => {
    const animId = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(animId);
  }, []);

  // Keyed on the selection: a pinned card stays mounted while the reader picks
  // new text, and must translate that text rather than keep showing the old
  // result. Position, pin state and the reveal machinery survive the change.
  useEffect(() => {
    const token = ++runToken.current;

    // Typewriter reveal loop: advance `displayed` toward `received` each frame,
    // decoupled from how fast chunks arrive. Reveals all content uniformly; the
    // dictionary branch ignores `displayed` (it renders the parsed view), so this
    // only visibly affects translations.
    let raf = 0;
    const tick = () => {
      const target = receivedRef.current.length;
      if (displayedLenRef.current < target) {
        displayedLenRef.current = advanceReveal(displayedLenRef.current, target);
        setDisplayed(receivedRef.current.slice(0, displayedLenRef.current));
      }
      const caughtUp = displayedLenRef.current >= receivedRef.current.length;
      if (runToken.current === token && !(doneRef.current && caughtUp)) {
        raf = window.requestAnimationFrame(tick);
      }
    };
    raf = window.requestAnimationFrame(tick);
    void run(token);

    return () => {
      // Retiring the token here as well as on the way in covers unmount, where
      // no next run arrives to retire it.
      runToken.current++;
      window.cancelAnimationFrame(raf);
      if (currentReqId.current) abortTranslate(currentReqId.current);
    };
  }, [text, routeId, targetLang, attempt]);

  function resetAnswer() {
    setReceived('');
    setDisplayed('');
    setError(null);
    setStreaming(true);
    receivedRef.current = '';
    displayedLenRef.current = 0;
    doneRef.current = false;
    setFormat('text');
  }

  async function run(token: number) {
    resetAnswer();
    setAnswerFormulas(formulas);
    const reqId = `req-${Date.now()}-${++requestSeq}`;
    currentReqId.current = reqId;
    // Consumed here rather than held in state: it belongs to this one attempt,
    // and a later change of language must not inherit it.
    const refresh = refreshNext.current;
    refreshNext.current = false;
    try {
      let full = '';
      for await (const msg of streamTranslate({
        type: 'translate',
        requestId: reqId,
        text,
        ...(route && { provider: route.provider }),
        ...(route?.model && { model: route.model }),
        targetLang,
        ...(refresh && { refresh: true }),
      })) {
        if (runToken.current !== token) return;
        if (msg.type === 'translate:chunk') {
          full += msg.delta;
          receivedRef.current = full;
          setReceived(full);
        } else if (msg.type === 'translate:reset') {
          full = '';
          resetAnswer();
        } else if (msg.type === 'translate:error') {
          setError(friendlyError(msg.message, locale));
          setStreaming(false);
          doneRef.current = true;
          return;
        } else {
          if ((msg.format !== 'text' && msg.format !== 'dictionary') || typeof msg.full !== 'string') {
            setError(t('invalidModelOutput', locale));
            setStreaming(false);
            doneRef.current = true;
            return;
          }
          full = msg.full;
          receivedRef.current = full;
          // The authoritative final result can be shorter or normalized. Never
          // leave a longer pre-retry/typewriter string on screen.
          displayedLenRef.current = Math.min(displayedLenRef.current, full.length);
          setDisplayed(full.slice(0, displayedLenRef.current));
          setFormat(msg.format);
          setReceived(full);
          setStreaming(false);
          doneRef.current = true;
        }
      }
    } catch (e) {
      if (runToken.current !== token) return;
      setError(friendlyError((e as Error).message, locale));
      setStreaming(false);
      doneRef.current = true;
    }
  }

  /**
   * Pinning holds the card to the screen, not to the page. The shadow host is
   * anchored to the document so the card scrolls away with the text it came
   * from — which is right until the reader pins it precisely so they can go
   * looking somewhere else. Switching to fixed positioning at the scroll offset
   * it was pinned at leaves the card exactly where it already was and keeps it
   * there; unpinning re-anchors it to the document at the spot it now occupies,
   * so it doesn't jump either way.
   */
  function togglePin(): void {
    const next = !pinned;
    if (next) {
      // Freeze where it already is, in screen coordinates. Drag offsets then
      // count from there, so the switch of positioning scheme is invisible.
      setPin({ left: left - window.scrollX, top: top - window.scrollY });
      setOffset({ x: 0, y: 0 });
    } else if (pin) {
      // Re-anchor to the document at the spot it currently occupies.
      setOffset({
        x: pin.left + offset.x + window.scrollX - base.left,
        y: pin.top + offset.y + window.scrollY - base.top,
      });
      setPin(null);
    }
    setPinned(next);
    onPinChange?.(next);
  }

  function onGripPointerDown(e: PointerEvent): void {
    dragStart.current = { x: e.clientX, y: e.clientY, baseX: offset.x, baseY: offset.y };
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function onGripPointerMove(e: PointerEvent): void {
    const start = dragStart.current;
    if (!start) return;
    setOffset({
      x: start.baseX + (e.clientX - start.x),
      y: start.baseY + (e.clientY - start.y),
    });
  }

  function endDrag(e: PointerEvent): void {
    if (!dragStart.current) return;
    dragStart.current = null;
    setDragging(false);
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  }

  /**
   * Menus hang off a measured rect rather than off the DOM, because the card
   * clips its own overflow — see CardMenu. The measurement is taken here, at the
   * press, so it is the position the reader is actually looking at.
   */
  function toggleMenu(kind: 'provider' | 'lang', e: MouseEvent): void {
    if (menu === kind) { setMenu(null); return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setAnchor({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    setMenu(kind);
  }

  function retranslate(): void {
    refreshNext.current = true;
    setAttempt((n) => n + 1);
  }

  async function copyResult(): Promise<void> {
    if (!copyText) return;
    if (await writeClipboard(copyText)) setCopied(true);
  }

  // A tick that stayed would stop being feedback and start being a label.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);

  // The card is placed relative to the selection, which is often not where the
  // reader wants it — it can land on the very text being translated. Dragging
  // the grip nudges it, clamped so it can't be thrown off screen.
  const held = pinned && pin !== null;
  const { left, top } = held
    ? clampCardPosition(pin.left + offset.x, pin.top + offset.y, size.width, { x: 0, y: 0 })
    : clampCardPosition(base.left + offset.x, base.top + offset.y, size.width);

  // The background validates and names the result. Braces in ordinary source
  // content are not a rendering protocol. Never fall back to raw dictionary JSON.
  const isDict = format === 'dictionary';
  const dictEntry = useMemo(() => isDict && !streaming && !error
    ? parseDictionaryEntry(received) : null, [isDict, streaming, error, received]);
  const displayError = error ?? (isDict && !streaming && !dictEntry ? t('invalidModelOutput', locale) : null);

  /**
   * Nothing has come back yet.
   *
   * The one state that does not get the frame at all — not the original either.
   * A fixed size is worth having because the answer arriving must not move
   * anything, but there is no answer here to protect, and a card held open
   * around a spinner is a promise about how much is coming that we have no way
   * to keep. The original is not shown either: it is there to be read against
   * the translation, and on its own it is just the text already on the page
   * behind the card. So this state is the card saying one thing, at the size of
   * saying it, and the frame arrives with the first words.
   */
  const awaitingAnswer = !displayError && streaming && !displayed;

  // What the copy button puts on the clipboard: the answer, not the card. A
  // dictionary entry's answer is its formal translation, falling back to the
  // senses — copying the raw JSON would be copying our own plumbing.
  const copyText = useMemo(() => {
    if (displayError) return '';
    if (dictEntry) return dictEntry.translation || dictEntry.senses.join('; ');
    return isDict ? '' : formulaTextAsPlain(received, answerFormulas);
  }, [displayError, dictEntry, isDict, received, answerFormulas]);

  // One row per model the user keeps, so trying another OpenRouter model on
  // this paragraph is a pick. The model is what distinguishes two rows of the
  // same vendor, and it is what the credit line will show once chosen.
  // Don't build either menu on the typewriter's animation frames.
  const providerItems = useMemo<CardMenuItem[]>(() => menu !== 'provider' ? [] : routeOptions(
    providers,
    { services: t('engineGroupServices', locale), models: t('engineGroupModel', locale) },
  ).map((o) => ({
    value: o.value,
    label: o.label,
    iconId: o.iconId,
    group: o.group,
    hint: o.detail,
    hintIcon: o.detailIcon,
  })), [menu, providers, locale]);

  const langItems = useMemo<CardMenuItem[]>(() => menu !== 'lang' ? [] : languageChoices(locale).map((l) => ({
    value: l.code,
    label: l.endonym,
    hint: l.localized !== l.endonym ? l.localized : l.endonym !== l.english ? l.english : undefined,
    searchText: l.searchText,
  })), [menu, locale]);

  return (
    <>
    <div
      class="bt-card"
      style={{
        position: held ? 'fixed' : 'absolute',
        top: `${top}px`,
        left: `${left}px`,
        width: `${size.width}px`,
        // Sized to its content while waiting, and never past the frame it is
        // about to become.
        ...(awaitingAnswer
          ? { maxHeight: `${base.height}px` }
          : { height: `${base.height}px` }),
        transformOrigin: 'top right',
        transform: visible ? 'scale(1)' : 'scale(0.88)',
        opacity: visible ? 1 : 0,
        // The open animation must not apply to dragging, or the card trails the
        // pointer instead of following it.
        transition: dragging
          ? 'none'
          : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1), opacity 140ms ease-out',
        willChange: 'transform, opacity',
      }}
    >
      <div
        class="bt-card-grip"
        data-dragging={dragging ? 'true' : 'false'}
        title={t('cardDrag', locale)}
        onPointerDown={onGripPointerDown}
        onPointerMove={onGripPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span class="bt-card-grip-bar" />
      </div>
      <div class="bt-card-header">
        <div class="bt-card-header-content">
          {/* What is being translated into what. The source is detected here
              rather than reported by the provider: it has to be on the card
              before the answer comes back, and a model never reports one at
              all. Where there is nothing to read — a number, an emoji — the
              card says its own name instead of guessing out loud. */}
          <div class="bt-card-title-row">
            {sourceLang ? (
              <span class="bt-card-pair">
                <span class="bt-card-pair-lang">{sourceLang === 'mixed' ? t('sourceMixed', locale) : sourceLanguageEndonym(sourceLang)}</span>
                <span class="bt-card-pair-arrow" aria-hidden="true">→</span>
                <span class="bt-card-pair-lang">{languageEndonym(targetLang)}</span>
              </span>
            ) : (
              <span class="bt-card-brand-mark">BrowserTranslate</span>
            )}
          </div>
          <div class="bt-card-actions">
            {/* Beside retranslate rather than down beside the translation: both
                act on the answer, and taking it out of the body leaves the two
                panes the same width — their scrollbars line up instead of one
                being pushed in by a button. */}
            <button
              onClick={() => void copyResult()}
              class="bt-card-close"
              disabled={!copyText}
              title={t(copied ? 'cardCopied' : 'cardCopy', locale)}
              aria-label={t(copied ? 'cardCopied' : 'cardCopy', locale)}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </button>
            <button
              onClick={retranslate}
              class="bt-card-close"
              title={t('cardRetranslate', locale)}
              aria-label={t('cardRetranslate', locale)}
            >
              <RefreshCw size={16} class={streaming ? 'animate-spin' : undefined} />
            </button>
            <button
              onClick={togglePin}
              class="bt-card-close"
              aria-pressed={pinned}
              title={t(pinned ? 'cardUnpin' : 'cardPin', locale)}
              aria-label={t(pinned ? 'cardUnpin' : 'cardPin', locale)}
            >
              <Pin size={16} />
            </button>
            <button onClick={onClose} class="bt-card-close" aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>
      </div>
      <div class="bt-card-body" data-waiting={awaitingAnswer ? 'true' : 'false'}>
        {awaitingAnswer ? (
          <div class="bt-card-waiting">
            <span class="bt-card-loading">
              <Loader2 size={13} class="animate-spin" /> {t('loading', locale)}
            </span>
          </div>
        ) : (
          <>
            {/* The source sits above the translation so the two can be read
                against each other. A dictionary entry already leads with the
                headword, so repeating it there would be noise. */}
            {!displayError && !dictEntry && (
              <div class="bt-card-source-row">
                <div class="bt-card-source"><FormulaText text={text} formulas={formulas} /></div>
              </div>
            )}
            <div class="bt-card-result-row">
              <div class="bt-card-result">
                {displayError ? (
                  <div class="bt-card-error">
                    <AlertCircle size={15} class="bt-card-error-icon" />
                    <span>{displayError}</span>
                  </div>
                ) : dictEntry ? (
                  <DictionaryView entry={dictEntry} locale={locale} />
                ) : (
                  <div class="bt-card-text">
                    <FormulaText text={displayed} formulas={answerFormulas}
                      streaming={streaming || displayed.length < received.length} />
                    {/* A caret while more is still arriving, so a pause in the
                        stream doesn't read as a finished translation. */}
                    {displayed && streaming && <span class="bt-card-caret" aria-hidden="true" />}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      <div class="bt-card-footer">
        {/* The credit line is also the switch. Who answered and who could
            answer instead are the same question, so they are one control
            rather than a label with a second control beside it. */}
          <button
            class="bt-card-foot-btn"
            onClick={(e) => toggleMenu('provider', e)}
            aria-expanded={menu === 'provider'}
            title={t('cardProvider', locale)}
          >
            {attribution && <ProviderIcon id={attribution.iconId} size={16} />}
            <span class="bt-card-footer-label">
              {attribution ? attribution.label || PROVIDERS[attribution.iconId].label : t('notConfigured', locale)}
            </span>
            <ChevronDown size={12} />
          </button>
        <button
          class="bt-card-foot-btn bt-card-foot-lang"
          onClick={(e) => toggleMenu('lang', e)}
          aria-expanded={menu === 'lang'}
          title={t('cardTargetLanguage', locale)}
        >
          <Languages size={16} />
          <span class="bt-card-footer-label">{languageEndonym(targetLang)}</span>
          <ChevronDown size={12} />
        </button>
      </div>
    </div>

    {menu && anchor && (
      <CardMenu
        anchor={anchor}
        fixed={held}
        items={menu === 'lang' ? langItems : providerItems}
        value={menu === 'lang' ? targetLang : routeId}
        align={menu === 'lang' ? 'right' : 'left'}
        // Downward, out past the foot of the card: opening upward would lay the
        // list over the translation the reader is choosing a provider for. It
        // flips only where there is genuinely no room below.
        placement="below"
        // One width for both. They open from the same row, a few pixels
        // apart, and two menus that are nearly the same size read as a mistake
        // rather than as a fit to their contents.
        width={232}
        searchPlaceholder={t(menu === 'lang' ? 'cardSearchLanguages' : 'searchProviders', locale)}
        emptyLabel={t('noMatches', locale)}
        onSelect={(v) => {
          setMenu(null);
          if (menu === 'lang') setLangOverride(v);
          else {
            const next = parseRouteKey(v);
            if (next) setRouteOverride(next);
          }
        }}
        onClose={() => setMenu(null)}
      />
    )}
    </>
  );
}
