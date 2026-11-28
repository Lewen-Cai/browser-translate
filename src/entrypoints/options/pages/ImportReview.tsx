import { PROVIDERS, type ProviderId } from '~/core/providers/registry';
import type { ProviderConfig } from '~/storage/schema';
import type { ImportedFile, MergeChoices, ProviderComparison } from '~/storage/transfer';
import { Button } from '~/ui/components/Button';
import { useLocale, useT } from '~/i18n';
import { cn } from '~/lib/cn';

interface Props {
  file: ImportedFile;
  comparisons: ProviderComparison[];
  choices: MergeChoices;
  onChoicesChange: (next: MergeChoices) => void;
  onMerge: () => void;
  onReplace: () => void;
  onCancel: () => void;
}

/**
 * What a settings file would bring in, before anything changes: which
 * providers are new, which are set up on both sides — those the reader
 * compares and picks — and whether the rest of the settings come along.
 * Replacing everything stays one press away, for restoring a backup.
 */
export function ImportReview({ file, comparisons, choices, onChoicesChange, onMerge, onReplace, onCancel }: Props) {
  const t = useT();
  const locale = useLocale();
  const date = file.exportedAt === null ? '—' : new Date(file.exportedAt).toLocaleDateString(locale);
  const origin = file.appVersion
    ? t('importFrom').replace('{version}', file.appVersion).replace('{date}', date)
    : t('importFromLegacy').replace('{date}', date);

  const choose = (id: ProviderId, choice: 'current' | 'file') =>
    onChoicesChange({ ...choices, providers: { ...choices.providers, [id]: choice } });

  /**
   * What a row amounts to, in one line: where it points, which model, whether
   * it has a key. Where two rows are compared, the key's last characters too —
   * two keys for one server would otherwise read as the same line twice.
   */
  const summary = (id: ProviderId, row: ProviderConfig, keyTail = false) => {
    const parts = [row.baseUrl, row.model].filter(Boolean);
    if (PROVIDERS[id].key !== 'none') {
      const tail = keyTail && row.apiKey.length > 8 ? ` ···${row.apiKey.slice(-4)}` : '';
      parts.push(row.apiKey ? `${t('importHasKey')}${tail}` : t('importNoKey'));
    }
    return parts.join(' · ');
  };

  return (
    <div class="mt-3 space-y-4 rounded-xl border border-ap-border bg-ap-surface p-4">
      <p class="text-xs text-ap-muted">{origin}</p>

      <div>
        <p class="mb-2 text-sm font-medium text-ap-fg">{t('importProviders')}</p>
        {comparisons.length === 0 && <p class="text-xs text-ap-muted">{t('importNoProviders')}</p>}
        <ul class="space-y-2">
          {comparisons.map((c) => (
            <li key={c.id} class="rounded-lg border border-ap-border px-3 py-2">
              {c.status === 'new' && (
                <label class="flex cursor-pointer items-center gap-2.5 text-sm text-ap-fg">
                  <input type="checkbox" class="accent-ap-brand" checked={choices.providers[c.id] === 'file'}
                    onChange={(e) => choose(c.id, (e.target as HTMLInputElement).checked ? 'file' : 'current')} />
                  <span class="font-medium">{PROVIDERS[c.id].label}</span>
                  <span class="rounded-full bg-ap-brand/10 px-1.5 text-2xs text-ap-brand">{t('importNew')}</span>
                  <span class="min-w-0 truncate text-xs text-ap-muted">{summary(c.id, c.incoming)}</span>
                </label>
              )}
              {c.status === 'same' && (
                <div class="flex items-center gap-2.5 text-sm">
                  <span class="font-medium text-ap-fg">{PROVIDERS[c.id].label}</span>
                  <span class="text-xs text-ap-muted">{t('importSame')}</span>
                </div>
              )}
              {c.status === 'conflict' && (
                <fieldset>
                  <legend class="flex items-center gap-2.5 text-sm">
                    <span class="font-medium text-ap-fg">{PROVIDERS[c.id].label}</span>
                    <span class="text-xs text-ap-muted">{t('importConflict')}</span>
                  </legend>
                  {(['current', 'file'] as const).map((side) => (
                    <label key={side} class={cn(
                      'mt-1.5 flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-xs',
                      choices.providers[c.id] === side ? 'bg-ap-brand/[0.06] text-ap-fg' : 'text-ap-muted',
                    )}>
                      <input type="radio" class="accent-ap-brand" name={`import-${c.id}`}
                        checked={choices.providers[c.id] === side} onChange={() => choose(c.id, side)} />
                      <span class="w-16 shrink-0 font-medium">{t(side === 'current' ? 'importCurrent' : 'importFromFile')}</span>
                      <span class="min-w-0 truncate">{summary(c.id, side === 'current' ? c.current : c.incoming, true)}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </li>
          ))}
        </ul>
      </div>

      <label class="flex cursor-pointer items-start gap-2.5">
        <input type="checkbox" class="mt-0.5 accent-ap-brand" checked={choices.settings}
          onChange={(e) => onChoicesChange({ ...choices, settings: (e.target as HTMLInputElement).checked })} />
        <span>
          <span class="block text-sm text-ap-fg">{t('importOtherSettings')}</span>
          <span class="block text-2xs leading-relaxed text-ap-muted">{t('importOtherSettingsHint')}</span>
        </span>
      </label>

      <div class="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={onMerge}>{t('importMerge')}</Button>
        <Button type="button" variant="secondary" onClick={onReplace}>{t('importReplaceAll')}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{t('promptCancel')}</Button>
      </div>
      <p class="text-2xs leading-relaxed text-ap-muted">{t('importReplaceHint')}</p>
    </div>
  );
}
