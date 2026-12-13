import { createHash } from 'node:crypto';
import { matchSnapshotIdentity } from './riot-match-data.mjs';

export function snapshotFingerprint(match) {
  return createHash('sha256').update(matchSnapshotIdentity(match)).digest('hex');
}

export function createMatchBatches(dataset, { maxMatches = 100, maxBytes = 2 * 1024 * 1024, maxSingleBytes = 8 * 1024 * 1024 } = {}) {
  if (!Number.isInteger(maxMatches) || maxMatches < 1 || maxMatches > 1000 || !Number.isInteger(maxBytes) || maxBytes < 1024) throw new Error('적재 배치 한도가 올바르지 않습니다.');
  const envelope = { schemaVersion: dataset.schemaVersion, platform: dataset.platform, routing: dataset.routing, matches: [], excludedMatchIds: [] };
  const overhead = Buffer.byteLength(JSON.stringify(envelope));
  const batches = [];
  let matches = [], bytes = overhead;
  for (const match of dataset.matches) {
    const entryBytes = Buffer.byteLength(JSON.stringify(match)) + 1;
    if (entryBytes + overhead > maxSingleBytes) throw new Error('한 경기의 데이터가 서버의 8MiB 적재 한도를 초과합니다. 원본은 유지했습니다.');
    if (matches.length && (matches.length >= maxMatches || bytes + entryBytes > maxBytes)) {
      batches.push({ ...envelope, matches }); matches = []; bytes = overhead;
    }
    if (entryBytes + overhead > maxBytes) {
      batches.push({ ...envelope, matches: [match] });
      continue;
    }
    matches.push(match); bytes += entryBytes;
  }
  if (matches.length) batches.push({ ...envelope, matches });
  return batches;
}

// A conflicting stored snapshot never overwrites the database or blocks unrelated new matches.
export async function ingestMatchBatches(dataset, { send, quarantined = [], onConflict = async () => {} }) {
  const known = new Set(quarantined.map(item => `${item.platform}/${item.matchId}/${item.fingerprint}`));
  const accepted = [];
  let skippedQuarantined = 0;
  for (const match of dataset.matches) {
    const key = `${match.platform}/${match.matchId}/${snapshotFingerprint(match)}`;
    if (known.has(key)) skippedQuarantined++;
    else accepted.push(match);
  }
  const summary = { inserted: 0, duplicates: 0, quarantined: 0, skippedQuarantined, boards: null, groups: null };
  async function ingest(batch) {
    try {
      const receipt = await send(batch);
      summary.inserted += receipt.inserted;
      summary.duplicates += receipt.duplicates;
      summary.boards = receipt.boards; summary.groups = receipt.groups;
    } catch (error) {
      const snapshotConflict = error.status === 409 && error.code === 'SNAPSHOT_CONFLICT';
      if (!snapshotConflict && error.status !== 413) throw error;
      if (batch.matches.length > 1) {
        const split = Math.floor(batch.matches.length / 2);
        await ingest({ ...batch, matches: batch.matches.slice(0, split) });
        await ingest({ ...batch, matches: batch.matches.slice(split) });
      } else if (snapshotConflict) {
        const match = batch.matches[0];
        await onConflict({ platform: match.platform, matchId: match.matchId, fingerprint: snapshotFingerprint(match), firstSeenAt: new Date().toISOString() });
        summary.quarantined++;
      } else throw new Error('한 경기의 데이터가 서버 요청 한도를 초과합니다. 원본은 유지했습니다.');
    }
  }
  for (const batch of createMatchBatches({ ...dataset, matches: accepted })) await ingest(batch);
  return summary;
}
