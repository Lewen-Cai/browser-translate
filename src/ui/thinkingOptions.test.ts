import { describe, it, expect } from 'vitest';
import { dialectOptions, thinkingOptions } from './thinkingOptions';
import { THINKING_DIALECTS } from '~/core/providers/thinking';

const labels = { none: 'Send nothing', custom: 'Custom fields' };
const values = (provider: 'local' | 'custom', current?: Parameters<typeof dialectOptions>[2]) =>
  dialectOptions(provider, labels, current).map((o) => o.value);

describe('dialectOptions', () => {
  it('offers a local runtime only the fields its servers read', () => {
    expect(values('local')).toEqual(['none', 'chat-template', 'effort-capped']);
    const effort = dialectOptions('local', labels).find((o) => o.value === 'effort-capped')!;
    expect(effort.label).toBe('Ollama · LM Studio');
    // Never above `high`: what Ollama and LM Studio are known to accept.
    expect(effort.detail).toBe('reasoning_effort (low/medium/high)');
  });

  it('offers a custom endpoint every field, and its own last', () => {
    const all = values('custom');
    expect(all[0]).toBe('none');
    expect(all.at(-1)).toBe('custom');
    expect([...all].sort()).toEqual([...THINKING_DIALECTS].sort());
  });

  it('leads with the products that read a field, and names the field after them', () => {
    const chat = dialectOptions('local', labels).find((o) => o.value === 'chat-template')!;
    expect(chat.label).toBe('llama.cpp · vLLM · mlx-lm');
    expect(chat.marks).toEqual(['llamacpp', 'vllm', 'apple']);
    expect(chat.detail).toBe('chat_template_kwargs');
  });

  it('keeps a stored choice the row would no longer offer, so it still shows', () => {
    expect(values('local', 'thinking-effort')).toContain('thinking-effort');
  });
});

describe('thinkingOptions', () => {
  const l = { off: 'Off', on: 'On' };
  it('stops at High for the capped reasoning_effort', () => {
    expect(thinkingOptions('effort-capped', l).map((o) => o.label)).toEqual(['Off', 'Low', 'Medium', 'High']);
  });

  it('is a plain switch for chat_template_kwargs', () => {
    expect(thinkingOptions('chat-template', l)).toEqual([
      { value: 'off', label: 'Off' },
      { value: 'high', label: 'On' },
    ]);
  });

  it('keeps every level where each is sent differently', () => {
    expect(thinkingOptions('thinking-budget', l).map((o) => o.label)).toEqual(['Off', 'Low', 'Medium', 'High', 'XHigh', 'Max']);
  });
});
