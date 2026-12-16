import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildGuideLibrary } from '../scripts/build-guide-library.mjs';

// Invented build and boards, served only by a fetch mock and a temporary dataset.
const gameVersion='Version 16.24.123.4567 (Dec  1 2026/07:53:21) [PUBLIC] <Releases/16.24>';
const scope={platform:'kr',queueId:1100,setNumber:19,gameVersion,gameType:'standard'};
const ids={
  unit:'802bafe2d530a570e85e6070c3526714e3da7fc0092c14edcda319d0235d18a9',
  other:'15cbfb0cd381f47d4e80ccb08bd3a68d267d35671d13247eefe8b15a408488d8',
};
const firstPlayedAt='2026-12-08T01:00:00Z';
const lastPlayedAt='2026-12-09T01:00:00Z';
const later='2026-12-09T05:00:00Z';

function match(index,at,characterId='unit') {
  return {...scope,matchId:`KR_${index}`,routing:'asia',playedAt:new Date(at).toISOString(),gameCreatedAt:null,
    collectedAt:'2026-12-09T23:00:00.000Z',providerEndOfGameResult:'GameComplete',
    participants:Array.from({length:8},(_,slot)=>({slot,placement:slot+1,units:slot?[]:[
      {characterId,starLevel:2,itemNames:['gear','gear'],itemIds:null},
    ]}))};
}

function insights(characterId='unit',sampleBoards=2,period={firstPlayedAt,lastPlayedAt}) {
  const composition={...scope,id:ids[characterId],unitIds:[characterId],sampleBoards,averagePlacement:1,top4Rate:1,winRate:1};
  return {composition,observationPeriod:period,observedBoards:sampleBoards,detailCoverage:{status:'complete',missingBoards:0},
    placements:[{placement:1,boards:sampleBoards}],units:[{characterId,sampleInstances:sampleBoards,
      starLevels:[{starLevel:2,instances:sampleBoards}],equipment:{knownInstances:sampleBoards,
        items:[{idType:'name',itemId:'gear',instances:sampleBoards,occurrences:2*sampleBoards}]}}]};
}

async function fixture(t) {
  const directory=await mkdtemp(join(tmpdir(),'tftgg-guide-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const output=join(directory,'guide.json');
  const datasetPath=join(directory,'matches.json');
  const matches=[match(1,firstPlayedAt),match(2,lastPlayedAt)];
  const save=()=>writeFile(datasetPath,JSON.stringify({schemaVersion:1,platform:'kr',routing:'asia',matches,excludedMatchIds:[]}));
  await save();
  const catalog={releaseId:'tft-set-19-16.24.1-ko_KR',setNumber:19,bundleVersion:'16.24.1',locale:'ko_KR',
    source:'Riot Data Dragon',champions:Object.keys(ids).map(id=>({id,name:id,cost:1,imageUrl:null})),
    items:[{id:'gear',name:'gear',imageUrl:null}]};
  const summary={lastIngestedAt:'2026-12-10T00:00:00Z',boards:2,groups:1,matches:2};
  const detail=insights();
  const row=detail.composition;
  const api={rows:[row],details:new Map([[row.id,detail]]),requested:[]};
  t.mock.method(globalThis,'fetch',async url=>{
    const {pathname,searchParams}=new URL(url);
    if (pathname.endsWith('/catalog')) return Response.json(catalog);
    if (pathname.endsWith('/insights')) {
      const id=pathname.split('/').at(-2);
      api.requested.push(id);
      await api.onInsight?.();
      assert(api.details.has(id),'unexpected detail request');
      return Response.json(api.details.get(id));
    }
    assert.equal(pathname,'/api/v1/compositions');
    const page=Number(searchParams.get('page')), size=Number(searchParams.get('size'));
    return Response.json({items:api.rows.slice(page*size,(page+1)*size),page,size,totalPages:Math.ceil(api.rows.length/size),
      totalElements:api.rows.length,dataSummary:summary});
  });
  const build=options=>buildGuideLibrary({apiBaseUrl:'https://guide.invalid',output,datasetPath,gameVersion,...options});
  return {output,catalog,row,detail,summary,matches,save,api,build};
}

async function addLaterDeck({api,matches,summary,save}) {
  const other=insights('other',1,{firstPlayedAt:later,lastPlayedAt:later});
  api.rows.push(other.composition);
  api.details.set(ids.other,other);
  matches.push(match(3,later,'other'));
  summary.matches++;
  summary.boards++;
  summary.groups++;
  await save();
}

test('guide refresh skips stale data and preserves the last complete snapshot on failure',async t=>{
  const {output,summary,row,detail,matches,save,build}=await fixture(t);
  const refresh=()=>build({refresh:true});
  assert.equal(await refresh(),true);
  assert.equal(await refresh(),false);
  summary.lastIngestedAt='2026-12-10T12:00:00Z';
  row.sampleBoards=summary.boards=detail.placements[0].boards=3;
  detail.observedBoards=summary.matches=3;
  detail.units=insights('unit',3).units;
  matches.push(match(3,'2026-12-08T12:00:00Z'));
  await save();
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

test('only the pinned build and game type contribute to the guide and its observation period across pages',async t=>{
  const f=await fixture(t);
  await addLaterDeck(f);
  const {api,summary,row,matches,save,output,build}=f;
  const outside=[{gameVersion:gameVersion.replace('4567','4568')},{gameType:'pairs'},{platform:'jp1'},
    {queueId:1090},{setNumber:18},{gameVersion:'unknown'},{gameVersion:undefined},{gameType:undefined}];
  api.rows.unshift(...Array.from({length:100},(_,i)=>({...row,...outside[i%outside.length],
    id:i.toString(16).padStart(64,'0'),sampleBoards:10})));
  summary.groups+=100;
  summary.boards+=1000;
  summary.matches+=1000;
  matches.push({...match(4,'2026-12-09T20:00:00Z'),...outside[0]},{...match(5,'2026-12-07T00:00:00Z'),...outside[1]});
  await save();
  assert.equal(await build(),true);
  const text=await readFile(output,'utf8');
  const data=JSON.parse(text);
  assert.deepEqual(api.requested,[ids.unit,ids.other]);
  assert.deepEqual(data.scope,{...scope,routing:'asia'});
  assert.deepEqual(data.decks.map(deck=>deck.observationPeriod),[
    {firstPlayedAt,lastPlayedAt},{firstPlayedAt:later,lastPlayedAt:later},
  ]);
  assert.deepEqual(data.observationPeriod,{firstPlayedAt,lastPlayedAt:later});
  assert.equal(data.asOf,summary.lastIngestedAt);
  assert.deepEqual(data.decks[0].equipment,[{champion:'unit',item:'gear',count:2}]);
  assert.doesNotMatch(text,/KR_\d|matchId|participants|pairs|4568/);
  summary.lastIngestedAt='2026-12-11T00:00:00Z';
  summary.boards++;
  api.rows[0].sampleBoards++;
  assert.equal(await build({refresh:true,gameVersion:null}),false);
  assert.equal(await readFile(output,'utf8'),text);
  api.requested.length=0;
  assert.equal(await build({refresh:true}),false);
  assert.deepEqual(api.requested,[]);
  // Never apply an old verification checkpoint to a different snapshot.
  await writeFile(output,text+'\n');
  assert.equal(await build({refresh:true}),false);
  assert.deepEqual(api.requested,[ids.unit,ids.other]);
  summary.lastIngestedAt='2026-12-11T00:01:00Z';
  api.requested.length=0;
  assert.equal(await build(),false);
  assert.deepEqual(api.requested,[ids.unit,ids.other]);
});

test('an unreviewed build, synthetic source or server-only data cannot create a guide',async t=>{
  const {row,catalog,output,build}=await fixture(t);
  for (const version of [null,'','unknown','synthetic-build','16.24.1','16.24.123.4567 TEST',gameVersion.replace('PUBLIC','TEST')]) {
    await assert.rejects(build({gameVersion:version}),/TFTGG_GUIDE_GAME_VERSION/);
  }
  catalog.source='synthetic-test-fixture';
  await assert.rejects(build(),/출처/);
  catalog.source='Riot Data Dragon';
  row.gameVersion='synthetic-build';
  await assert.rejects(build(),/지정한 빌드/);
  row.gameVersion=gameVersion;
  await assert.rejects(build({datasetPath:output+'.missing'}),/로컬 수집본/);
  row.id='a'.repeat(64);
  await assert.rejects(build(),/로컬 수집본/);
  await assert.rejects(readFile(output),{code:'ENOENT'});
});

test('period, detail coverage, gear and star observations must match the complete collected boards',async t=>{
  const {detail,output,build}=await fixture(t);
  for (const period of [null,{firstPlayedAt,lastPlayedAt:null},{firstPlayedAt:'2026-02-30T00:00:00Z',lastPlayedAt},
    {firstPlayedAt:later,lastPlayedAt},{firstPlayedAt,lastPlayedAt:'2026-12-10T00:00:00.000001Z'},
    {firstPlayedAt,lastPlayedAt:later}]) {
    detail.observationPeriod=period;
    await assert.rejects(build(),/시각|관측 기간/);
  }
  detail.observationPeriod={firstPlayedAt,lastPlayedAt};
  detail.detailCoverage={status:'partial',missingBoards:1};
  await assert.rejects(build(),/상세 관측/);
  detail.detailCoverage={status:'complete',missingBoards:0};
  detail.observedBoards=1;
  await assert.rejects(build(),/상세 관측/);
  detail.observedBoards=2;
  detail.units[0].equipment.items[0].instances=1;
  await assert.rejects(build(),/장비 관측/);
  detail.units=insights().units;
  detail.units[0].starLevels=[];
  await assert.rejects(build(),/누락/);
  await assert.rejects(readFile(output),{code:'ENOENT'});
});

test('manual runs enforce freshness, catalog, scope and legacy deck retention just like the worker',async t=>{
  const {build,output,summary,catalog,row}=await fixture(t);
  summary.lastIngestedAt='2026-12-10T00:00:00.000002Z';
  assert.equal(await build({refresh:true}),true);
  const before=await readFile(output,'utf8');
  summary.lastIngestedAt='2026-12-10T00:00:00.000001Z';
  assert.equal(await build(),false);
  await assert.rejects(build({gameVersion:gameVersion.replace('4567','4568')}),/다른 범위/);
  summary.lastIngestedAt='2026-12-10T00:00:00.000003Z';
  const item=catalog.items.pop();
  await assert.rejects(build(),/기존 카탈로그/);
  catalog.items.push(item);
  row.sampleBoards=summary.boards=1;
  await assert.rejects(build(),/기존 조합/);
  assert.equal(await readFile(output,'utf8'),before);
  const legacy=JSON.parse(before);
  delete legacy.scope;
  delete legacy.observationPeriod;
  delete legacy.decks[0].observationPeriod;
  const text=JSON.stringify(legacy);
  await writeFile(output,text);
  await assert.rejects(build({gameVersion:null}),/TFTGG_GUIDE_GAME_VERSION/);
  await assert.rejects(build(),/기존 조합/);
  assert.equal(await readFile(output,'utf8'),text);
  row.sampleBoards=summary.boards=2;
  assert.equal(await build(),true);
  assert.equal(JSON.parse(await readFile(output,'utf8')).scope.gameVersion,gameVersion);
});

test('a newer server watermark and another deck’s later match cannot hide per-deck period regression',async t=>{
  const f=await fixture(t);
  await addLaterDeck(f);
  const {build,output,summary,matches,api,save}=f;
  assert.equal(await build(),true);
  const before=await readFile(output,'utf8');
  summary.lastIngestedAt='2026-12-11T00:00:00Z';
  const middle='2026-12-08T12:00:00Z';
  const more=insights('unit',3,{firstPlayedAt,lastPlayedAt:middle});
  api.rows[0]=more.composition;
  api.details.set(ids.unit,more);
  matches[1]=match(2,middle);
  matches.push(match(4,middle));
  summary.boards++;
  summary.matches++;
  await save();
  await assert.rejects(build(),/기존 조합의 관측 기간/);
  await assert.rejects(build({refresh:true}),/기존 조합의 관측 기간/);
  more.observationPeriod={firstPlayedAt:middle,lastPlayedAt};
  matches[0]=match(1,lastPlayedAt);
  await save();
  await assert.rejects(build(),/기존 조합의 관측 기간/);
  assert.equal(await readFile(output,'utf8'),before);
});

test('a concurrent change to the server or output aborts publication',async t=>{
  const {api,summary,output,build}=await fixture(t);
  api.onInsight=()=>{ summary.lastIngestedAt='2026-12-11T00:00:00Z'; };
  await assert.rejects(build());
  await assert.rejects(readFile(output),{code:'ENOENT'});
  api.onInsight=()=>writeFile(output,'another writer');
  await assert.rejects(build(),/생성 중/);
  assert.equal(await readFile(output,'utf8'),'another writer');
});

test('guide publication recovers a dead writer but never takes a live writer’s claim', async t=>{
  const {output,build}=await fixture(t);
  const lock=output+'.publishing';
  await writeFile(output+'.tmp','old interrupted draft');
  await mkdir(lock);
  const live=join(lock,`${process.pid}-${randomUUID()}.tmp`);
  await writeFile(live,'still working');
  await assert.rejects(build());
  assert.equal(await readFile(live,'utf8'),'still working');
  await assert.rejects(readFile(output),{code:'ENOENT'});
  await rm(live);
  const child=spawnSync(process.execPath,['-e','process.exit(0)']);
  assert.equal(child.status,0);
  await writeFile(join(lock,`${child.pid}-${randomUUID()}.tmp`),'interrupted');
  assert.equal(await build(),true);
  assert.equal(JSON.parse(await readFile(output,'utf8')).decks[0].sampleBoards,2);
  assert.equal(await readFile(output+'.tmp','utf8'),'old interrupted draft');
  await assert.rejects(readFile(lock),{code:'ENOENT'});
});
