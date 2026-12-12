import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '~/ui/components/Button';
import { Input } from '~/ui/components/Input';
import { Check, Copy } from '~/ui/icons';
import { useT } from '~/i18n';

/** The browser's own modal: it holds the focus, and Escape closes it. */
function Dialog({ title, text, onClose, children }: {
  title: string; text: string; onClose: () => void; children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby="password-dialog-title" onClose={onClose}
      class="w-[420px] max-w-[calc(100vw-32px)] rounded-xl border border-ap-border bg-ap-surface p-5 text-ap-fg shadow-xl backdrop:bg-black/40">
      <h2 id="password-dialog-title" class="text-sm font-semibold">{title}</h2>
      <p class="mt-1.5 text-xs leading-relaxed text-ap-muted">{text}</p>
      {children}
    </dialog>
  );
}

/**
 * Shows the password a file is about to be locked with, before the file is
 * written. It is made up for this one export, cannot be chosen, and is kept
 * nowhere: closing this is the last time it is seen.
 */
export function ExportPassword({ password, onExport, onCancel }: {
  password: string;
  onExport: () => Promise<void>;
  onCancel: () => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false); // the password is on screen and can be selected
    }
  }

  return (
    <Dialog title={t('exportPasswordTitle')} text={t('exportPasswordDesc')} onClose={onCancel}>
      <div class="mt-4 flex items-center gap-2">
        <code class="min-w-0 flex-1 select-all break-all rounded-md border border-ap-border bg-ap-bg px-3 py-2 font-mono text-sm">{password}</code>
        <Button type="button" variant="secondary" onClick={() => void copy()}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span aria-live="polite">{t(copied ? 'cardCopied' : 'copyPassword')}</span>
        </Button>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{t('promptCancel')}</Button>
        <Button type="button" disabled={busy} onClick={() => { setBusy(true); void onExport(); }}>{t('exportSettings')}</Button>
      </div>
    </Dialog>
  );
}

/** Asks for the password of an encrypted file before anything of it is shown. */
export function ImportPassword({ onUnlock, onCancel }: {
  /** False when the password does not open the file. */
  onUnlock: (password: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'wrong'>('idle');

  async function submit(e: Event) {
    e.preventDefault();
    setState('busy');
    if (!await onUnlock(password)) setState('wrong');
  }

  return (
    <Dialog title={t('importSettings')} text={t('importLocked')} onClose={onCancel}>
      <form onSubmit={submit} class="mt-4">
        <Input mono autofocus aria-label={t('filePassword')} autocomplete="off" spellcheck={false}
          value={password} error={state === 'wrong' ? t('importWrongPassword') : undefined}
          onInput={(e) => { setPassword(e.currentTarget.value); setState('idle'); }} />
        <div class="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>{t('promptCancel')}</Button>
          <Button type="submit" disabled={!password.trim() || state === 'busy'}>{t('importUnlock')}</Button>
        </div>
      </form>
    </Dialog>
  );
}
