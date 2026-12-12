import { describe, it, expect } from 'vitest';
import {
  checkImportFile, exportAppData, lockFile, readImportFile, unlockFile, EXPORT_FORMAT, ImportError, type LockedFile,
  compareProviders, defaultChoices, mergeAppData, replaceAppData, providersNeedingKey,
} from './transfer';

const CURRENT = '0.2.4';
const importAppData = (parsed: unknown) => readImportFile(parsed, CURRENT).data;
import { createDefaultAppData } from './defaults';
import type { AppData } from './schema';

function sample(): AppData {
  const d = createDefaultAppData();
  d.providers.openai = {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-openai',
    model: 'gpt-4o',
    models: ['gpt-4o'],
    enabled: true,
  };
  d.providers.anthropic = {
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: 'sk-ant',
    model: 'claude-opus-5',
    models: ['claude-opus-5'],
    enabled: true,
  };
  d.settings.targetLanguage = 'en';
  d.settings.engines = {
    selection: { provider: 'anthropic' },
    fullPage: { provider: 'google' },
    subtitle: { provider: 'microsoft' },
  };
  return d;
}

describe('exportAppData', () => {
  it('leaves out every key, from every provider, unless asked', () => {
    const file = exportAppData(sample(), 123, CURRENT);
    expect(file.format).toBe(EXPORT_FORMAT);
    expect(file.exportedAt).toBe(123);
    expect(file.data.providers.openai.apiKey).toBe('');
    expect(file.data.providers.anthropic.apiKey).toBe('');
    // Everything else about the row survives.
    expect(file.data.providers.openai.model).toBe('gpt-4o');
    expect(file.data.providers.anthropic.enabled).toBe(true);
  });

  it('does not mutate the store it exported from', () => {
    const data = sample();
    exportAppData(data, 123, CURRENT);
    expect(data.providers.openai.apiKey).toBe('sk-openai');
  });
});

describe('importAppData', () => {
  it('rejects a non-object', () => {
    expect(() => importAppData(null)).toThrow(ImportError);
    expect(() => importAppData(42)).toThrow(ImportError);
  });

  it('rejects an unrecognized format', () => {
    expect(() => importAppData({ format: 'something-else', version: 1, data: {} })).toThrow(
      ImportError,
    );
  });

  it('rejects a file with an unsupported version', () => {
    expect(() => importAppData({ format: EXPORT_FORMAT, version: 99, data: {} })).toThrow(
      ImportError,
    );
  });

  it('rejects a file missing the data object', () => {
    expect(() => importAppData({ format: EXPORT_FORMAT, version: 1 })).toThrow(ImportError);
  });

  it('round-trips providers, routing and settings', () => {
    const exported = exportAppData(sample(), 123, CURRENT, true);
    const imported = importAppData(JSON.parse(JSON.stringify(exported)));
    expect(imported.settings.targetLanguage).toBe('en-US');
    expect(imported.settings.engines).toEqual({
      selection: { provider: 'anthropic', model: 'claude-opus-5' },
      fullPage: { provider: 'google' },
      subtitle: { provider: 'microsoft' },
    });
    expect(imported.providers.anthropic.model).toBe('claude-opus-5');
    expect(imported.providers.anthropic.apiKey).toBe('sk-ant');
  });

  it('fills defaults for fields missing from the file', () => {
    const imported = importAppData({
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: 0,
      data: { settings: { targetLanguage: 'fr' } },
    });
    expect(imported.settings.targetLanguage).toBe('fr');
    expect(imported.settings.theme).toBe('auto'); // default filled
    expect(imported.providers.microsoft.enabled).toBe(false);
  });

  it('imports a pre-v0.2.0 file, turning its single api into rows', () => {
    // The old shape goes through the same migration a stored profile of that
    // vintage does, so there is no second code path to keep correct.
    const legacyFile = {
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: 0,
      data: {
        api: {
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-x',
          model: 'deepseek-chat',
          providerType: 'cloud',
          cloudProvider: 'deepseek',
          promptTemplateId: 'builtin-academic', // < v0.1.8 leftover
          savedConfigs: {
            openai: { baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-o', model: 'gpt-4o' },
          },
        },
        settings: { targetLanguage: 'ja', engine: 'llm' },
        promptTemplates: [{ id: 'user-1', name: 'Mine' }],
      },
    };
    const imported = importAppData(legacyFile);
    expect(imported.settings.targetLanguage).toBe('ja');
    expect(imported.providers.deepseek.model).toBe('deepseek-chat');
    expect(imported.providers.deepseek.enabled).toBe(true);
    // The remembered second vendor becomes a row of its own rather than being lost.
    expect(imported.providers.openai.model).toBe('gpt-4o');
    // "the model" resolves to the one it was actually using.
    expect(imported.settings.engines.selection).toEqual({ provider: 'deepseek', model: 'deepseek-chat' });
    expect('api' in imported).toBe(false);
    expect('promptTemplates' in imported).toBe(false);
  });
});

describe('encrypted files', () => {
  async function lockedFile(includeKeys = true): Promise<LockedFile> {
    const data = sample();
    data.providers.local = { ...data.providers.local, baseUrl: 'http://192.0.2.7:8000/v1', model: 'my-model', models: ['my-model'], enabled: true };
    const file = await lockFile(exportAppData(data, 123, CURRENT, includeKeys), 'k7wm2-abcde');
    return JSON.parse(JSON.stringify(file));
  }

  it('gives away no key, server address or model, with or without keys in it', async () => {
    for (const includeKeys of [true, false]) {
      const text = JSON.stringify(await lockedFile(includeKeys));
      for (const secret of ['sk-openai', '192.0.2.7', 'my-model', 'gpt-4o', 'providers']) expect(text).not.toContain(secret);
    }
  });

  it('opens with the password, and only with it', async () => {
    const file = checkImportFile(await lockedFile(), CURRENT) as LockedFile;
    expect(await unlockFile(file, 'wrong')).toBeNull();
    const { data } = readImportFile(await unlockFile(file, 'k7wm2-abcde'), CURRENT);
    expect(data.providers.openai.apiKey).toBe('sk-openai');
    expect(data.providers.local.baseUrl).toBe('http://192.0.2.7:8000/v1');
  });

  it('says at the top that it is encrypted, and is refused as it is', async () => {
    const locked = await lockedFile();
    expect(Object.keys(locked).slice(0, 2)).toEqual(['format', 'encrypted']);
    expect(locked.encrypted).toBe(true);
    expect(() => readImportFile(locked, CURRENT)).toThrow(ImportError);
  });

  it('refuses encrypted data that is not marked as such, rather than read it as empty settings', async () => {
    const locked = await lockedFile();
    for (const encrypted of [false, undefined, 'true']) {
      expect(() => readImportFile({ ...locked, encrypted }, CURRENT)).toThrow(ImportError);
    }
    const broken = { ...locked.data, salt: undefined };
    expect(() => readImportFile({ ...locked, encrypted: false, data: broken }, CURRENT)).toThrow(ImportError);
  });

  it('refuses a damaged or newer file before any password is asked for', async () => {
    const locked = await lockedFile();
    expect(() => checkImportFile({ ...locked, data: { salt: 'x' } }, CURRENT)).toThrow(ImportError);
    expect(() => checkImportFile({ ...locked, appVersion: '9.0.0' }, CURRENT)).toThrow(/newer version/);
  });

  it('reads a file from v0.2.4, which does not say and has its keys readable', () => {
    const old: Record<string, unknown> = { ...exportAppData(sample(), 123, CURRENT, true) };
    delete old.encrypted;
    expect(checkImportFile(old, CURRENT).encrypted).toBeFalsy();
    expect(readImportFile(old, CURRENT).data.providers.openai.apiKey).toBe('sk-openai');
  });
});

describe('versions', () => {
  it('writes the version of the extension that exported the file', () => {
    const file = exportAppData(sample(), 1, '0.2.4');
    expect(file.appVersion).toBe('0.2.4');
    // No format number: v0.2.3 and earlier accept only `version: 1`, so they
    // turn this file away rather than read what they do not know.
    expect('version' in file).toBe(false);
  });

  it('reads a file from v0.2.3 or earlier, which carries no app version', () => {
    const read = readImportFile({ format: EXPORT_FORMAT, version: 1, exportedAt: 5, data: { settings: {} } }, CURRENT);
    expect(read.appVersion).toBeNull();
    expect(read.exportedAt).toBe(5);
  });

  it('reads a file from this version or an older one', () => {
    for (const v of ['0.2.4', '0.2.3', '0.1.0']) {
      expect(readImportFile({ format: EXPORT_FORMAT, appVersion: v, exportedAt: 1, data: { settings: {} } }, CURRENT).appVersion).toBe(v);
    }
  });

  it('refuses a file from a newer version, and says which', () => {
    const attempt = () => readImportFile({ format: EXPORT_FORMAT, appVersion: '0.2.5', exportedAt: 1, data: {} }, CURRENT);
    expect(attempt).toThrow(ImportError);
    try { attempt(); } catch (e) {
      expect((e as ImportError).code).toBe('newer');
      expect((e as ImportError).fileVersion).toBe('0.2.5');
    }
  });

  it('refuses a version it cannot read', () => {
    expect(() => readImportFile({ format: EXPORT_FORMAT, appVersion: 'banana', data: {} }, CURRENT)).toThrow(ImportError);
  });
});

describe('merging', () => {
  /** What is set up now: a local server only. */
  function current(): AppData {
    const d = createDefaultAppData();
    d.providers.local = {
      baseUrl: 'http://192.168.1.20:8080/v1', apiKey: 'sk-local', model: 'qwen', models: ['qwen'], enabled: true,
    };
    d.settings.targetLanguage = 'zh-CN';
    d.settings.uiLanguage = 'zh-CN';
    return d;
  }

  /** An older export: DeepSeek, a different local server, its own settings, no keys. */
  function fromFile(): AppData {
    const d = sample();
    d.providers.deepseek = {
      baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat', models: ['deepseek-chat'], enabled: true,
    };
    d.providers.openai.apiKey = '';
    d.providers.anthropic.apiKey = '';
    d.providers.local = {
      baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'qwen3', models: ['qwen3'], enabled: true,
    };
    d.settings.uiLanguage = 'en';
    return d;
  }

  it('sorts what the file has set up into new, same and conflicting', () => {
    const cmp = compareProviders(current(), fromFile());
    const status = Object.fromEntries(cmp.map((c) => [c.id, c.status]));
    expect(status.deepseek).toBe('new');
    expect(status.openai).toBe('new');
    expect(status.local).toBe('conflict');
    // Untouched rows in the file are not offered at all.
    expect(status.mistral).toBeUndefined();
  });

  it('calls a row exported without its key the same as the one it came from', () => {
    const now = current();
    const file = structuredClone(now);
    file.providers.local.apiKey = '';
    expect(compareProviders(now, file).find((c) => c.id === 'local')?.status).toBe('same');
  });

  it('brings in new providers and keeps the current one by default', () => {
    const now = current();
    const file = fromFile();
    const merged = mergeAppData(now, file, defaultChoices(compareProviders(now, file)));
    expect(merged.providers.deepseek.model).toBe('deepseek-chat');
    expect(merged.providers.local).toEqual(now.providers.local);
  });

  it("takes the file's row for a conflict when chosen", () => {
    const now = current();
    const file = fromFile();
    const choices = defaultChoices(compareProviders(now, file));
    choices.providers.local = 'file';
    expect(mergeAppData(now, file, choices).providers.local.baseUrl).toBe('http://127.0.0.1:11434/v1');
  });

  it('leaves out a new provider that was unticked', () => {
    const now = current();
    const file = fromFile();
    const choices = defaultChoices(compareProviders(now, file));
    choices.providers.deepseek = 'current';
    expect(mergeAppData(now, file, choices).providers.deepseek.enabled).toBe(false);
  });

  it('brings the other settings over, or not, but never the interface language', () => {
    const now = current();
    const file = fromFile();
    const choices = defaultChoices(compareProviders(now, file));
    const merged = mergeAppData(now, file, choices);
    expect(merged.settings.targetLanguage).toBe('en-US');
    expect(merged.settings.uiLanguage).toBe('zh-CN');
    const kept = mergeAppData(now, file, { ...choices, settings: false });
    expect(kept.settings.targetLanguage).toBe('zh-CN');
  });

  it("keeps a working engine rather than take the file's for a provider not brought in", () => {
    const now = current();
    now.settings.engines = { selection: { provider: 'local', model: 'qwen' }, fullPage: null, subtitle: null };
    const file = fromFile();
    file.settings.engines = {
      selection: { provider: 'openai', model: 'gpt-4o' },
      fullPage: { provider: 'deepseek', model: 'deepseek-chat' },
      subtitle: { provider: 'local', model: 'qwen3' },
    };
    const choices = defaultChoices(compareProviders(now, file));
    choices.providers.openai = 'current'; // left out
    const merged = mergeAppData(now, file, choices);
    // OpenAI was not brought in: selection keeps the engine it had.
    expect(merged.settings.engines.selection).toEqual({ provider: 'local', model: 'qwen' });
    // DeepSeek was: full-page takes the file's choice.
    expect(merged.settings.engines.fullPage).toEqual({ provider: 'deepseek', model: 'deepseek-chat' });
    // The kept local row has no qwen3: subtitles keep what they had (nothing).
    expect(merged.settings.engines.subtitle).toBeNull();
  });

  it('carries update checks switched off over to a new installation', () => {
    const old = createDefaultAppData();
    old.settings.checkUpdates = false;
    const file = readImportFile(JSON.parse(JSON.stringify(exportAppData(old, 123, '0.2.5'))), '0.3.0').data;
    const fresh = createDefaultAppData();
    expect(replaceAppData(fresh, file).settings.checkUpdates).toBe(false);
    const choices = defaultChoices(compareProviders(fresh, file));
    expect(mergeAppData(fresh, file, choices).settings.checkUpdates).toBe(false);
    expect(mergeAppData(fresh, file, { ...choices, settings: false }).settings.checkUpdates).toBe(true);
  });

  it('never switches update checks back on', () => {
    const now = current();
    now.settings.checkUpdates = false;
    const exported = JSON.parse(JSON.stringify(exportAppData(createDefaultAppData(), 123, '0.2.4')));
    delete exported.data.settings.checkUpdates; // as a file from before the setting
    const file = readImportFile(exported, '0.2.5').data;
    expect(mergeAppData(now, file, defaultChoices(compareProviders(now, file))).settings.checkUpdates).toBe(false);
    expect(replaceAppData(now, file).settings.checkUpdates).toBe(false);
  });

  it('keeps the current key when the file has none for the same server', () => {
    const now = current();
    const file = fromFile();
    file.providers.local = { ...now.providers.local, apiKey: '', model: 'other', models: ['other'] };
    const choices = defaultChoices(compareProviders(now, file));
    choices.providers.local = 'file';
    const merged = mergeAppData(now, file, choices);
    expect(merged.providers.local.model).toBe('other');
    expect(merged.providers.local.apiKey).toBe('sk-local');
  });

  it('replaces everything but the interface language and the keys the file lacks', () => {
    const now = current();
    const file = fromFile();
    file.providers.local = { ...now.providers.local, apiKey: '' };
    const replaced = replaceAppData(now, file);
    expect(replaced.settings.targetLanguage).toBe('en-US');
    expect(replaced.settings.uiLanguage).toBe('zh-CN');
    expect(replaced.providers.deepseek.model).toBe('deepseek-chat');
    expect(replaced.providers.local.apiKey).toBe('sk-local');
  });

  it('lists the providers left without a key they need', () => {
    const now = current();
    const file = fromFile();
    const merged = mergeAppData(now, file, defaultChoices(compareProviders(now, file)));
    const missing = providersNeedingKey(merged);
    expect(missing).toEqual(expect.arrayContaining(['deepseek', 'openai', 'anthropic']));
    // A local server may run without a key.
    expect(missing).not.toContain('local');
  });
});
