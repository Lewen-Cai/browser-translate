import type { ThinkingSetting } from '~/storage/schema';
import { DIALECT_LEVELS, DIALECT_WIRE_LABEL, type ThinkingDialect } from '~/core/providers/thinking';
import type { ProviderIconId } from '~/ui/ProviderIcon';
import type { ProviderOption } from '~/ui/components/ProviderSelect';

/** Tier names are locale-invariant tech vocabulary; only 'off' is localized. */
const TIER_LABELS: Record<Exclude<ThinkingSetting, 'off'>, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

/**
 * The thinking levels for a dialect: only those it can tell apart. A dialect
 * that is just a switch gets Off and On, where On is stored as `high`.
 */
export function thinkingOptions(
  dialect: ThinkingDialect,
  labels: { off: string; on: string },
): Array<{ value: string; label: string }> {
  const levels = DIALECT_LEVELS[dialect];
  const isSwitch = levels.length === 2;
  return levels.map((s) => ({
    value: s,
    label: s === 'off' ? labels.off : isSwitch ? labels.on : TIER_LABELS[s],
  }));
}

type Readers = { names: readonly string[]; marks: readonly ProviderIconId[] };

/**
 * Who reads each dialect: the software a self-hosted server runs, or the API a
 * custom endpoint fronts. Somebody pointing the extension at their own server
 * knows which software runs it, not which field that software reads — so this,
 * with the products' marks, is what the picker leads with.
 */
export const DIALECT_READERS: Record<Exclude<ThinkingDialect, 'none' | 'custom'>, Readers> = {
  'chat-template': { names: ['llama.cpp', 'vLLM', 'mlx-lm'], marks: ['llamacpp', 'vllm', 'apple'] },
  // Ollama and LM Studio read reasoning_effort, but only up to `high` for
  // certain: Ollama took xhigh and max late, LM Studio documents no scale at
  // all, and a model that names its own levels gets the value passed through.
  // The capped dialect never sends more than `high`.
  'effort-capped': { names: ['Ollama', 'LM Studio', 'Gemini'], marks: ['ollama', 'lmstudio', 'gemini'] },
  'effort': { names: ['OpenAI'], marks: ['openai'] },
  'thinking-effort': { names: ['DeepSeek'], marks: ['deepseek'] },
  'thinking-enabled-effort': { names: ['Zhipu'], marks: ['zhipu'] },
  'thinking-budget': { names: ['Anthropic'], marks: ['anthropic'] },
  'enable-thinking': { names: ['DashScope', 'SiliconFlow'], marks: ['dashscope', 'siliconflow'] },
  'reasoning-object': { names: ['OpenRouter'], marks: ['openrouter'] },
};

/**
 * Which dialects each row may choose from.
 *
 * A local runtime is one of the servers the guide covers, so it gets their two
 * fields and nothing else — a cloud vendor's field there is only a wrong turn.
 * A custom endpoint can front anything, so it gets every field we know, and a
 * way to type its own for a vendor we do not.
 */
const LOCAL_DIALECTS: readonly ThinkingDialect[] = ['none', 'chat-template', 'effort-capped'];
const CUSTOM_DIALECTS: readonly ThinkingDialect[] = [
  'none',
  'chat-template',
  'effort-capped',
  'effort',
  'thinking-effort',
  'thinking-enabled-effort',
  'thinking-budget',
  'enable-thinking',
  'reasoning-object',
  'custom',
];

/** The servers a local runtime may run: Gemini's API is no local server. */
const LOCAL_READERS: Partial<Record<ThinkingDialect, Readers>> = {
  'effort-capped': { names: ['Ollama', 'LM Studio'], marks: ['ollama', 'lmstudio'] },
};

export interface DialectLabels {
  none: string;
  custom: string;
}

/**
 * The reasoning-parameter picker, for a row whose dialect is the user's to say.
 *
 * Each option leads with the products that read it and their marks, and names
 * the fields it puts on the wire after them. Neither is translated: they are
 * product names and the vocabulary of the API being configured, and a
 * translated `reasoning_effort` could not be matched against the docs the
 * reader has open beside this.
 *
 * `current` is kept in the list even where the row would not offer it — a
 * choice made before the list was narrowed must still show as what it is.
 */
export function dialectOptions(
  provider: 'local' | 'custom',
  labels: DialectLabels,
  current: ThinkingDialect = 'none',
): ProviderOption[] {
  const order = provider === 'local' ? LOCAL_DIALECTS : CUSTOM_DIALECTS;
  const dialects = order.includes(current) ? order : [...order, current];
  return dialects.map((d) => {
    if (d === 'none') return { value: d, label: labels.none, iconId: 'local', marks: [] };
    if (d === 'custom') return { value: d, label: labels.custom, iconId: 'local', marks: [] };
    const readers = (provider === 'local' && LOCAL_READERS[d]) || DIALECT_READERS[d];
    return {
      value: d,
      label: readers.names.join(' · '),
      iconId: 'local',
      marks: readers.marks,
      detail: DIALECT_WIRE_LABEL[d],
    };
  });
}
