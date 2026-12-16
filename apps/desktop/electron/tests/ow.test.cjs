const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createInventory, TFT} = require('../ow-input.mjs');
const {createReviewSession} = require('../ow-session.cjs');
const info = (feature,key,value) => ({gameId:TFT, feature, category:feature, key, value:JSON.stringify(value)});
const piece = {name:'DA_Vayne19',level:'2',item_1:'DA_GuinsoosRageblade',item_2:'',item_3:''};
const board = info('board','board_pieces',{cell_1:piece});
const player = info('summoner_info','player_info',{gameName:'Sample',tagLine:'KR1'});
const row = {summoner:'Sample',tag_line:'KR1',bench_items:[{name:'DA_Component_RecurveBow',count:2}]};
const bag = (...rows) => info('bench','item_bench',rows);
const idle = {get:async()=>({state:'not_detected',gameProcessDetected:false})};

test('TFT item bench only accepts a unique exact self, removes raw player information', () => {
  const data = createInventory();
  data.accept(board);
  data.accept(bag(row));
  assert.equal(data.snapshot().loose,null);
  data.accept(player);
  data.accept(info('board','opponent_board_pieces',{cell_2:{...piece,name:'DA_Other'}}));
  data.accept(info('bench','bench_pieces',{cell_9:piece}));
  data.accept(bag({...row,tag_line:'KR2',bench_items:[{name:'DA_Other',count:1}]},row));
  const unit = {id:piece.name,stars:2,items:[piece.item_1]};
  assert.deepEqual(data.snapshot(),{board:[unit],bench:[unit],loose:Array(2).fill('DA_Component_RecurveBow')});
  for (const rows of [[row,row],[{...row,tag_line:'KR2'}],[{...row,bench_items:[{name:'DA_X',count:999}]}]]) {
    data.accept(bag(...rows));
    assert.equal(data.snapshot().loose,null);
  }
  data.accept(info('summoner_info','player_info',{gameName:'New',tagLine:'KR1'}));
  assert.equal(data.snapshot(),null);
});
test('TFT ignores unrelated games and discards invalid data instead of retaining old inventory', () => {
  const data = createInventory();
  data.accept({...board,gameId:1});
  assert.equal(data.snapshot(),null);
  for (const value of ['{', 'x'.repeat(131073), '{"cell_29":{}}', '{"cell_1":{"level":1,"name":"bad"}}']) {
    data.accept(board);
    data.accept({...board,value});
    assert.equal(data.snapshot(),null);
  }
});
function environment() {
  const packages = new EventEmitter();
  const gep = packages.gep = new EventEmitter();
  const session = createReviewSession(packages);
  const enabled = [];
  gep.setRequiredFeatures = async (id,features) => enabled.push([id,features]);
  packages.emit('ready',{},'gep');
  const detect = (id=TFT) => gep.emit('game-detected',{enable(){enabled.push(id);}},id);
  const event = key => gep.emit('new-game-event',{},TFT,{feature:'match_info',gameId:TFT,key});
  const update = packet => gep.emit('new-info-update',{},TFT,packet);
  const exit = () => gep.emit('game-exit',{},TFT);
  return {packages,gep,session,enabled,detect,event,update,exit};
}
test('TFT data stays in main until match end, game exit and absence of another active game', async () => {
  const {session,enabled,detect,event,update,exit} = environment();
  detect(1);
  assert.deepEqual(enabled,[]);
  detect();
  assert.deepEqual(enabled,[TFT,[TFT,['summoner_info','match_info','board','bench']]]);
  update(player); event('match_start'); update(board); update(bag(row));
  assert.deepEqual(await session.read(idle),{status:'locked'});
  event('match_end');
  assert.deepEqual(await session.read(idle),{status:'locked'});
  exit();
  for (const state of ['unknown','game_running','tft_client_running']) {
    assert.deepEqual(await session.read({get:async()=>({state})}),{status:'locked'});
  }
  assert.deepEqual(await session.read({get:async()=>({state:'client_running',tftClientDetected:true})}),{status:'locked'});
  const result = await session.read(idle);
  assert.equal(result.status,'ready');
  assert.equal(result.snapshot.loose.length,2);
  const pending = session.read(idle);
  detect();
  assert.deepEqual(await pending,{status:'locked'});
  event('match_start');update(board);exit();
  assert.deepEqual(await session.read(idle),{status:'empty'});
});
test('TFT missing runtime, registration error, recovery and package failure fail closed',async () => {
  assert.deepEqual(await createReviewSession(null).read(idle),{status:'unavailable'});
  const {session,gep,packages,detect} = environment();
  gep.setRequiredFeatures = async()=>{throw Error('failed');};
  detect();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(await session.read(idle),{status:'error'});
  gep.setRequiredFeatures = async()=>{};
  detect();
  assert.deepEqual(await session.read(idle),{status:'locked'});
  gep.emit('error',{},TFT,'test');
  assert.deepEqual(await session.read(idle),{status:'error'});
  detect();
  packages.emit('crashed',{},'gep');
  assert.deepEqual(await session.read(idle),{status:'error'});
});
