import { useT } from '~/i18n';
import { parseCustomFields } from '~/core/providers/thinking';
import { cn } from '~/lib/cn';

interface Props {
  value: string;
  onChange: (text: string) => void;
}

/**
 * The request fields a custom endpoint is sent, for a vendor the picker does
 * not list. Stored as typed, so a half-written object survives; only a JSON
 * object is ever sent, and anything else says so here rather than failing at
 * translation time.
 */
export function CustomThinkingFields({ value, onChange }: Props) {
  const t = useT();
  const invalid = value.trim() !== '' && parseCustomFields(value) === null;
  return (
    <label class="mt-4 block">
      <span class="mb-1.5 block text-xs font-medium text-ap-muted">{t('thinkingCustomFieldsLabel')}</span>
      <textarea
        value={value}
        rows={3}
        spellcheck={false}
        placeholder='{"enable_thinking": false}'
        onInput={(e) => onChange((e.target as HTMLTextAreaElement).value)}
        class={cn(
          'w-full rounded-md border bg-ap-surface px-2.5 py-2 font-mono text-xs text-ap-fg',
          'placeholder:text-ap-subtle focus:border-ap-brand focus:outline-none transition-colors',
          invalid ? 'border-ap-danger' : 'border-ap-border',
        )}
      />
      <span class={cn('mt-1 block text-2xs', invalid ? 'text-ap-danger' : 'text-ap-muted')}>
        {invalid ? t('thinkingCustomFieldsInvalid') : t('thinkingCustomFieldsHint')}
      </span>
    </label>
  );
}
