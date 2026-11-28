import { describe, it, expect } from 'vitest';
import {
  dialectIsChosen,
  effectiveDialect,
  enabledProviders,
  isProviderReady,
  llmRequestConfig,
  resolveRequestedProvider,
  resolveRequestedRoute,
  supportsThinking,
} from './resolve';
import { createDefaultProviders } from '~/storage/defaults';
import type { ProviderConfig } from '~/storage/schema';

const row = (patch: Partial<ProviderConfig> = {}): ProviderConfig => ({
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-x',
  model: 'm',
  models: ['m'],
  enabled: true,
  ...patch,
});

describe('llmRequestConfig', () => {
  it("sends a custom endpoint's own fields as typed, whatever the level", () => {
    const cfg = row({ thinkingDialect: 'custom', thinkingFields: '{"enable_thinking": false}', thinking: 'high' });
    expect(llmRequestConfig('custom', cfg).extraBody).toEqual({ enable_thinking: false });
  });

  it('sends nothing for custom fields that are not a JSON object', () => {
    const cfg = row({ thinkingDialect: 'custom', thinkingFields: '{"enable_thinking":' });
    expect(llmRequestConfig('custom', cfg).extraBody).toBeUndefined();
  });

  it('has no thinking level to offer for custom fields', () => {
    expect(supportsThinking('custom', row({ thinkingDialect: 'custom' }))).toBe(false);
    expect(supportsThinking('custom', row({ thinkingDialect: 'chat-template' }))).toBe(true);
  });

  it('passes the stored credentials through', () => {
    expect(llmRequestConfig('openai', row())).toEqual({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-x',
      model: 'm',
    });
  });

  it("carries Anthropic's browser opt-in, which the user never types", () => {
    // Without this header the request is refused before JS can read it.
    expect(llmRequestConfig('anthropic', row()).customHeaders).toEqual({
      'anthropic-dangerous-direct-browser-access': 'true',
    });
  });

  it('sends no headers for a provider that needs none', () => {
    expect(llmRequestConfig('gemini', row()).customHeaders).toBeUndefined();
  });

  it('copies the header object rather than sharing the registry entry', () => {
    const a = llmRequestConfig('anthropic', row()).customHeaders;
    const b = llmRequestConfig('anthropic', row()).customHeaders;
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('spells thinking control the way this vendor wants it', () => {
    expect(llmRequestConfig('anthropic', row({ thinking: 'off' })).extraBody).toEqual({
      thinking: { type: 'disabled' },
    });
    expect(llmRequestConfig('gemini', row({ thinking: 'off' })).extraBody).toEqual({
      reasoning_effort: 'none',
    });
  });

  it('treats a missing thinking value as off', () => {
    expect(llmRequestConfig('deepseek', row()).extraBody).toEqual({
      thinking: { type: 'disabled' },
    });
  });

  it('omits extraBody entirely for a row that named no dialect', () => {
    expect(llmRequestConfig('openai', row({ thinking: 'high' }))).not.toHaveProperty('extraBody');
    expect(llmRequestConfig('mistral', row({ thinking: 'off' }))).not.toHaveProperty('extraBody');
  });

  it('speaks the dialect a custom endpoint named for itself', () => {
    expect(
      llmRequestConfig('custom', row({ thinkingDialect: 'enable-thinking', thinking: 'off' }))
        .extraBody,
    ).toEqual({ enable_thinking: false });
    expect(
      llmRequestConfig('local', row({ thinkingDialect: 'thinking-effort', thinking: 'high' }))
        .extraBody,
    ).toEqual({ reasoning_effort: 'high' });
  });

  it('sends the off form once a dialect is named, even with thinking unset', () => {
    // The point of naming a parameter is to stop paying for reasoning, so a row
    // that names one and says nothing else must still say off.
    expect(llmRequestConfig('custom', row({ thinkingDialect: 'reasoning-object' })).extraBody)
      .toEqual({ reasoning: { enabled: false } });
  });
});

describe('effectiveDialect', () => {
  it('lets the registry win where it knows the vendor', () => {
    // A stored override here could only ever be wrong about something already
    // settled, so it is not consulted.
    expect(effectiveDialect('deepseek', row({ thinkingDialect: 'reasoning-object' }))).toBe(
      'thinking-effort',
    );
    expect(dialectIsChosen('deepseek')).toBe(false);
  });

  it('takes the stored dialect where the registry has none', () => {
    expect(effectiveDialect('custom', row({ thinkingDialect: 'effort' }))).toBe('effort');
    expect(dialectIsChosen('custom')).toBe(true);
    expect(dialectIsChosen('local')).toBe(true);
  });

  it("defaults to sending nothing, for a row that has not said what it accepts", () => {
    expect(effectiveDialect('custom', row())).toBe('none');
    expect(effectiveDialect('custom', undefined)).toBe('none');
    expect(supportsThinking('custom', row())).toBe(false);
    expect(supportsThinking('custom', row({ thinkingDialect: 'effort' }))).toBe(true);
    expect(supportsThinking('deepseek', row())).toBe(true);
  });
});

describe('isProviderReady', () => {
  it('is always true for a free service, which has nothing to configure', () => {
    expect(isProviderReady('microsoft', undefined)).toBe(true);
    expect(isProviderReady('google', row({ baseUrl: '', model: '' }))).toBe(true);
  });

  it('needs an endpoint, a model and a key from a cloud model', () => {
    expect(isProviderReady('openai', row())).toBe(true);
    expect(isProviderReady('openai', row({ apiKey: '' }))).toBe(false);
    expect(isProviderReady('openai', row({ model: '' }))).toBe(false);
    expect(isProviderReady('openai', row({ baseUrl: '' }))).toBe(false);
  });

  it('does not ask a self-hosted runtime for a key', () => {
    expect(isProviderReady('local', row({ apiKey: '' }))).toBe(true);
    expect(isProviderReady('local', row({ apiKey: '', model: '' }))).toBe(false);
  });

  it('is false for a model with no row at all', () => {
    expect(isProviderReady('anthropic', undefined)).toBe(false);
  });
});

describe('enabledProviders', () => {
  it('lists what is switched on, in registry order', () => {
    const providers = createDefaultProviders();
    providers.google.enabled = true;
    providers.anthropic.enabled = true;
    providers.deepseek.enabled = true;
    expect(enabledProviders(providers)).toEqual(['google', 'anthropic', 'deepseek']);
  });

  it('starts with nothing switched on — the free services included', () => {
    expect(enabledProviders(createDefaultProviders())).toEqual([]);
  });
});

describe('resolveRequestedProvider', () => {
  const providers = createDefaultProviders();
  providers.anthropic.enabled = true;

  it('uses routing when the request named nobody', () => {
    expect(resolveRequestedProvider(undefined, 'microsoft', providers)).toBe('microsoft');
  });

  it('honours a provider that is switched on', () => {
    expect(resolveRequestedProvider('anthropic', 'microsoft', providers)).toBe('anthropic');
  });

  it('falls back to routing for one that has since been switched off', () => {
    expect(resolveRequestedProvider('deepseek', 'microsoft', providers)).toBe('microsoft');
  });

  it('ignores a name the registry does not know', () => {
    expect(resolveRequestedProvider('yahoo-babelfish', 'google', providers)).toBe('google');
  });

  it('keeps the routed provider even when it is not separately enabled', () => {
    // Routing may point at something the Providers page has since switched off;
    // that is routing's problem to report, not a reason to swap providers here.
    const off = createDefaultProviders();
    off.microsoft.enabled = false;
    expect(resolveRequestedProvider('microsoft', 'microsoft', off)).toBe('microsoft');
  });
});

describe('resolveRequestedRoute', () => {
  const providers = createDefaultProviders();
  providers.anthropic.enabled = true;
  const routed = { provider: 'openrouter' as const, model: 'a' };

  it('uses the routed route when the request named nobody', () => {
    expect(resolveRequestedRoute({}, routed, providers)).toBe(routed);
  });

  it("honours a named provider and model", () => {
    expect(resolveRequestedRoute({ provider: 'anthropic', model: 'x' }, routed, providers)).toEqual({
      provider: 'anthropic',
      model: 'x',
    });
  });

  it('can pick another model of the routed provider', () => {
    providers.openrouter.enabled = true;
    expect(resolveRequestedRoute({ provider: 'openrouter', model: 'b' }, routed, providers)).toEqual({
      provider: 'openrouter',
      model: 'b',
    });
  });

  it("falls back to routing's provider and model when the named one is off", () => {
    expect(resolveRequestedRoute({ provider: 'deepseek', model: 'x' }, routed, providers)).toBe(routed);
  });

  it('honours a named provider when routing has none chosen', () => {
    expect(resolveRequestedRoute({ provider: 'anthropic', model: 'x' }, null, providers)).toEqual({
      provider: 'anthropic',
      model: 'x',
    });
    expect(resolveRequestedRoute({ provider: 'deepseek', model: 'x' }, null, providers)).toBeNull();
  });

  it('drops a model named for a service', () => {
    providers.google.enabled = true;
    expect(resolveRequestedRoute({ provider: 'google', model: 'x' }, routed, providers)).toEqual({
      provider: 'google',
    });
  });
});
