import { ArrowUpRight, Info } from '~/ui/icons';
import { useLocale, useT } from '~/i18n';
import { asideBrackets } from '~/i18n/errors';
import { SELF_HOSTING_GUIDE } from '~/core/update/github';

/**
 * One line under the local-model connection fields, pointing at the guide.
 * Everything about setting a server up lives there: the settings page is for
 * filling in an address, not for reading about one.
 */
export function SelfHostingHint() {
  const t = useT();
  const [open, close] = asideBrackets(useLocale());
  return (
    <p class="flex items-center gap-1.5 text-xs text-ap-muted">
      <Info size={13} class="shrink-0" />
      <span>
        {t('selfHostHint')}
        {open}
        <a
          href={SELF_HOSTING_GUIDE}
          target="_blank"
          rel="noreferrer"
          class="inline-flex items-center gap-0.5 font-medium text-ap-brand hover:underline"
        >
          {t('selfHostGuide')}
          <ArrowUpRight size={12} />
        </a>
        {close}
      </span>
    </p>
  );
}
