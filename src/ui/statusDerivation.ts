import { isProviderReady } from '~/core/providers/resolve';
import { PROVIDERS, type ProviderId } from '~/core/providers/registry';
import type { ProviderConfig } from '~/storage/schema';
import type { PingResponse } from '~/messaging/types';

export type StatusState =
  | { kind: 'not-configured' }
  | { kind: 'checking' }
  | { kind: 'ready'; latencyMs: number }
  | { kind: 'model-missing'; availableModels: string[]; configuredModel: string }
  | { kind: 'offline'; message: string; status?: number }
  /** The server answered, and refused: no key where it wants one, or the wrong one. */
  | { kind: 'unauthorized'; message: string; status: number; keySent: boolean };

export type PingValue = PingResponse | 'pending' | null;

/**
 * The free services need no credentials, so they are never 'not-configured' —
 * their probe still runs, because reachability is the thing worth reporting.
 * `isProviderReady` knows which fields each kind of provider requires.
 */
export function deriveStatus(
  id: ProviderId,
  cfg: ProviderConfig | undefined,
  ping: PingValue = null,
): StatusState {
  if (!isProviderReady(id, cfg)) return { kind: 'not-configured' };
  if (ping === null || ping === 'pending') return { kind: 'checking' };
  if (ping.type === 'ping:error') {
    // A free service takes no key, so its refusal is a block, not a key
    // problem: it reads as offline, with the server's reason.
    if ((ping.status === 401 || ping.status === 403) && PROVIDERS[id].key !== 'none') {
      // Without a key there was none to reject: the server wants one.
      return { kind: 'unauthorized', message: ping.message, status: ping.status, keySent: Boolean(cfg?.apiKey) };
    }
    return { kind: 'offline', message: ping.message, status: ping.status };
  }
  if (ping.modelInList === false) {
    return {
      kind: 'model-missing',
      availableModels: ping.availableModels,
      configuredModel: ping.configuredModel,
    };
  }
  return { kind: 'ready', latencyMs: ping.latencyMs };
}
