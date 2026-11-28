import { PROVIDERS, knownDialect, type ProviderId } from './registry';
import { dialectPatch, parseCustomFields, type ThinkingDialect } from './thinking';
import type { OpenAIProviderConfig } from './openai';
import type { EngineRoute, ProviderConfig, ProvidersConfig } from '~/storage/schema';

/**
 * Which dialect this row will actually be asked in.
 *
 * The registry wins where it has an answer: a stored override for DeepSeek
 * could only ever be wrong, and a control that lets you be wrong about a thing
 * we already know is a control that will be. Where it has none, the stored
 * choice stands, and 'none' — send nothing — remains the default, because an
 * unrecognised field can 400 a strict endpoint outright.
 */
export function effectiveDialect(
  id: ProviderId,
  cfg: ProviderConfig | undefined,
): ThinkingDialect {
  return knownDialect(id) ?? cfg?.thinkingDialect ?? 'none';
}

/**
 * Whether the thinking level means anything for this row — drives the UI
 * control. Not with nothing to send, and not with the user's own fields, which
 * go out as written.
 */
export function supportsThinking(id: ProviderId, cfg: ProviderConfig | undefined): boolean {
  const dialect = effectiveDialect(id, cfg);
  return dialect !== 'none' && dialect !== 'custom';
}

/** Whether the dialect is the user's to choose, rather than the registry's. */
export function dialectIsChosen(id: ProviderId): boolean {
  return knownDialect(id) === undefined;
}

/**
 * Build the request config for a model-backed provider.
 *
 * The registry supplies the headers the endpoint requires before a browser may
 * talk to it at all — a property of the vendor, not of what the user typed, so
 * it is not stored. Thinking control comes from the dialect, which is the
 * registry's where it knows one and the row's where it does not.
 */
export function llmRequestConfig(id: ProviderId, cfg: ProviderConfig): OpenAIProviderConfig {
  const def = PROVIDERS[id];
  const dialect = effectiveDialect(id, cfg);
  const patch = dialect === 'custom'
    ? parseCustomFields(cfg.thinkingFields)
    : dialectPatch(dialect, cfg.thinking ?? 'off');
  return {
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    ...(def.requiredHeaders && { customHeaders: { ...def.requiredHeaders } }),
    ...(patch && { extraBody: patch }),
  };
}

/**
 * True when a provider has everything it needs to be used. A free service is
 * always ready; a model needs an endpoint and a model name, and a key as well
 * unless it is self-hosted.
 */
export function isProviderReady(id: ProviderId, cfg: ProviderConfig | undefined): boolean {
  const def = PROVIDERS[id];
  if (def.kind === 'service') return true;
  if (!cfg) return false;
  if (!cfg.baseUrl || !cfg.model) return false;
  return def.key !== 'required' || Boolean(cfg.apiKey);
}

/**
 * Which provider actually answers a request that asked for one by name.
 *
 * The asking side is the card, whose menu only offers providers that are
 * switched on — but the card outlives the settings page, so by the time the
 * request arrives the named provider may have been switched off or removed from
 * a since-shrunk registry. Either way the honest answer is the one routing would
 * have chosen anyway, rather than an error about a choice the reader has already
 * moved on from.
 */
export function resolveRequestedProvider(
  requested: string | undefined,
  routed: ProviderId,
  providers: ProvidersConfig,
): ProviderId {
  if (!requested || !(requested in PROVIDERS)) return routed;
  const id = requested as ProviderId;
  if (id === routed) return routed;
  return providers[id]?.enabled ? id : routed;
}

/**
 * The same decision for a whole route. A request that names a provider may also
 * name one of its models; that model stands only while the provider does —
 * falling back to routing means routing's model too, not a model the routed
 * provider may not even have.
 */
export function resolveRequestedRoute(
  requested: { provider?: string; model?: string },
  routed: EngineRoute | null,
  providers: ProvidersConfig,
): EngineRoute | null {
  if (!requested.provider || !(requested.provider in PROVIDERS)) return routed;
  const provider = requested.provider as ProviderId;
  if (!providers[provider]?.enabled) return routed;
  const model = PROVIDERS[provider].kind === 'llm' ? requested.model : undefined;
  return model ? { provider, model } : { provider };
}

/** Providers the user has switched on, in registry order. */
export function enabledProviders(providers: ProvidersConfig): ProviderId[] {
  return (Object.keys(PROVIDERS) as ProviderId[]).filter((id) => providers[id]?.enabled);
}
