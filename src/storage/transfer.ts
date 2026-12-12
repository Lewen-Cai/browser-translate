import type { AppData, GlobalSettings, ProviderConfig, ProvidersConfig } from './schema';
import { PROVIDERS, type ProviderId } from '~/core/providers/registry';
import { compareVersions, parseVersion } from '~/core/update/version';
import { routeProblem } from '~/core/engines/routing';
import { TRANSLATION_SURFACES } from './schema';
import { createDefaultAppData, defaultProviderConfig } from './defaults';
import { migrateAppData } from './migrations';
import { isPasswordBox, lockText, unlockText, type PasswordBox } from '~/core/crypto/passwordBox';

export const EXPORT_FORMAT = 'browsertranslate-settings' as const;

/**
 * A settings file. `appVersion` is the extension that wrote it: what it is
 * checked against, and what the import screen names. Files from v0.2.3 and
 * earlier carry `version: 1` instead — a format number, now retired — and no
 * `appVersion`; they still import. Those versions accept only `version: 1`,
 * which is what keeps a newer file out of them: they cannot read what a newer
 * version may have added, and are not asked to.
 */
export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  /** Files from v0.2.4 and earlier do not say; they are readable. */
  encrypted: false;
  appVersion: string;
  exportedAt: number;
  data: {
    providers: ProvidersConfig;
    settings: GlobalSettings;
    // Older exports carried `api` (< v0.2.0) and `promptTemplates` (< v0.1.8).
    // Both still import: `api` is handed to the same migration pass a stored
    // v0.1.9 profile goes through, and templates are ignored.
  };
}

/**
 * What is written to disk: the same file with `data` locked as a whole, since a
 * self-hosted server's address and model are as private as a key. The rest
 * stays readable, so that a file which cannot be used is refused before anyone
 * is asked for its password.
 */
export interface LockedFile extends Omit<ExportFile, 'encrypted' | 'data'> {
  encrypted: true;
  data: PasswordBox;
}

export type ImportErrorCode = 'invalid' | 'newer' | 'empty';

/** Thrown when an imported file cannot be used. `code` says why, for the reader. */
export class ImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
    /** For `newer`: the version that wrote the file. */
    readonly fileVersion?: string,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

/**
 * The portable slice of AppData, with the API keys only if asked for.
 * `exportedAt` and `appVersion` come from the caller so this stays pure.
 */
export function exportAppData(
  data: AppData,
  exportedAt: number,
  appVersion: string,
  includeKeys = false,
): ExportFile {
  const providers = {} as ProvidersConfig;
  for (const [id, cfg] of Object.entries(data.providers)) {
    providers[id as ProviderId] = includeKeys ? { ...cfg } : { ...cfg, apiKey: '' };
  }
  return {
    format: EXPORT_FORMAT,
    encrypted: false,
    appVersion,
    exportedAt,
    data: {
      providers,
      settings: { ...data.settings },
    },
  };
}

export async function lockFile(file: ExportFile, password: string): Promise<LockedFile> {
  return { ...file, encrypted: true, data: await lockText(JSON.stringify(file.data), password) };
}

/** The readable file, or null when the password does not open it. */
export async function unlockFile(file: LockedFile, password: string): Promise<ExportFile | null> {
  const text = await unlockText(file.data, password);
  return text === null ? null : { ...file, encrypted: false, data: JSON.parse(text) as ExportFile['data'] };
}

/** A settings file, read and checked, ready to be merged or to replace. */
export interface ImportedFile {
  /** Null for a file from v0.2.3 or earlier, which did not say. */
  appVersion: string | null;
  exportedAt: number | null;
  data: AppData;
}

/**
 * Check that a parsed file is a settings file this version can read. One
 * written by a newer version than `currentVersion` is refused.
 */
export function checkImportFile(parsed: unknown, currentVersion: string): ExportFile | LockedFile {
  if (!parsed || typeof parsed !== 'object') {
    throw new ImportError('invalid', 'Not a valid settings file');
  }
  const file = parsed as Partial<ExportFile | LockedFile> & { version?: unknown };
  if (file.format !== EXPORT_FORMAT) {
    throw new ImportError('invalid', 'Unrecognized file format');
  }
  if (typeof file.appVersion === 'string') {
    if (!parseVersion(file.appVersion)) throw new ImportError('invalid', 'Unreadable app version');
    if (compareVersions(file.appVersion, currentVersion) === 1) {
      throw new ImportError('newer', `Written by a newer version: ${file.appVersion}`, file.appVersion);
    }
  } else if (file.version !== 1) {
    throw new ImportError('invalid', `Unsupported file version: ${String(file.version)}`);
  }
  if (!file.data || typeof file.data !== 'object') {
    throw new ImportError('empty', 'Settings file has no data');
  }
  // Defaults are filled in for whatever is missing, so data that is not settings
  // at all would pass for a file full of them, and wipe what is there.
  if (file.encrypted === true) {
    if (!isPasswordBox(file.data)) throw new ImportError('invalid', 'Unreadable encrypted data');
  } else if (!['settings', 'providers', 'api'].some((part) => part in file.data!)) {
    throw new ImportError('invalid', 'The data holds no settings');
  }
  return file as ExportFile | LockedFile;
}

/**
 * Turn a readable settings file into a full AppData. Missing fields are filled
 * from defaults and integrity is repaired by the shared migrateAppData pass.
 */
export function readImportFile(parsed: unknown, currentVersion: string): ImportedFile {
  const file = checkImportFile(parsed, currentVersion);
  if (file.encrypted) throw new ImportError('invalid', 'The file is still encrypted');

  const base = createDefaultAppData();
  const legacy = file.data as { api?: unknown };
  const fileSettings = (file.data.settings ?? {}) as unknown as Record<string, unknown>;
  const settings: Record<string, unknown> = { ...base.settings, ...fileSettings };
  // A file old enough to name the single pre-v0.2.0 `engine` has no routing
  // table of its own. Leaving the default one in place would shadow it, and the
  // import would silently land on the free default instead of what the file
  // said — the one case where a stored profile and an exported file differ,
  // because only the file gets defaults merged underneath it.
  if ('engine' in fileSettings && !('engines' in fileSettings)) delete settings.engines;

  const candidate = {
    version: base.version,
    // A pre-v0.2.0 file carries `api` instead of `providers`. Passing it
    // through untouched lets the migration below turn it into rows, exactly as
    // it does for a stored profile of that vintage — no second code path.
    ...(legacy.api !== undefined
      ? { api: legacy.api, providers: base.providers }
      : { providers: { ...base.providers, ...(file.data.providers ?? {}) } }),
    settings,
  } as unknown as AppData;

  let data: AppData;
  try {
    data = migrateAppData(candidate);
  } catch (e) {
    throw new ImportError('invalid', `Settings file could not be applied: ${String(e)}`);
  }
  return {
    appVersion: file.appVersion ?? null,
    exportedAt: typeof file.exportedAt === 'number' ? file.exportedAt : null,
    data,
  };
}

// ---- merging --------------------------------------------------------------

/**
 * Whether a provider row has been set up at all. Not the base URL alone: a
 * cloud provider starts with its official endpoint filled in.
 */
export function isConfigured(id: ProviderId, row: ProviderConfig): boolean {
  return row.enabled
    || Boolean(row.apiKey)
    || Boolean(row.model)
    || row.models.length > 0
    || row.baseUrl !== defaultProviderConfig(id).baseUrl;
}

/** The row with its key set aside, for comparing what was configured. */
function withoutKey(row: ProviderConfig): string {
  const fields: Record<string, unknown> = { ...row };
  delete fields.apiKey;
  return JSON.stringify(Object.keys(fields).sort().map((k) => [k, fields[k]]));
}

/**
 * The same configuration on both sides. A file exported without keys still
 * matches the row it came from: the missing key is not a difference anyone
 * chose.
 */
function sameRow(current: ProviderConfig, incoming: ProviderConfig): boolean {
  return withoutKey(current) === withoutKey(incoming)
    && (!incoming.apiKey || incoming.apiKey === current.apiKey);
}

/**
 * Take `incoming`, but keep the current key when the file has none for the
 * same server: an export leaves keys out by default, and replacing a working
 * key with nothing is never what was meant.
 */
function keepKey(current: ProviderConfig, incoming: ProviderConfig): ProviderConfig {
  if (!incoming.apiKey && current.apiKey && incoming.baseUrl === current.baseUrl) {
    return { ...incoming, apiKey: current.apiKey };
  }
  return incoming;
}

export type ProviderStatus = 'new' | 'same' | 'conflict';

export interface ProviderComparison {
  id: ProviderId;
  /** `new`: set up only in the file. `conflict`: set up on both sides, differently. */
  status: ProviderStatus;
  current: ProviderConfig;
  incoming: ProviderConfig;
}

/** Every provider the file has set up, against what is set up now. */
export function compareProviders(current: AppData, incoming: AppData): ProviderComparison[] {
  const out: ProviderComparison[] = [];
  for (const id of Object.keys(incoming.providers) as ProviderId[]) {
    if (!(id in PROVIDERS)) continue;
    const inc = incoming.providers[id];
    const cur = current.providers[id];
    if (!inc || !isConfigured(id, inc)) continue;
    const status: ProviderStatus = !cur || !isConfigured(id, cur) ? 'new'
      : sameRow(cur, inc) ? 'same'
      : 'conflict';
    out.push({ id, status, current: cur ?? defaultProviderConfig(id), incoming: inc });
  }
  return out;
}

export interface MergeChoices {
  /** Per provider: keep the current row or take the file's. */
  providers: Partial<Record<ProviderId, 'current' | 'file'>>;
  /** Take the file's other settings (all but the interface language). */
  settings: boolean;
}

/** What the merge screen starts from: new providers in, conflicts kept as they are. */
export function defaultChoices(comparisons: ProviderComparison[]): MergeChoices {
  const providers: MergeChoices['providers'] = {};
  for (const c of comparisons) providers[c.id] = c.status === 'new' ? 'file' : 'current';
  return { providers, settings: true };
}

/**
 * The interface language is the reader's, not the file's: it stays as it is
 * whatever is imported. Update checks switched off, here or in the file, are
 * off afterwards: the choice travels with an export, and a file from before the
 * setting, which reads as on, does not undo it.
 */
function importedSettings(current: AppData, incoming: AppData): GlobalSettings {
  return {
    ...incoming.settings,
    uiLanguage: current.settings.uiLanguage,
    checkUpdates: current.settings.checkUpdates && incoming.settings.checkUpdates,
  };
}

/** The current data with the chosen parts of the file brought in. */
export function mergeAppData(current: AppData, incoming: AppData, choices: MergeChoices): AppData {
  const providers = { ...current.providers };
  for (const [id, choice] of Object.entries(choices.providers) as [ProviderId, 'current' | 'file'][]) {
    const inc = incoming.providers[id];
    if (choice === 'file' && inc) providers[id] = keepKey(current.providers[id], inc);
  }
  let settings = current.settings;
  if (choices.settings) {
    settings = importedSettings(current, incoming);
    // The file's engine for a surface comes along only if it works with the
    // providers as merged. It may name one the reader kept as it was, or left
    // out, or a model the kept row does not have — and a surface that
    // translated before the import must not stop because of it.
    const engines = { ...settings.engines };
    for (const surface of TRANSLATION_SURFACES) {
      if (routeProblem(engines[surface], providers)) engines[surface] = current.settings.engines[surface];
    }
    settings = { ...settings, engines };
  }
  return migrateAppData({ ...current, providers, settings });
}

/** The file in place of everything — to restore a backup — but the language and keys it lacks. */
export function replaceAppData(current: AppData, incoming: AppData): AppData {
  const providers = { ...incoming.providers };
  for (const id of Object.keys(providers) as ProviderId[]) {
    const cur = current.providers[id];
    if (cur) providers[id] = keepKey(cur, providers[id]);
  }
  return migrateAppData({ ...incoming, providers, settings: importedSettings(current, incoming) });
}

/** Providers that will be set up but are missing the key they need to work. */
export function providersNeedingKey(data: AppData): ProviderId[] {
  return (Object.keys(data.providers) as ProviderId[]).filter((id) => {
    const row = data.providers[id];
    return PROVIDERS[id]?.key === 'required' && isConfigured(id, row) && !row.apiKey;
  });
}
