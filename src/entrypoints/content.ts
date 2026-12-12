import { h, Fragment, type ComponentChild } from 'preact';
import { createShadowMount, type MountedShadow } from './content/mount';
import { onlySubtitleAppearanceChanged } from './content/settingsChange';
import { createSelectionWatcher, getCurrentParagraphText, readSelection, type SelectionInfo } from './content/selectionWatcher';
import { createHotkeyWatcher, type HotkeyWatcher } from './content/hotkeyWatcher';
import { TriggerIcon } from './content/TriggerIcon';
import { TranslationCard } from './content/TranslationCard';
import { createPageTranslator, type PageTranslator } from './content/pageTranslate';
import { StorageClient } from '~/storage/client';
import { resolveEffectiveTheme } from '~/ui/themeResolver';
import { cardMessages, pageErrors } from '~/i18n/catalogs';
import { resolveLocale } from '~/i18n/resolveLocale';
import type { Locale } from '~/i18n/strings';
import type { AppData, EngineRoute, GlobalSettings, ProvidersConfig } from '~/storage/schema';
import type { PageControlRequest, PageStateResponse } from '~/messaging/types';
import { DEFAULT_CARD_SIZE, type CardSize } from '~/core/card/size';
import { detached, extensionAlive } from './content/extensionContext';
import { errorText } from './content/errorText';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  async main() {
    let mount: MountedShadow | undefined;
    const client = new StorageClient();
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    let themeSetting: GlobalSettings['theme'] = 'auto';
    let locale: Locale = 'en';

    const applyTheme = () => {
      mount?.setDark(resolveEffectiveTheme(themeSetting, mql.matches));
    };

    mql.addEventListener('change', applyTheme);

    // The icon and the card are painted together rather than one replacing the
    // other: a pinned card stays put while the reader selects something else,
    // and the icon has to appear beside it to act on that new selection.
    let iconNode: ComponentChild = null;
    let cardNode: ComponentChild = null;
    let selectionWatcher: { stop: () => void } | null = null;
    let hotkey: HotkeyWatcher | null = null;
    let pageTranslator: PageTranslator | null = null;
    let targetLanguage = 'zh-CN';
    let fullPageHotkey: HotkeyWatcher | null = null;
    // The card offers a reader every provider that is switched on, so it needs
    // the rows rather than a finished credit line.
    let providersConfig: ProvidersConfig;
    let selectionRoute: EngineRoute | null = null;
    let cardSize: CardSize = DEFAULT_CARD_SIZE;
    // A pinned card survives clicks elsewhere on the page, and keeps the spot
    // the reader dragged it to when they translate something else.
    let cardPinned = false;
    let pinnedRect: DOMRect | null = null;
    let attachRun = 0;

    const paint = () => {
      if (!iconNode && !cardNode) {
        mount?.unmount();
        return;
      }
      // Most pages never show either control. Don't create a host or parse
      // the shadow stylesheet until the first selection actually needs it.
      if (!mount) {
        mount = createShadowMount();
        mount.setLang(locale);
        applyTheme();
      }
      mount.render(h(Fragment, null, iconNode, cardNode));
    };

    const showIcon = (info: SelectionInfo) => {
      iconNode = h(TriggerIcon, {
        rect: info.rect,
        onClick: () => showCard(info),
      });
      paint();
    };

    const clearIcon = () => {
      if (!iconNode) return;
      iconNode = null;
      paint();
    };

    const showCard = (info: SelectionInfo) => {
      // The icon has done its job the moment the card opens.
      iconNode = null;
      // While pinned the card must not jump back to the new selection.
      const rect = cardPinned && pinnedRect ? pinnedRect : info.rect;
      if (!cardPinned) pinnedRect = info.rect;
      // Same component in the same slot, so a pinned card keeps its pin state and
      // the spot it was dragged to while it translates the new text.
      cardNode = h(TranslationCard, {
        text: info.text,
        formulas: info.formulas,
        rect,
        locale,
        providers: providersConfig,
        defaultRoute: selectionRoute,
        defaultTargetLang: targetLanguage,
        size: cardSize,
        onPinChange: (next: boolean) => {
          cardPinned = next;
          if (next) pinnedRect = rect;
        },
        onClose: hide,
      });
      paint();
    };

    const hide = () => {
      iconNode = null;
      cardNode = null;
      cardPinned = false;
      pinnedRect = null;
      paint();
    };

    /** Tear down then re-create watchers based on the current settings. */
    async function reattach() {
      const mine = ++attachRun;
      selectionWatcher?.stop();
      hotkey?.stop();
      fullPageHotkey?.stop();
      selectionWatcher = null;
      hotkey = null;
      fullPageHotkey = null;
      hide();

      const data = await client.loadAppData();
      if (mine !== attachRun) return; // a newer settings read owns the watchers
      themeSetting = data.settings.theme;
      locale = resolveLocale(data.settings.uiLanguage, navigator.language);
      mount?.setLang(locale);
      targetLanguage = data.settings.targetLanguage;
      providersConfig = data.providers;
      selectionRoute = data.settings.engines.selection;
      cardSize = data.settings.cardSize;
      applyTheme();

      if (data.settings.triggerMode === 'icon') {
        const w = createSelectionWatcher((info) => {
          if (info) {
            // A pinned card is meant to stay while the reader works, so the icon
            // still offers to translate whatever they pick next.
            if (!cardNode || cardPinned) showIcon(info);
          } else {
            clearIcon();
          }
        });
        w.start();
        selectionWatcher = w;
      }

      if (data.settings.triggerMode === 'hotkey') {
        const hk = createHotkeyWatcher(data.settings.hotkey, () => {
          const info = readSelection() ?? getCurrentParagraphText();
          if (info) showCard(info);
        });
        hk.start();
        hotkey = hk;

        const fph = createHotkeyWatcher(data.settings.fullPageHotkey, () => {
          togglePageTranslation();
        });
        fph.start();
        fullPageHotkey = fph;
      }

      // Only rebuild an active translation. Most tabs never start one.
      const wasOn = pageTranslator?.isOn();
      pageTranslator?.disable();
      pageTranslator = null;
      if (wasOn) togglePageTranslation();
    }

    function togglePageTranslation() {
      pageTranslator ??= createPageTranslator({
        getTargetLang: () => targetLanguage,
        strings: { translateFailed: pageErrors[locale].translateFailed, retry: cardMessages[locale].retry },
        describeError: (error) => errorText(error, locale),
      });
      if (pageTranslator.isOn()) pageTranslator.disable();
      else pageTranslator.enable();
    }

    await reattach();

    const onNavigate = () => {
      if (!extensionAlive()) {
        window.removeEventListener('yt-navigate-finish', onNavigate);
        return;
      }
      detached(reattach());
    };
    window.addEventListener('yt-navigate-finish', onNavigate);

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const change = changes['app:data'];
      if (!change) return;
      const next = change.newValue as AppData | undefined;
      // Dragging or restyling the subtitles writes to storage from the subtitle
      // script, which may be in another frame. Nothing here reads those, and
      // rebuilding the watchers for them would close an open card for nothing.
      if (next && onlySubtitleAppearanceChanged(change.oldValue as AppData | undefined, next)) return;
      detached(reattach());
    });

    chrome.runtime.onMessage.addListener((msg: PageControlRequest, _sender, sendResponse) => {
      const reply = (state: PageStateResponse) => sendResponse(state);
      if (msg?.type === 'page:toggle') togglePageTranslation();
      else if (msg?.type !== 'page:query') return false;
      reply({ translated: pageTranslator?.isOn() ?? false });
      return false;
    });

    document.addEventListener('mousedown', (e) => {
      if (!cardNode) return; // an icon alone goes away with its selection
      // Our UI lives in a shadow root, so by the time the event reaches this
      // listener `e.target` has been retargeted to the host element — testing it
      // against the shadow root always says "outside", which closed the card on
      // every press of its own pin, grip and expand controls. The composed path
      // still carries the real chain, shadow tree included.
      if (mount && e.composedPath().includes(mount.root)) return;
      if (cardPinned) return; // pinning exists precisely to survive this
      hide();
    }, true);
  },
});

