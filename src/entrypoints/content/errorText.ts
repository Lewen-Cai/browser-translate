import { TranslationRequestError } from '~/messaging/client';
import { describeFailure } from '~/i18n/errors';
import { t } from '~/i18n';
import type { Locale } from '~/i18n/strings';
import { extensionAlive } from './extensionContext';

/**
 * What to tell the reader about a failed translation, in their language.
 *
 * A failure the background reported arrives already worded (see
 * `describeFailure`). The rest happen here: the request timed out, or the
 * extension was reloaded under the page and this script can no longer reach it.
 */
export function errorText(error: unknown, locale: Locale): string {
  if (!extensionAlive() || /context invalidated/i.test(String((error as Error)?.message ?? error))) {
    return t('cardRefreshNeeded', locale);
  }
  if (error instanceof TranslationRequestError) {
    return error.kind === 'timeout' ? describeFailure({ kind: 'timeout' }, locale) : error.message;
  }
  return t('translateFailed', locale);
}
