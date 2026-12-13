'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { validateApiBaseUrl, sanitizeGuideDeck, BridgePolicyError } = require('./bridge-policy.cjs');
const { atomicWrite } = require('./storage.cjs');
const { sanitizePlannerCode } = require('./auto-guide.cjs');

class EncryptedDraftStore {
  #directory; #safeStorage; #available; #guide; #memory = new Map(); #blocked = new Set(); #queue = Promise.resolve();
  constructor(directory, safeStorage, available, { guide = false } = {}) {
    this.#directory = path.join(directory, guide ? 'pinned-guides' : 'drafts');
    this.#safeStorage = safeStorage;
    this.#available = available;
    this.#guide = guide;
  }
  #filename(base) { return path.join(this.#directory, `${createHash('sha256').update(base).digest('hex')}.enc.json`); }
  #enqueue(action) {
    const operation = this.#queue.then(action);
    this.#queue = operation.catch(() => undefined);
    return operation;
  }
  #snapshotContent(input) {
    const deck = sanitizeGuideDeck(input.deck);
    if (!this.#guide) return { deck };
    const plannerCode = sanitizePlannerCode(input.plannerCode);
    if (plannerCode === undefined) throw new BridgePolicyError('팀 플래너에서 복사한 한 줄 코드를 확인해 주세요.');
    if (!deck.name.trim() || !deck.units.length) throw new BridgePolicyError('공략을 지정하려면 덱 이름과 기물이 필요해요.');
    return { deck, plannerCode };
  }
  save(apiBaseUrl, input) {
    const base = validateApiBaseUrl(apiBaseUrl);
    const keys = this.#guide ? ['deck', 'plannerCode'] : ['deck'];
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== keys.length
        || keys.some(key => !Object.hasOwn(input, key))) throw new BridgePolicyError();
    const content = this.#snapshotContent(input);
    return this.#enqueue(async () => {
      if (this.#blocked.has(base)) throw new BridgePolicyError(this.#guide
        ? '기존 공략을 읽을 수 없어요. 지정 해제 후 새 공략을 지정해 주세요.'
        : '원본 초안을 읽지 못해 자동 보관을 멈췄습니다. 초안을 버린 뒤 다시 시도해 주세요.');
      const snapshot = { ...content, savedAt: new Date().toISOString(), persisted: false };
      if (await this.#available()) {
        const encrypted = await this.#safeStorage.encryptStringAsync(JSON.stringify({ version: 1, apiBaseUrl: base, ...content, savedAt: snapshot.savedAt }));
        if (!Buffer.isBuffer(encrypted) || encrypted.length === 0) throw new Error('초안을 암호화하지 못했습니다.');
        await atomicWrite(this.#filename(base), JSON.stringify({ version: 1, ciphertext: encrypted.toString('base64') }));
        snapshot.persisted = true;
      }
      this.#memory.set(base, snapshot);
      return { savedAt: snapshot.savedAt, persisted: snapshot.persisted };
    });
  }
  load(apiBaseUrl) {
    const base = validateApiBaseUrl(apiBaseUrl);
    return this.#enqueue(async () => {
      if (this.#memory.has(base)) return structuredClone(this.#memory.get(base));
      try {
        const filename = this.#filename(base);
        if ((await fs.stat(filename)).size > 3 * 1024 * 1024) throw new Error('INVALID_DRAFT');
        if (!await this.#available()) throw new Error('ENCRYPTION_UNAVAILABLE');
        const envelope = JSON.parse(await fs.readFile(filename, 'utf8'));
        if (envelope.version !== 1 || typeof envelope.ciphertext !== 'string' || !/^[A-Za-z0-9+/]+=*$/u.test(envelope.ciphertext)) throw new Error('INVALID_DRAFT');
        const plaintext = await this.#safeStorage.decryptStringAsync(Buffer.from(envelope.ciphertext, 'base64'));
        if (Buffer.byteLength(plaintext.result, 'utf8') > 2 * 1024 * 1024) throw new Error('INVALID_DRAFT');
        const payload = JSON.parse(plaintext.result);
        if (payload.version !== 1 || payload.apiBaseUrl !== base || typeof payload.savedAt !== 'string' || !Number.isFinite(Date.parse(payload.savedAt))) throw new Error('INVALID_DRAFT');
        const snapshot = { ...this.#snapshotContent(payload), savedAt: payload.savedAt, persisted: true };
        if (plaintext.shouldReEncrypt) {
          const encrypted = await this.#safeStorage.encryptStringAsync(plaintext.result);
          await atomicWrite(filename, JSON.stringify({ version: 1, ciphertext: encrypted.toString('base64') }));
        }
        this.#memory.set(base, snapshot);
        return structuredClone(snapshot);
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        this.#blocked.add(base);
        throw new BridgePolicyError(this.#guide
          ? '지정된 공략을 읽지 못했어요. 원본은 보존했습니다. 지정 해제 후 다시 지정할 수 있어요.'
          : '저장된 초안을 읽지 못했어요. 원본은 보존했습니다. 초안을 버리기 전에는 자동 보관을 다시 시작하지 않습니다.');
      }
    });
  }
  clear(apiBaseUrl) {
    const base = validateApiBaseUrl(apiBaseUrl);
    return this.#enqueue(async () => {
      await fs.rm(this.#filename(base), { force: true });
      this.#memory.delete(base);
      this.#blocked.delete(base);
    });
  }
}
module.exports = { EncryptedDraftStore };
