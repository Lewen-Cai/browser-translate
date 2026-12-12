import { LOCALES, MESSAGES, type Locale, type StringKey } from './strings';

// Each injected script and the worker are bundled separately. Keep the locale
// files as the single source of truth, but give each bundle only its own keys.
// WXT evaluates this module at build time; dev and tests run it directly.
function pick<K extends StringKey>(...keys: K[]): Record<Locale, Record<K, string>> {
  return Object.fromEntries(LOCALES.map((locale) => [
    locale,
    Object.fromEntries(keys.map((key) => [key, MESSAGES[locale][key]])),
  ])) as Record<Locale, Record<K, string>>;
}

export const pageErrors = pick('cardRefreshNeeded', 'errorTimeout', 'translateFailed');

export const cardMessages = pick(
  'loading', 'notConfigured', 'searchProviders', 'noMatches', 'retry',
  'engineGroupServices', 'engineGroupModel', 'invalidModelOutput', 'sourceMixed',
  'cardExample', 'cardPin', 'cardUnpin', 'cardDrag', 'cardRetranslate',
  'cardCopy', 'cardCopied', 'cardTargetLanguage', 'cardProvider', 'cardSearchLanguages',
);

export const subtitleMessages = pick(
  'ytSubsButtonTitle', 'ytSubsButtonTitleOn', 'ytSubsNoCaptions', 'ytSubsLive', 'ytSubsFailed',
  'ytSubsLoading', 'ytSubsTimeout', 'ytSubsTranslateError', 'ytSubsTranslating', 'ytSubsDragHint',
  'ytSubsToggleLabel', 'subtitleSource', 'subtitleSourceOriginal', 'subtitleStyle', 'subtitleGeneral',
  'subtitleDisplayMode', 'subtitleDisplayBilingual', 'subtitleDisplayOriginalOnly',
  'subtitleDisplayTranslationOnly', 'subtitleTranslationPosition', 'subtitlePositionAbove',
  'subtitlePositionBelow', 'subtitleBackgroundOpacity', 'subtitleMainLine', 'subtitleTranslationLine',
  'subtitleFontScale', 'subtitleColor', 'subtitleFontFamily', 'subtitleFontDefault',
  'subtitleFontWeight', 'subtitleReset', 'subtitleResetAll', 'back',
);

export const backgroundMessages = pick(
  'noProfileError', 'invalidModelOutput', 'errorNoEngine', 'errorProviderOff', 'errorModelMissing',
  'errorNoBaseUrl', 'errorNoKey', 'errorEmptyResponse', 'errorNetwork', 'errorTimeout',
  'errorRateLimit', 'errorServer', 'errorRefused', 'errorAuth', 'errorBadResponse',
  'errorModelGone', 'errorNotFound', 'errorUnknown',
);
