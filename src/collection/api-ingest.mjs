import { createHash } from 'node:crypto';
import { assertDataset } from './riot-dataset.mjs';
import { canonicalMatchId, inspectMatchSnapshot } from './riot-match-data.mjs';
import { PLATFORM_ROUTING } from '../integrations/riot-api.mjs';

function inspectSnapshot(match) {
  const { identity, violation } = inspectMatchSnapshot(match);
  return { violation, fingerprint: createHash('sha256').update(identity).digest('hex') };
}

export function snapshotFingerprint(match) {
  return inspectSnapshot(match).fingerprint;
}

export function createMatchBatches(dataset, { maxMatches = 100, maxBytes = 2 * 1024 * 1024, maxSingleBytes = 8 * 1024 * 1024, onOversize } = {}) {
  if (!Number.isInteger(maxMatches) || maxMatches < 1 || maxMatches > 1000 || !Number.isInteger(maxBytes) || maxBytes < 1024
    || !Number.isInteger(maxSingleBytes) || maxSingleBytes < 1) throw new Error('적재 배치 한도가 올바르지 않습니다.');
  const target = Math.min(maxBytes, maxSingleBytes);
  const envelope = { schemaVersion: dataset.schemaVersion, platform: dataset.platform, routing: dataset.routing, matches: [], excludedMatchIds: [] };
  const overhead = Buffer.byteLength(JSON.stringify(envelope));
  const batches = [];
  let matches = [], bytes = overhead;
  for (const match of dataset.matches) {
    const entryBytes = Buffer.byteLength(JSON.stringify(match));
    if (entryBytes + overhead > maxSingleBytes) {
      if (!onOversize) throw new Error('한 경기의 데이터가 서버의 8MiB 적재 한도를 초과합니다. 원본은 유지했습니다.');
      onOversize(match);
      continue;
    }
    if (matches.length && (matches.length >= maxMatches || bytes + 1 + entryBytes > target)) {
      batches.push({ ...envelope, matches }); matches = []; bytes = overhead;
    }
    bytes += entryBytes + (matches.length ? 1 : 0);
    matches.push(match);
  }
  if (matches.length) batches.push({ ...envelope, matches });
  return batches;
}

function rejectionReason(error, count) {
  if (error.status === 409 && error.code === 'SNAPSHOT_CONFLICT') return 'SNAPSHOT_CONFLICT';
  if (error.status === 413) return 'PAYLOAD_TOO_LARGE';
  if (error.status === 400 && error.code === 'INVALID_INPUT') {
    const fields = error.details?.fields;
    if (fields && (!Array.isArray(fields) || fields.some(field => {
      const index = typeof field === 'string' && /^matches\[(\d+)\](?:\.|$)/.exec(field);
      return !index || Number(index[1]) >= count;
    }))) return null;
    return 'INVALID_INPUT';
  }
  return null;
}

export async function ingestMatchBatches(dataset, { send, quarantined = [], onConflict = async () => {}, platform } = {}) {
  // Check the file envelope, exclusions and cross-record invariants before any
  // side effects. A legacy record is inspected separately from the envelope.
  if (!Array.isArray(dataset?.matches)) throw new Error('데이터셋의 경기 목록 형식이 올바르지 않습니다.');
  assertDataset({ ...dataset, matches: [] }, { platform });
  if (!Object.hasOwn(PLATFORM_ROUTING,dataset.platform) || PLATFORM_ROUTING[dataset.platform] !== dataset.routing) throw new Error('데이터셋 플랫폼과 라우팅 조합이 적재 지역과 다릅니다.');
  const seen = new Set(dataset.excludedMatchIds.map(canonicalMatchId));
  const known = new Map(quarantined.map(item => [`${item.platform}/${item.matchId}/${item.fingerprint}`, item]));
  const accepted = [], rejected = [];
  const summary = { inserted: 0, duplicates: 0, quarantined: 0, skippedQuarantined: 0, boards: null, groups: null };
  for (const match of dataset.matches) {
    const { fingerprint, violation } = inspectSnapshot(match);
    if (match.platform !== dataset.platform || match.routing !== dataset.routing) throw new Error('데이터셋에 다른 지역의 경기가 포함됐습니다.');
    const id = canonicalMatchId(match.matchId);
    if (seen.has(id)) throw new Error('경기 ID가 중복되거나 제외 경기와 충돌합니다.');
    seen.add(id);
    const prior = known.get(`${match.platform}/${match.matchId}/${fingerprint}`);
    // collectedAt is deliberately absent from the fingerprint. Re-evaluate a
    // corrected timestamp rather than hiding it behind an old local rejection.
    if (prior && (prior.reason !== 'DTO_LIMIT' || violation)) summary.skippedQuarantined++;
    else if (violation) {
      const oversized = Buffer.byteLength(JSON.stringify({...dataset,matches:[match],excludedMatchIds:[]})) > 8 * 1024 * 1024;
      rejected.push(oversized ? {match,fingerprint,reason:'PAYLOAD_TOO_LARGE'} :
        {match,fingerprint,reason:'DTO_LIMIT',field:violation});
    }
    else accepted.push(match);
  }
  const batches = createMatchBatches({ ...dataset, matches: accepted }, {
    onOversize: match => rejected.push({ match, reason: 'PAYLOAD_TOO_LARGE' }),
  });
  async function quarantine({ match, fingerprint = snapshotFingerprint(match), reason, field }) {
    await onConflict({
      platform: match.platform, matchId: match.matchId, fingerprint,
      reason, ...(field ? { field } : {}), firstSeenAt: new Date().toISOString(),
    });
    summary.quarantined++;
  }
  for (const record of rejected) await quarantine(record);

  async function ingest(batch, unconfirmed) {
    let receipt;
    try {
      receipt = await send(batch);
    } catch (error) {
      const reason = rejectionReason(error, batch.matches.length);
      if (!reason) throw error;
      if (batch.matches.length > 1) {
        const split = Math.floor(batch.matches.length / 2);
        const left = await ingest({ ...batch, matches: batch.matches.slice(0, split) }, unconfirmed);
        const right = await ingest({ ...batch, matches: batch.matches.slice(split) }, unconfirmed);
        return left || right;
      }
      const record = { match: batch.matches[0], reason };
      if ((reason === 'INVALID_INPUT' && !error.details?.fields?.length)
        || (reason === 'PAYLOAD_TOO_LARGE' && error.code !== reason)) unconfirmed.push({ ...record, error });
      else await quarantine(record);
      return false;
    }
    if (!Number.isSafeInteger(receipt?.inserted) || receipt.inserted < 0 || !Number.isSafeInteger(receipt.duplicates)
      || receipt.duplicates < 0 || receipt.inserted + receipt.duplicates !== batch.matches.length) {
      throw new Error('서버의 경기 적재 결과가 요청 건수와 일치하지 않습니다.');
    }
    summary.inserted += receipt.inserted;
    summary.duplicates += receipt.duplicates;
    summary.boards = receipt.boards; summary.groups = receipt.groups;
    return true;
  }
  for (const batch of batches) {
    // An unscoped INVALID_INPUT or a proxy 413 might affect the whole request.
    // Only a successful sibling from this same batch establishes a bad record.
    const unconfirmed = [];
    const succeeded = await ingest(batch, unconfirmed);
    if (unconfirmed.length && !succeeded) throw unconfirmed[0].error;
    for (const record of unconfirmed) await quarantine(record);
  }
  return summary;
}
