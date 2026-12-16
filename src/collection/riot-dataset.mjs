import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalMatchId, inspectStoredMatch } from './riot-match-data.mjs';

const DATASET_FIELDS = ['schemaVersion', 'platform', 'routing', 'matches', 'excludedMatchIds'];

export function assertDataset(dataset, { platform, routing } = {}) {
  if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset)
    || Object.keys(dataset).length !== DATASET_FIELDS.length
    || Object.keys(dataset).some((key) => !DATASET_FIELDS.includes(key))
    || dataset.schemaVersion !== 1) {
    throw new Error('저장 데이터셋 스키마가 올바르지 않습니다. 기존 파일을 덮어쓰지 않습니다.');
  }
  for (const field of ['platform', 'routing']) {
    if (typeof dataset[field] !== 'string' || !dataset[field].trim()) throw new Error('데이터셋 지역 정보가 없습니다.');
  }
  if ((platform !== undefined && dataset.platform !== platform)
    || (routing !== undefined && dataset.routing !== routing)) {
    throw new Error('다른 지역의 데이터셋을 같은 저장 파일에 합칠 수 없습니다.');
  }
  if (!Array.isArray(dataset.matches) || !Array.isArray(dataset.excludedMatchIds)) {
    throw new Error('데이터셋의 경기 목록 형식이 올바르지 않습니다.');
  }
  const matchIds = new Set();
  for (const match of dataset.matches) {
    // Schema-v1 files may contain a legacy snapshot beyond today's upload
    // limits. Keep the original; aggregation and sync exclude it separately.
    inspectStoredMatch(match);
    if (match.platform !== dataset.platform || match.routing !== dataset.routing) {
      throw new Error('데이터셋에 다른 지역의 경기가 포함됐습니다.');
    }
    const id = canonicalMatchId(match.matchId);
    if (matchIds.has(id)) throw new Error('데이터셋의 경기 ID가 중복됐습니다.');
    matchIds.add(id);
  }
  const excluded = new Set();
  for (const id of dataset.excludedMatchIds) {
    if (typeof id !== 'string' || !id.trim() || /[\r\n\u0000]/.test(id)
      || excluded.has(canonicalMatchId(id)) || matchIds.has(canonicalMatchId(id))) {
      throw new Error('제외 경기 ID 목록이 중복되거나 저장 경기와 충돌합니다.');
    }
    excluded.add(canonicalMatchId(id));
  }
  return dataset;
}

export async function loadDataset(filePath, { platform, routing } = {}) {
  let contents;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('기존 데이터셋을 읽을 수 없습니다. 기존 파일을 덮어쓰지 않습니다.');
    return assertDataset({ schemaVersion: 1, platform, routing, matches: [], excludedMatchIds: [] });
  }
  let dataset;
  try { dataset = JSON.parse(contents); }
  catch { throw new Error('기존 데이터셋 JSON을 읽을 수 없습니다. 기존 파일을 덮어쓰지 않습니다.'); }
  return assertDataset(dataset, { platform, routing });
}

export async function saveDatasetAtomic(filePath, dataset) {
  assertDataset(dataset);
  await writeJsonAtomic(filePath,dataset);
}

export async function writeJsonAtomic(filePath, data) {
  const parentDirectory = dirname(filePath);
  await mkdir(parentDirectory, { recursive: true });
  const temporaryPath = join(parentDirectory, `.${basename(filePath)}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await open(temporaryPath, 'wx', 0o600);
    await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporaryPath, filePath);
  } catch {
    throw new Error('데이터셋을 안전하게 저장하지 못했습니다. 기존 파일은 덮어쓰지 않았습니다.');
  } finally {
    await handle?.close().catch(() => {});
    await unlink(temporaryPath).catch((error) => {
      if (error.code !== 'ENOENT') throw new Error('임시 데이터셋 파일 정리가 필요합니다.');
    });
  }
}
