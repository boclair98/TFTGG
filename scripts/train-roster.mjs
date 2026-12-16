import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { affinity, features, forward, rosterCounts, topRosters } from '../apps/desktop/src/roster-model.ts';
import { compareCandidates, rosterMatches } from '../apps/desktop/src/roster.ts';

const source = await readFile('.data/learning/euw-10.25.json');
assert.equal(createHash('sha256').update(source).digest('hex'),
  'ca937d89b2c647824f28c5be36bfaecc757def0cdae72996b41069d2fe3f2020','검수된 model:prepare 결과가 필요합니다.');
const {players,groups,future} = JSON.parse(source);
let seed = 190425;
function random() {
  seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
  return seed / 4294967296;
}
function shuffle(list) {
  for (let i=list.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [list[i],list[j]]=[list[j],list[i]];
  }
  return list;
}

function initialize(sizes) {
  return sizes.slice(1).map((size,i)=>Array.from({length:size},()=>[
    ...Array.from({length:sizes[i]},()=> (random()-.5)*Math.sqrt(12/(size+sizes[i]))),0,
  ]));
}

// Binary cross-entropy, one positive and one uniformly sampled non-member
// for each masked context. Backpropagate before modifying the upstream layer.
function update(network,input,target,rate) {
  const layers=forward(network,input);
  let delta=[1/(1+Math.exp(-layers.at(-1)[0]))-target];
  for (let i=network.length-1;i>=0;i--) {
    const x=layers[i];
    const next=new Array(x.length).fill(0);
    for (let j=0;j<delta.length;j++) {
      const row=network[i][j];
      for (let k=0;k<x.length;k++) {
        next[k]+=delta[j]*row[k];
        row[k]-=rate*delta[j]*x[k];
      }
      row[x.length]-=rate*delta[j];
    }
    delta=next.map((d,k)=>d*(1-x[k]*x[k]));
  }
}

const boards=games=>games.flat().map(ids=>({ids,count:1}));
shuffle(groups);
const test=groups.splice(0,Math.ceil(groups.length/5));
const training=boards(groups);
const units=[...new Set(training.flatMap(b=>b.ids))].sort();
const network=initialize([9,12,6,1]);
const samples=[];
// Use disjoint games for the co-occurrence table and the target, in blocks
// close to the size of the small Korean reference table. No self-counts.
for (let i=0;i<groups.length;i+=96) {
  const stats=rosterCounts(boards(i===0 ? groups.slice(96,192) : groups.slice(i-96,i)));
  for (const {ids} of boards(groups.slice(i,i+96))) {
    const outside=units.filter(id=>!ids.includes(id));
    for (const target of ids) {
      const others=shuffle(ids.filter(id=>id!==target));
      const context=random()<.5 ? others : others.slice(0,1+Math.floor(random()*4));
      const negative=outside[Math.floor(random()*outside.length)];
      samples.push([features(stats,context,target),1],[features(stats,context,negative),0]);
    }
  }
}
for (let epoch=0;epoch<8;epoch++) {
  const rate=.025/(1+epoch);
  for (const [x,y] of shuffle(samples)) update(network,x,y,rate);
}
for (const row of network.flat()) for (let i=0;i<row.length;i++) {
  assert(Number.isFinite(row[i]));
  row[i]=Number(row[i].toFixed(8));
}

const signature=row=>[...row.ids].sort().join('|');
function evaluate(rows,catalog,reference,{partial=false,nearest=false}={}) {
  const result={boards:rows.length,masked:0,popular:0,conditional:0,network:0};
  if (nearest) result.nearest=0;
  for (const row of rows) {
    const {stats,examples}=reference(row);
    for (const target of row.ids) {
      result.masked++;
      const rest=row.ids.filter(id=>id!==target);
      const context=partial?shuffle(rest).slice(0,3):rest;
      // Convert the existing roster matcher into a candidate ranking: vote
      // for missing members of its three nearest rosters. Use the same pool.
      const votes=new Map();
      if (nearest) {
        const inventory=new Map(context.map(id=>[id,1]));
        const neighbors=examples.map(r=>rosterMatches({id:signature(r),unitIds:r.ids,sampleBoards:r.count},inventory))
          .filter(r=>r.matchedIds.length).sort(compareCandidates).slice(0,3);
        for (const r of neighbors) for (const id of r.missingIds) votes.set(id,(votes.get(id) ?? 0)+1);
      }
      const choices=catalog.filter(id=>!context.includes(id)).map(id=>({
        id,popular:stats.counts.get(id) ?? 0,conditional:features(stats,context,id)[1],
        network:affinity(network,stats,context,id),nearest:votes.get(id) ?? 0,
      }));
      for (const key of ['popular','conditional','network',...(nearest?['nearest']:[])]) {
        const top=[...choices].sort((a,b)=>b[key]-a[key]).slice(0,3);
        result[key]+=Number(top.some(c=>c.id===target));
      }
    }
  }
  return result;
}
const trainingCounts=rosterCounts(training);
const validation=evaluate(boards(test),units,()=>({stats:trainingCounts}));
const nextPatch=evaluate(boards(future),units,()=>({stats:trainingCounts}));
const library=JSON.parse(await readFile('apps/desktop/src/guide-library.json','utf8'));
const current=topRosters(library.decks);
// Legacy KR aggregates lack game IDs. Remove *every* copy of a roster,
// including rows differing only by duplicates, before computing its features.
function reference(held) {
  const examples=current.filter(row=>signature(row)!==signature(held));
  return {examples,stats:rosterCounts(examples)};
}
const catalog=library.catalog.champions.map(c=>c.id).sort();
const transfer=evaluate(current,catalog,reference,{nearest:true});
const partial=evaluate(current,catalog,reference,{nearest:true,partial:true});
const metadata={version:1,release:library.catalog.releaseId,asOf:library.asOf,players,
  trainingGames:groups.length,trainingBoards:training.length,trainingPairs:samples.length/2,
  validationGames:test.length,validation,nextPatchGames:future.length,nextPatch,transfer,partial};
console.log(metadata);
assert([validation,nextPatch,transfer,partial].every(r=>
  r.masked>0 && r.network>r.popular && r.network>r.conditional && (r.nearest===undefined || r.network>r.nearest)),
  '기물 빈도·동시 등장·유사 명단 기준을 넘지 못했습니다.');
const model=JSON.stringify({metadata,network},null,2)+'\n';
const output='apps/desktop/src/roster-weights.json';
if (process.argv.includes('--check')) assert.equal((await readFile(output,'utf8')).replaceAll('\r\n','\n'),model);
else await writeFile(output,model);
