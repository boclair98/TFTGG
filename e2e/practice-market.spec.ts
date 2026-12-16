import {expect,test} from '@playwright/test';

test('수동 중복 배치로 가득 찬 대기석의 구매 미리보기와 999골드 판매 예측이 실제 거래와 맞는다',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {buyOffer,previewPurchase,sellPiece}=await import('/src/practice-market.ts');
    const {similarBoards,validTargets}=await import('/src/coach.ts');
    const make=(id,i,cell)=>({characterId:id,instanceId:String(i),cell,itemIds:[],starLevel:1});
    const id='DA_Gnar19';
    const state={level:10,round:'5-1',hp:70,gold:999,streak:0,damage:0,effect:'normal',loose:[],shop:[id],
      units:Array.from({length:12},(_,i)=>i<3?make(id,i,i):make('DA_Olaf19',i,null))};
    const preview=previewPurchase(state,id);
    const trade=buyOffer(state,0);
    const guide=validTargets.find(g=>g.steps.length===8 && !g.deck.unitIds.includes('DA_Leona19') && g.topFour);
    const leona=make('DA_Leona19',100,13);
    const rich={...state,shop:[],units:[...guide.steps,leona]};
    const exact=similarBoards(rich).find(c=>c.guide===guide);
    return {preview:preview.error,trade:trade.error,sell:sellPiece(rich,leona.instanceId).error,
      found:!!exact,after:exact?.afterSale,initial:state.gold};
  });
  expect(result.preview).toContain('대기석');
  expect(result.trade).toBe(result.preview);
  expect(result.sell).toContain('999');
  expect(result.found).toBe(true);
  expect(result.after).toBeUndefined();
  expect(result.initial).toBe(999);
});

test('상점 구매가 추천·골드·이자를 갱신하고 합성한 기물을 팔면 장비도 돌아온다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  await click('상황 연습');
  await click('비우기');
  const candidates=page.locator('.lab-switch article');
  await expect(candidates).toHaveCount(0);
  const shop=page.locator('.lab-market');
  await shop.locator('summary').click();
  await expect(shop.locator('select')).toHaveCount(5);
  await click('합성 예시 채우기');
  await expect(candidates).toHaveCount(3);
  await expect(candidates.first()).toContainText('상점 일치');
  await click('1번 카이사 구매');
  await expect(shop.locator('summary')).toContainText('47골드 · 이자 4');
  await expect(page.getByLabel('연습 상점 1번 칸')).toHaveValue('');
  await expect(candidates.first()).toContainText(/보유 1\//);
  await page.locator('[data-cell="24"]').click();
  await click('2번 카이사 구매');
  await expect(shop.getByRole('button',{name:'3번 카이사 구매'})).toContainText('2성 합성 → 41골드');
  await click('3번 카이사 구매');
  await expect(shop.getByRole('status')).toContainText('카이사 2성 합성');
  await expect(page.locator('[data-cell="24"]')).toHaveAttribute('aria-label',/카이사, 2성/);
  await expect(page.locator('.lab-board')).toContainText('대기석 0 / 9');
  for (const id of ['DA_Component_RecurveBow','DA_Component_NeedlesslyLargeRod']) {
    await page.getByLabel('추가할 장비').selectOption(id);
    await click('보관함 추가');
  }
  await click('구인수의 격노검 조합');
  await click('구인수의 격노검 장착');
  await expect(page.locator('[data-cell="24"]')).toHaveAttribute('aria-label',/카이사, 2성, 장비 구인수/);
  await click('카이사 판매 +8골드');
  await expect(shop.locator('summary')).toContainText('49골드 · 이자 4');
  await expect(shop.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'구인수의 격노검 장착'})).toBeDisabled();
  await expect(page.locator('.lab-board .occupied')).toHaveCount(0);
  await page.locator('.lab-settings>summary').click();
  await page.getByLabel('보유 골드',{exact:true}).fill('0');
  await expect(shop.getByRole('button',{name:/4번 .* 구매/})).toBeDisabled();
  await page.getByLabel('스테이지',{exact:true}).selectOption('2-4');
  await expect(shop).toHaveCount(0);
  await page.getByLabel('스테이지',{exact:true}).selectOption('2-5');
  await expect(page.getByLabel('연습 상점 4번 칸')).toHaveValue('');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});

test('꽉 찬 대기석에서 연쇄 3성·초과 장비·환급을 보존하고, 구매 불가 시 차감하지 않는다',async({page})=>{
  await page.goto('/');
  const check=await page.evaluate(async()=>{
    const {buyOffer,sellPiece,availableShop,equipPiece,mergeCopies}=await import('/src/practice-market.ts');
    const {fieldSlots}=await import('/src/set19-guide.ts');
    const {spendingPlan}=await import('/src/coach.ts');
    const id='DA_Kaisa19';
    const units=Array.from({length:10},(_,i)=>({
      instanceId:`id${i}`,characterId:i<4?id:'DA_Gnar19',starLevel:i<2?2:1,cell:i?null:21,
      itemIds:i<4?['DA_Deathblade']:[],
    }));
    const state={gold:50,hp:20,level:6,round:'3-2',streak:3,damage:22,effect:'normal',units,loose:[],
      shop:[id,'DA_Olaf19','DA_Vayne19','DA_BaronNashor19','DA_Nasus19']};
    const bought=buyOffer(state,0);
    const next={...state,...bought.patch};
    const sale=sellPiece(next,bought.selected);
    const component={...units[0],itemIds:['DA_Component_BFSword']};
    const parts=[{...component,starLevel:1}, {...units[2],itemIds:['DA_Component_BFSword']},units[3]];
    return {
      shop:availableShop(state),full:buyOffer(state,1),short:buyOffer({...state,gold:2},0),initial:state.gold,
      held:next.units[0],gold:next.gold,loose:next.loose,remaining:next.units.length,
      refund:sale.patch.gold,items:sale.patch.loose,slots:fieldSlots([{...units[0],characterId:'DA_BaronNashor19'}]),
      fatal:spendingPlan(state,6,30),steady:spendingPlan({...state,damage:0,hp:90},6,30),
      combined:equipPiece(component,'DA_Component_BFSword',false).itemIds,
      recorded:equipPiece(component,'DA_Component_BFSword',true).itemIds,
      merged:mergeCopies(parts,[],id).kept.itemIds,
    };
  });
  expect(check.shop).toEqual(['DA_Kaisa19','DA_Olaf19','','','']);
  expect(check.full.error).toContain('대기석');
  expect(check.short.error).toContain('1골드 부족');
  expect(check.initial).toBe(50);
  expect(check.held).toMatchObject({instanceId:'id0',starLevel:3,cell:21,itemIds:Array(3).fill('DA_Deathblade')});
  expect([check.remaining,check.gold,check.refund,check.slots]).toEqual([7,47,73,2]);
  expect(check.loose).toEqual(['DA_Deathblade']);
  expect(check.items).toEqual(Array(4).fill('DA_Deathblade'));
  expect(check.fatal).toMatchObject({reserve:0,rolls:22,spend:44});
  expect(check.steady).toMatchObject({reserve:50,rolls:0,spend:0});
  expect(check.combined).toEqual(['DA_Deathblade']);
  expect(check.merged).toEqual(['DA_Deathblade','DA_Deathblade']);
  expect(check.recorded).toEqual(['DA_Component_BFSword','DA_Component_BFSword']);
});

test('구매 뒤 보유분과 공동 풀이 갱신되며 무료 성급 변경으로 판매금을 만들지 못한다',async({page})=>{
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'상황 연습',exact:true}).click();
  await page.locator('.lab-economy>summary').click();
  await page.getByLabel('구매 예산',{exact:true}).fill('6');
  await page.locator('.lab-odds>summary').click();
  await page.locator('.shop-sim-stars button').nth(1).click();
  await page.getByRole('button',{name:'전장·대기석 1장 적용'}).click();
  for (const [i,v] of ['20','20','100','10'].entries()) await page.locator('.shop-simulator input[type=text]').nth(i+1).fill(v);
  await expect(page.locator('.shop-sim-outcome').first()).toContainText('8.22%');
  await page.locator('.lab-market summary').click();
  await page.getByText('합성 예시 채우기').click();
  await page.getByRole('button',{name:'1번 카이사 구매'}).click();
  await expect(page.locator('.shop-sim-budget')).toContainText('추가 1장 필요 · 구매비 3골드');
  await expect(page.getByLabel('총 남은 풀 (장)')).toHaveValue('');
  await expect(page.locator('.shop-sim-outcome').first()).toContainText('가정 입력 대기');
  await page.getByRole('button',{name:'2번 카이사 구매'}).click();
  await expect(page.locator('.shop-sim-budget')).toContainText('이미 2성');
  await expect(page.locator('.shop-sim-outcome')).toHaveCount(0);
  await page.getByLabel('기물 성급').selectOption('3');
  await expect(page.locator('.lab-picked')).toContainText('판매할 수 없어요');
  await expect(page.locator('.lab-picked')).not.toContainText('판매 +');
  await expect(page.locator('.lab-market summary')).toContainText('44골드');
});

test('전환 과정은 실제 부족분과 일치하고 대기석이 꽉 차면 구매 전에 빈칸을 요구한다', async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'상황 연습',exact:true}).click();
  await page.locator('.lab-presets button').filter({hasText:'딜러 없음'}).click();
  const candidate=page.locator('.lab-switch article').first();
  await candidate.locator('details>summary').first().click();
  const cost=await candidate.locator('header b').innerText();
  const missing=(await candidate.locator('p').filter({hasText:'부족 ·'}).first().innerText()).split(' · ')[1].split(', ');
  await candidate.getByRole('button',{name:'과정 보기'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.locator('.level-caption')).toContainText(cost);
  for(const id of missing) await expect(dialog.locator('.level-tasks')).toContainText(id);
  await dialog.getByRole('button',{name:'현재 전장 보기'}).click();
  await expect(dialog.locator('.occupied')).toHaveCount(await page.locator('.lab-board .occupied').count());
  await page.keyboard.press('Escape');
  await page.getByLabel('추가할 기물').selectOption('DA_Olaf19');
  for (let i=0;i<9;i++) await page.getByRole('button',{name:'대기석 추가'}).click();
  await page.locator('.lab-market summary').click();
  await page.getByLabel('연습 상점 1번 칸').selectOption('DA_Kaisa19');
  await expect(page.getByRole('button',{name:'1번 카이사 구매'})).toBeDisabled();
  await expect(page.locator('.lab-task')).toContainText('대기석 한 칸 비우기');
  await page.getByRole('button',{name:'기물 빼기'}).click();
  await expect(page.locator('.lab-task')).toContainText('카이사 3골드에 사서');
  await expect(page.getByRole('button',{name:'1번 카이사 구매'})).toBeEnabled();
});

test('입문과 동일한 명단을 전환에서 빼고 조건부 보유 기물은 다시 해금시키지 않는다',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {validTargets,assess,exampleState,similarBoards}=await import('/src/coach.ts');
    const {levelPath}=await import('/src/level-path.ts');
    const starter=levelPath('starter');
    const signature=units=>units.map(u=>u.characterId).sort().join(',');
    const same=similarBoards(exampleState(starter,0),'starter').some(c=>signature(c.guide.steps)===signature(starter.units));
    const target=validTargets.map(g=>levelPath(g.deck.id,undefined,true)).find(p=>p.core==='DA_Syndra19');
    const state=exampleState(target,0,10);
    const result=assess(target,state);
    const duplicate=validTargets.find(g=>g.deck.unitIds.filter(id=>id==='DA_Braum19').length===2);
    const units=duplicate.steps.filter(u=>u.characterId!=='DA_Braum19');
    const candidates=starLevel=>similarBoards({...state,units:[...units,{...duplicate.steps.find(u=>u.characterId==='DA_Braum19'),starLevel}]})
      .some(c=>c.guide===duplicate);
    return {same,held:result.owned.length,goal:result.goal,lock:result.locked,beforeCap:candidates(1),capped:candidates(3)};
  });
  expect(result.same).toBe(false);
  expect(result.held).toBeGreaterThan(0);
  expect(result.lock).toBeUndefined();
  expect(result.goal).not.toContain('해금');
  expect(result.beforeCap).toBe(true);
  expect(result.capped).toBe(false);
});

test('상점의 아칼리와 다른 형태는 확률 연습에서도 잠긴다',async({page})=>{
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'상황 연습',exact:true}).click();
  await page.locator('.lab-presets button').filter({hasText:'딜러 없음'}).click();
  await page.locator('.lab-market summary').click();
  await page.getByLabel('연습 상점 1번 칸').selectOption('DA_AkaliKDA19');
  await page.locator('.lab-economy>summary').click();
  await page.locator('.lab-odds>summary').click();
  await page.locator('.shop-simulator select').selectOption('DA_Akali_TrueDamage19');
  await expect(page.locator('.shop-simulator')).toContainText('동시에 해금할 수 없어요');
  await expect(page.locator('.shop-sim-gate')).toHaveCount(0);
  await page.getByRole('button',{name:'상점 비우기'}).click();
  await expect(page.locator('.shop-sim-gate')).toBeVisible();
});

test('두 장을 살 때는 먼저 전장에 놓아 대기석을 비우고 구매비가 모자라면 판매부터 한다',async({page})=>{
  await page.goto('/');
  const plan=await page.evaluate(async()=>{
    const {transitionPlan}=await import('/src/coach.ts');
    const bench=Array.from({length:8},(_,i)=>({instanceId:`bench:${i}`,starLevel:1,cell:null,characterId:'DA_Olaf19',itemIds:[]}));
    const board=Array.from({length:6},(_,i)=>({...bench[i],instanceId:`field:${i}`,cell:i,characterId:i?'DA_Gnar19':'DA_Leona19'}));
    const offers=['DA_Gragas19','DA_Kaisa19'];
    const state={gold:5,hp:43,damage:8,streak:-2,round:'4-2',level:7,effect:'normal',units:[...board,...bench],loose:[],shop:offers};
    const c={exits:[board[0]],retained:board.slice(1),offered:offers,remaining:[],gap:0};
    const normal=transitionPlan(state,c);
    const short=transitionPlan({...state,gold:0,shop:['DA_Neeko19']},{...c,offered:['DA_Neeko19']});
    const full=transitionPlan({...state,units:[...state.units,{...bench[0],instanceId:'last'}]},c);
    return {normal,short,full,original:[state.gold,state.units.length,state.shop.length]};
  });
  expect(plan.normal.rows.slice(0,3)).toEqual(['그라가스 사기 · −2골드','그라가스 → 앞줄 배치','카이사 사기 · −3골드']);
  expect(plan.short.rows.slice(0,2)).toEqual(['레오나 팔기 · +4골드','니코 사기 · −1골드']);
  expect(plan.full.needsSpace).toBe(true);
  expect(plan.full.rows.join(' ')).not.toContain('사기');
  expect(plan.original).toEqual([5,14,2]);
});

test('배치를 위한 판매로 다음 구매가 가능하면 부족 경고를 빼고, 내셔 남작에게 두 자리를 확보한다',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {assess,exampleState,similarBoards,validTargets}=await import('/src/coach.ts');
    const {levelPath}=await import('/src/level-path.ts');
    const starter=levelPath('starter');
    const state=exampleState(starter,0);
    const piece=(characterId,cell)=>({characterId,cell,instanceId:`${characterId}:${cell}`,starLevel:1,itemIds:[]});
    const shop=['DA_Zac19','DA_Pyke19'];
    const goal=validTargets.find(g=>g.steps.length===9 && shop.every(id=>g.deck.unitIds.includes(id)) && g.deck.unitIds.includes('DA_Gnar19'));
    const owned=goal.deck.unitIds.filter(id=>!shop.includes(id)).map(piece);
    const units=[...owned,piece('DA_Aphelios19',7),piece('DA_Braum19',8)];
    const option=similarBoards({...state,level:9,gold:4,shop,units}).find(c=>c.guide===goal);
    const baron=level=>assess(starter,{...state,level,units:[
      ...[21,22,23,24].map(cell=>piece('DA_Gnar19',cell)),piece('DA_BaronNashor19',null),
    ]}).goal;
    return {risk:option?.risk,rows:option?.rows,one:baron(5),two:baron(6)};
  });
  expect(result.rows?.slice(0,4)).toEqual(['자크 사기 · −4골드','아펠리오스 팔기 · +5골드','자크 → 앞줄 배치','파이크 사기 · −5골드']);
  expect(result.risk).toBe('교체 기물 판매 필요');
  expect(result.one).toContain('내셔 남작 → 전장 기물 1명과 교체');
  expect(result.two).toContain('내셔 남작 → 앞줄에 놓기');
});

test('조건부 빌드업의 신드라를 사고팔고 7골드 스미치는 수동 배치로 구분한다',async({page})=>{
  await page.goto('/');
  const open=async(id:string,level:number)=>{
    await page.evaluate(async id=>{
      const {matchKey}=await import('/src/match-plan.ts');
      const {validTargets}=await import('/src/coach.ts');
      const {levelPath}=await import('/src/level-path.ts');
      const g=validTargets.find(g=>{
        const p=levelPath(g.deck.id,undefined,true);
        return id==='DA_Syndra19'?p.core===id && p.steps[7].board.some(u=>u.characterId===id):p.steps[8].buy.some(u=>u.characterId===id);
      });
      localStorage.setItem(matchKey,JSON.stringify({id:g.deck.id,stage:0,bought:[],crafted:[]}));
    },id);
    await page.reload();
    await page.locator('.match-level-link').click();
    await page.getByRole('button',{name:`${level}레벨`,exact:true}).click();
  };
  await open('DA_Syndra19',8);
  await page.getByLabel('빌드업 스테이지').selectOption('4-2');
  await page.locator('.level-notes>summary').click();
  await page.getByRole('button',{name:'획득 가능한 경우 비교'}).click();
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-settings summary')).toContainText('해금 가정');
  await page.locator('.lab-market summary').click();
  const slot=page.getByLabel('연습 상점 1번 칸');
  await slot.selectOption('DA_Syndra19');
  await page.getByRole('button',{name:'1번 신드라 구매'}).click();
  await expect(page.locator('.lab-market summary')).toContainText('47골드');
  await page.getByRole('button',{name:'신드라 판매 +3골드'}).click();
  await expect(page.locator('.lab-market summary')).toContainText('50골드');
  await slot.selectOption('DA_Syndra19');
  await page.locator('.lab-settings>summary').click();
  await page.getByLabel(/자료 불일치 4명 해금 가정/).uncheck();
  await expect(slot).toHaveValue('');
  await expect(slot.locator('option[value="DA_Syndra19"]')).toHaveCount(0);
  await open('DA_Smeech19',9);
  await expect(page.locator('.level-tasks')).toContainText('스미치 해금 후 직접 추가 · 거래 제외');
  await expect(page.locator('.level-actions header')).toContainText('특수 7골드 별도');
});

test('팀 빌더를 반복해서 복사해도 연습 골드를 만들 수 없다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'팀 빌더',exact:true}).click();
  await page.getByLabel('기물 검색',{exact:true}).fill('브라움');
  await page.locator('.champion-button').first().click();
  await page.locator('[data-cell="3"]').click();
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'상황 연습',exact:true}).click();
  await page.locator('.lab-settings>summary').click();
  for(let i=0;i<2;i++){
    await page.getByRole('button',{name:'팀 빌더 복사'}).click();
    await page.locator('.lab-board .occupied').click();
    await expect(page.locator('.lab-picked')).toContainText('판매할 수 없어요');
    await expect(page.locator('.lab-picked')).not.toContainText('판매 +');
    await page.getByRole('button',{name:'기물 빼기'}).click();
  }
  await expect(page.locator('.lab-market summary')).toContainText('50골드');
});
