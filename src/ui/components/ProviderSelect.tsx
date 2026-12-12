import { Fragment } from 'preact';
import type { LucideIcon } from 'lucide-preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ChevronDown, Check } from '~/ui/icons';
import { ProviderIcon, type ProviderIconId } from '~/ui/ProviderIcon';
import { cn } from '~/lib/cn';
import { LobeIcon } from '~/ui/ModelIcon';

export interface ProviderOption {
  value: string;
  label: string;
  iconId: ProviderIconId;
  /**
   * Several marks in place of `iconId`, side by side — an option that stands
   * for more than one product. An empty list leaves a blank of the same width.
   */
  marks?: readonly ProviderIconId[];
  group?: string;
  /** Secondary text after the label — the model, for a model-backed route. */
  detail?: string;
  /** A small LobeHub icon before the detail — the vendor behind a gateway's model. */
  detailIcon?: string;
}
interface Props {
  label?: string;
  value: string;
  options: readonly ProviderOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  inline?: boolean;
  /**
   * Show only the detail (the model) on the closed control when there is one.
   * For narrow layouts: the icon already says which provider, and a model id
   * cut to a few characters says nothing. The open list still shows both.
   */
  preferDetail?: boolean;
  /** A Lucide glyph before an inline label. */
  labelIcon?: LucideIcon;
  /** Shown when `value` matches no option — e.g. "Not configured". */
  placeholder?: string;
  /** Shown in the open list when there are no options at all. */
  emptyText?: string;
  /**
   * In the open list, put the detail on a line of its own under the label
   * rather than after it — for details too long to share a line.
   */
  detailBelow?: boolean;
  /** The height of a plain select, to sit level with one. */
  dense?: boolean;
}

/** A compact accessible listbox, viewport-bounded even at the foot of a popup. */
export function ProviderSelect({ label, value, options, onChange, disabled = false, inline, preferDetail, labelIcon: LabelIcon, placeholder, emptyText, detailBelow, dense }: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 260, transform: 'none' });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.find((o) => o.value === value);

  function close(focus = false) {
    setOpen(false);
    if (focus) trigger.current?.focus();
  }
  function measure() {
    if (!trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < 180 && above > below;
    const maxHeight = Math.max(80, Math.min(260, flip ? above : below));
    const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 16);
    const next = { left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
      top: flip ? rect.top - 6 : rect.bottom + 6, width, maxHeight,
      transform: flip ? 'translateY(-100%)' : 'none' };
    // Keep the same object when nothing moved, so the list is not scrolled back.
    setPosition((now) => (Object.keys(next) as (keyof typeof next)[]).every((k) => now[k] === next[k]) ? now : next);
  }
  useLayoutEffect(() => {
    if (!open) return;
    measure();
    list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !list.current) return;
    const item = list.current.querySelector<HTMLElement>('[aria-selected="true"]');
    if (item) list.current.scrollTop = Math.max(0, item.offsetTop - list.current.clientHeight / 2);
  }, [open, position]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onScroll = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', onScroll, true);
    // Firefox resizes its toolbar popup whenever the content changes, opening
    // this list included: closing here would shut it the moment it appears.
    window.addEventListener('resize', measure);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', measure);
    };
  }, [open]);

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    if (e.key === 'Tab') close();
    const nodes = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
    const index = nodes.indexOf(e.target as HTMLButtonElement);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? nodes.length - 1
        : Math.max(0, Math.min(nodes.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
      nodes[next]?.focus({ preventScroll: true });
      nodes[next]?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  return (
    <div class={inline ? 'ap-route-row' : 'block'} ref={root} onBlur={(e) => {
      if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) close();
    }}>
      {label && <span id={`${id}-label`} class={inline ? 'flex min-w-0 items-center gap-2 text-sm text-ap-muted' : 'mb-1.5 block text-xs font-medium text-ap-muted'}>
        {LabelIcon && <LabelIcon size={15} class="shrink-0 text-ap-subtle" />}
        <span class="truncate">{label}</span>
      </span>}
      <div class="relative min-w-0">
        <button ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={open}
          aria-labelledby={label ? `${id}-label ${id}-value` : `${id}-value`}
          aria-controls={open ? `${id}-list` : undefined} disabled={disabled}
          onClick={() => setOpen((v) => !v)} onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); }
            if (e.key === 'Escape') close();
          }}
          class={cn('flex w-full items-center gap-2 border bg-ap-surface px-2.5 text-sm text-ap-fg transition-colors',
            dense ? 'h-8 rounded-md' : 'h-9 rounded-lg',
            disabled && 'opacity-50', open ? 'border-ap-brand' : 'border-ap-border hover:border-ap-border-strong')}>
          {selected && <Marks option={selected} />}
          <span id={`${id}-value`} class="flex min-w-0 flex-1 items-center text-left"
            title={selected?.detail ? `${selected.label} · ${selected.detail}` : undefined}>
            {preferDetail && selected?.detail
              // A gateway id's vendor prefix is the part a narrow control can
              // least afford; the full id is in the title and the open list.
              ? <span class="truncate font-mono text-xs">{selected.detail.slice(selected.detail.lastIndexOf('/') + 1)}</span>
              : <>
                  <span class={selected?.detail ? 'shrink-0' : 'truncate'}>{selected?.label ?? placeholder ?? ''}</span>
                  {selected?.detail && <Detail option={selected} />}
                </>}
          </span>
          <ChevronDown size={13} class="shrink-0 text-ap-muted" />
        </button>
        {open && <div ref={list} id={`${id}-list`} role="listbox" aria-label={label}
          onKeyDown={onKey}
          // Units written out: Preact 11 no longer appends px to numbers.
          style={{ left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px`, maxHeight: `${position.maxHeight}px`, transform: position.transform }}
          class="fixed z-50 overflow-y-auto overscroll-contain rounded-lg border border-ap-border-strong bg-ap-surface p-1 shadow-lg">
          {options.length === 0 && emptyText && <div class="px-2 py-3 text-xs leading-relaxed text-ap-muted">{emptyText}</div>}
          {options.map((option, i) => <Fragment key={option.value}>
            {option.group && option.group !== options[i - 1]?.group &&
              <div class="px-2 py-2 text-xs font-medium text-ap-muted">{option.group}</div>}
            <button type="button" role="option" aria-selected={option.value === value} tabIndex={-1}
              onClick={() => { onChange(option.value); close(true); }}
              class={cn('flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-ap-fg/5 focus:bg-ap-fg/5',
                option.value === value ? 'bg-ap-brand/10 text-ap-brand' : 'text-ap-fg')}>
              <Marks option={option} />
              {detailBelow && option.detail
                ? <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate">{option.label}</span>
                    <span class="truncate font-mono text-2xs text-ap-muted">{option.detail}</span>
                  </span>
                : <span class="flex min-w-0 flex-1 items-center">
                    <span class={option.detail ? 'shrink-0' : 'truncate'}>{option.label}</span>
                    {option.detail && <Detail option={option} />}
                  </span>}
              {option.value === value && <Check size={13} />}
            </button>
          </Fragment>)}
        </div>}
      </div>
    </div>
  );
}

/** The option's mark, its several marks in a row, or a blank that keeps labels aligned. */
function Marks({ option }: { option: ProviderOption }) {
  const { marks } = option;
  if (!marks) return <ProviderIcon id={option.iconId} size={16} />;
  if (marks.length === 0) return <span class="inline-block h-4 w-4 shrink-0" aria-hidden="true" />;
  return (
    <span class="flex shrink-0 items-center gap-1">
      {marks.map((id) => <ProviderIcon key={id} id={id} size={16} />)}
    </span>
  );
}

/** The model after a provider's name, with its vendor's mark where it differs. */
function Detail({ option }: { option: ProviderOption }) {
  return (
    // The model is the part that gives way: the provider's name stays whole and
    // the id is cut at the end, never the other way round.
    <span class="ml-1.5 flex min-w-0 items-center gap-1 font-mono text-xs text-ap-muted">
      {option.detailIcon && <LobeIcon icon={option.detailIcon} size={12} />}
      <span class="truncate">{option.detail}</span>
    </span>
  );
}
