// CC0, EUW Set 4. Process the pinned CSV in memory: the local training file
// contains groups of anonymous integer rosters, never account or game IDs.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';
import assert from 'node:assert/strict';

const url = 'https://www.kaggle.com/api/v1/datasets/download/mariuszmackowski/teamfight-tactics-fates-challenger-euw-rank-games';
const digest = 'df73994ce6172fd810846c92b66c099db488b5af12b27521a6e63fff18882f4e';
const prior = new Set(['10.19','10.2','10.21','10.22','10.23','10.24']);
const accounts = new Map(), champions = new Map(), matches = new Map();

// Only this archive's first deflated member, no paths or executable contents.
async function* compressed(source) {
  let header = Buffer.alloc(0);
  for await (const chunk of source) {
    if (!header) { yield chunk; continue; }
    header = Buffer.concat([header,chunk]);
    if (header.length < 83) continue;
    assert(header.readUInt32LE() === 0x04034b50 && header.readUInt16LE(8) === 8 &&
      header.toString('ascii',30,63) === 'TFT_set4_euw_challanger_games.csv' &&
      header.readUInt16LE(26) === 33 && header.readUInt16LE(28) === 20);
    yield header.subarray(83);
    header = null;
  }
}

function observe(line) {
  const [patch, game, player, place] = line.split(',',4);
  const rank = Number(place);
  assert(game && player && Number.isInteger(rank) && rank >= 1 && rank <= 8);
  if (!accounts.has(player)) accounts.set(player,{count:0,sum:0});
  const account = accounts.get(player);
  if (prior.has(patch)) {
    account.count++;
    account.sum += rank;
    return;
  }
  assert(patch === '10.25' || patch === '11.1');
  if (rank > 4) return;
  const roster = [...line.matchAll(/'([^']+)': \{'items':/g)].map(([,id])=>{
    if (!champions.has(id)) champions.set(id,champions.size);
    return champions.get(id);
  });
  assert(roster.length === line.split("'stars':").length-1);
  if (roster.length < 6 || roster.length > 10 || new Set(roster).size !== roster.length) return;
  if (!matches.has(game)) matches.set(game,[]);
  matches.get(game).push({account, roster, patch});
}

const response = await fetch(url,{signal:AbortSignal.timeout(150_000)});
if (!response.ok) throw new Error(`공개 학습 자료 요청 실패 (${response.status})`);
const hash = createHash('sha256');
await pipeline(response.body, compressed, createInflateRaw(), async stream=>{
  let bytes = 0, lines = 0;
  stream.on('data',chunk=>{
    bytes += chunk.length;
    if (bytes > 452_556_472) stream.destroy(new Error('학습 파일 크기가 바뀌었습니다.'));
    hash.update(chunk);
  });
  for await (const line of createInterface({input:stream,crlfDelay:Infinity})) if (lines++) observe(line);
  assert.equal(lines,748929);
});
assert.equal(hash.digest('hex'),digest,'검수한 원문과 다릅니다.');
const qualified = new Set();
const groups = [], future = [];
for (const rows of matches.values()) {
  assert(rows.every(row=>row.patch===rows[0].patch));
  const group = [];
  for (const {account,roster,patch} of rows) {
    if (account.count < 50 || account.sum > 4 * account.count) continue;
    if (patch==='10.25') qualified.add(account);
    group.push(roster);
  }
  if (group.length) (rows[0].patch==='10.25'?groups:future).push(group);
}
const data = JSON.stringify({players:qualified.size,groups,future});
await mkdir('.data/learning',{recursive:true});
await writeFile('.data/learning/euw-10.25.json',data,{mode:0o600});
console.log({players:qualified.size,matches:groups.length,boards:groups.flat().length,units:champions.size,futureGames:future.length,
  sha256:createHash('sha256').update(data).digest('hex')});
