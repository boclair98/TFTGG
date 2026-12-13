'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { DEFAULT_API_BASE_URL, validateApiBaseUrl } = require('./bridge-policy.cjs');

const validToken = (value) => typeof value === 'string' && /^[A-Za-z0-9._~-]{16,1024}$/u.test(value);

class WorkspaceCredentialError extends Error {
  constructor() {
    super('기기에 저장된 작업공간 인증 정보를 읽지 못했어요. 기존 파일을 보존했습니다. 이 기기에서 다시 시도해 주세요.');
  }
}

async function atomicWrite(filename, data) {
  await fs.mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, data, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, filename);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

class SettingsStore {
  #filename;
  #settings;
  #queue = Promise.resolve();

  constructor(userDataDirectory, { defaultClientDetectionEnabled = false } = {}) {
    this.#filename = path.join(userDataDirectory, 'settings.json');
    this.#settings = { apiBaseUrl: DEFAULT_API_BASE_URL, clientDetectionEnabled: defaultClientDetectionEnabled };
  }

  async load() {
    try {
      const stat = await fs.stat(this.#filename);
      if (stat.size > 16_384) return this.get();
      const stored = JSON.parse(await fs.readFile(this.#filename, 'utf8'));
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return this.get();
      if (typeof stored.clientDetectionEnabled === 'boolean') this.#settings.clientDetectionEnabled = stored.clientDetectionEnabled;
      if (stored.apiBaseUrl !== undefined) this.#settings.apiBaseUrl = validateApiBaseUrl(stored.apiBaseUrl);
    } catch { /* Missing or invalid configuration uses the honest local default. */ }
    return this.get();
  }

  get() { return { ...this.#settings }; }

  set(input) {
    const base = input?.apiBaseUrl === undefined ? undefined : validateApiBaseUrl(input.apiBaseUrl);
    if (input?.clientDetectionEnabled !== undefined && typeof input.clientDetectionEnabled !== 'boolean') throw new Error('클라이언트 실행 확인 설정이 올바르지 않습니다.');
    const detectionEnabled = input?.clientDetectionEnabled;
    if (base === undefined && detectionEnabled === undefined) throw new Error('저장할 설정을 확인해 주세요.');
    const operation = this.#queue.then(async () => {
      const next = { apiBaseUrl: base ?? this.#settings.apiBaseUrl, clientDetectionEnabled: detectionEnabled ?? this.#settings.clientDetectionEnabled };
      await atomicWrite(this.#filename, JSON.stringify(next, null, 2));
      this.#settings = next;
    });
    this.#queue = operation.catch(() => undefined);
    return operation;
  }
}

class EncryptedTokenStore {
  #directory;
  #legacyFilename;
  #safeStorage;

  constructor(userDataDirectory, safeStorage) {
    this.#directory = path.join(userDataDirectory, 'workspace-tokens');
    this.#legacyFilename = path.join(userDataDirectory, 'workspace-token.enc.json');
    this.#safeStorage = safeStorage;
  }

  async canPersist() {
    try {
      // Never opt into safeStorage's plaintext fallback.
      if (process.platform === 'linux' && this.#safeStorage.getSelectedStorageBackend?.() === 'basic_text') return false;
      return await this.#safeStorage.isAsyncEncryptionAvailable() === true;
    } catch { return false; }
  }

  #filename(apiBaseUrl) { return path.join(this.#directory, `${createHash('sha256').update(apiBaseUrl).digest('hex')}.enc.json`); }

  async load(apiBaseUrl) {
    const base = validateApiBaseUrl(apiBaseUrl);
    try {
      let filename = this.#filename(base);
      let legacy = false;
      let stat;
      try { stat = await fs.stat(filename); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        legacy = true;
        filename = this.#legacyFilename;
        stat = await fs.stat(filename);
      }
      if (stat.size > 32_768) throw new WorkspaceCredentialError();
      const stored = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (legacy && stored.version === 1 && validateApiBaseUrl(stored.apiBaseUrl) !== base) return null;
      if (stored.version !== (legacy ? 1 : 2) || stored.apiBaseUrl !== base
          || typeof stored.ciphertext !== 'string' || !/^[A-Za-z0-9+/]+=*$/u.test(stored.ciphertext)
          || !await this.canPersist()) throw new WorkspaceCredentialError();
      const decrypted = await this.#safeStorage.decryptStringAsync(Buffer.from(stored.ciphertext, 'base64'));
      if (!validToken(decrypted.result)) throw new WorkspaceCredentialError();
      if (decrypted.shouldReEncrypt || legacy) await this.save(base, decrypted.result);
      return decrypted.result;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new WorkspaceCredentialError();
    }
  }

  async save(apiBaseUrl, token) {
    if (!validToken(token) || !await this.canPersist()) return false;
    try {
      const ciphertext = await this.#safeStorage.encryptStringAsync(token);
      if (!Buffer.isBuffer(ciphertext) || ciphertext.length === 0) return false;
      apiBaseUrl = validateApiBaseUrl(apiBaseUrl);
      await atomicWrite(this.#filename(apiBaseUrl), JSON.stringify({
        version: 2, apiBaseUrl, ciphertext: ciphertext.toString('base64'),
      }));
      return true;
    } catch { return false; }
  }
}

module.exports = { SettingsStore, EncryptedTokenStore, WorkspaceCredentialError, validToken, atomicWrite };
