import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildGuideLibrary } from '../scripts/build-guide-library.mjs';

test('guide refresh skips stale data and preserves the last complete snapshot on failure',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'tftgg-guide-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const output=join(directory,'guide.json');
  const catalog={releaseId:'tft-set-19-16.24.1-ko_KR',setNumber:19,champions:[{id:'unit'}],items:[]};
  const row={id:'a'.repeat(64),unitIds:['unit'],platform:'kr',setNumber:19,queueId:1100,
    sampleBoards:2,averagePlacement:1,top4Rate:1,winRate:1};
  const summary={lastIngestedAt:'2026-12-10T00:00:00Z',boards:2};
  const detail={composition:row,placements:[{placement:1,boards:2}],units:[]};
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/catalog')?catalog:
    url.endsWith('/insights')?detail:{items:[row],totalPages:1,totalElements:1,dataSummary:summary}));
  const refresh=()=>buildGuideLibrary({output,refresh:true});
  assert.equal(await refresh(),true);
  assert.equal(await refresh(),false);
  summary.lastIngestedAt='2026-12-10T12:00:00Z';
  row.sampleBoards=summary.boards=detail.placements[0].boards=3;
  assert.equal(await refresh(),true);
  const snapshot=await readFile(output,'utf8');
  assert.equal(JSON.parse(snapshot).decks[0].sampleBoards,3);
  summary.lastIngestedAt='2026-12-11T00:00:00Z';
  detail.placements=[];
  await assert.rejects(refresh);
  row.sampleBoards=summary.boards=1;
  await assert.rejects(refresh,/기존 조합/);
  assert.equal(await readFile(output,'utf8'),snapshot);
});
