import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { loadDataset, saveDatasetAtomic, writeJsonAtomic } from './riot-dataset.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The caller holds the platform's collection.lock. The journal only contains
// the normalized delta and the anonymous groups, never a raw provider response.
export async function saveCollection(paths,previous,{dataset,learningGroups}) {
  if (!learningGroups.length) return saveDatasetAtomic(paths.matches,dataset);
  const batch={
    id:randomUUID(), datasetHash:hash(dataset),
    matches:dataset.matches.slice(previous.matches.length),
    excluded:dataset.excludedMatchIds.slice(previous.excludedMatchIds.length),
    learning:{schemaVersion:1,platform:dataset.platform,cohort:'challenger_at_collection',groups:learningGroups},
  };
  await writeJsonAtomic(paths.pending,{batch,checksum:hash(batch)});
  await saveDatasetAtomic(paths.matches,dataset);
  await publish(paths,batch);
}

async function publish(paths,batch) {
  await mkdir(paths.learning,{recursive:true,mode:0o700});
  const output=join(paths.learning,`${batch.id}.json`);
  let existing;
  try { existing=await readFile(output,'utf8'); }
  catch(error) { if (error.code!=='ENOENT') throw error; }
  if (existing===undefined) await writeJsonAtomic(output,batch.learning);
  else if (hash(JSON.parse(existing))!==hash(batch.learning)) throw new Error('학습 자료가 달라 복구를 중단합니다.');
  await unlink(paths.pending);
}

// Recover before fetching more matches, including runs without --learning.
// A crash on either side of the dataset rename is safe. A repeated publish
// uses the original batch UUID so retries cannot count the same boards twice.
export async function recoverCollection(paths,scope) {
  const dataset=await loadDataset(paths.matches,scope);
  let text;
  try { text=await readFile(paths.pending,'utf8'); }
  catch(error) { if (error.code==='ENOENT') return dataset; throw error; }
  const {batch,checksum}=JSON.parse(text);
  if (!batch || hash(batch)!==checksum || typeof batch.id!=='string' || !/^[0-9a-f-]{36}$/.test(batch.id) ||
      batch.learning?.platform!==dataset.platform) throw new Error('학습 자료 복구 기록을 확인하세요.');
  if (hash(dataset)!==batch.datasetHash) {
    dataset.matches=dataset.matches.concat(batch.matches);
    dataset.excludedMatchIds=dataset.excludedMatchIds.concat(batch.excluded);
    if (hash(dataset)!==batch.datasetHash) throw new Error('다른 수집본에 학습 자료를 복구할 수 없습니다.');
    await saveDatasetAtomic(paths.matches,dataset);
  }
  await publish(paths,batch);
  return dataset;
}
