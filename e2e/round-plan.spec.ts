import { expect, test } from '@playwright/test';

test('모든 명단·53라운드의 진행 순서, 목표 성급, 해금과 거래 경계를 유지한다',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {guides}=await import('/src/guide-index.ts');
    const {levelPath,price,rounds}=await import('/src/level-path.ts');
    const {roundPlan,roundActions}=await import('/src/round-plan.ts');
    const {gateFor}=await import('/src/set19-guide.ts');
    const ids=['starter',...guides.filter(g=>g.steps.length>=6).map(g=>g.deck.id)];
    const errors=[],strategies=new Set();
    for(const id of ids){
      const path=levelPath(id);
      const plan=roundPlan(path);
      const goal=plan.goal;
      const fail=(round,why)=>errors.push([id,round,why]);
      strategies.add(goal.level);
      if(!plan.stops.some(r=>r.id===plan.finish)) fail(plan.finish,'마감 시점 건너뛰기');
      if(plan.slow===1 && plan.start!=='3-1') fail(plan.start,'첫 4레벨 리롤 누락');
      if(goal.stars===3 && !path.guide?.lineup.some(u=>u.id===goal.id && u.typical?.starLevel===3))
        fail(plan.start,'3성 관측 없음');
      if(!path.steps[goal.level-1].board.some(u=>u.characterId===goal.id)) fail(plan.start,'목표가 보드에 없음');
      let level=1;
      const held=new Set();
      for (const [i,r] of rounds.entries()) {
        const step=path.steps[plan.levelAt(r.id)-1];
        const turn=roundActions(plan,step,r.id);
        if(step.level<level || step.level>level+1) fail(r.id,'레벨 건너뛰기');
        if(turn.previous && rounds.findIndex(r=>r.id===turn.previous.id)>=i ||
           turn.next && rounds.findIndex(r=>r.id===turn.next.id)<=i)
          fail(r.id,'탐색 순환');
        if(!r.allowBudget && (turn.cost || turn.transition || turn.stop || turn.collect || turn.preparation || turn.rollTarget || turn.canLevel))
          fail(r.id,'도입·공동 선택 중 거래');
        if(r.allowBudget && step.level===level && r.id!=='2-1' && turn.buy.length) fail(r.id,'같은 전장 재구매');
        if(turn.buy.some(u=>(gateFor(u.characterId)?.level ?? 0)>step.level || gateFor(u.characterId)?.disputed))
          fail(r.id,'해금 위반');
        if(turn.rollTarget && (!turn.stop || gateFor(turn.rollTarget)?.disputed ||
          !step.board.some(u=>u.characterId===turn.rollTarget) || price(turn.rollTarget)>5)) fail(r.id,'불가능한 리롤');
        if(r.id===plan.start && turn.rollTarget!==goal.id) fail(r.id,'리롤 시점 불일치');
        if(r.id===plan.finish && !turn.action.includes('종료')) fail(r.id,'마감 안내 없음');
        if(r.id>=plan.finish && (turn.rollTarget || turn.stop)) fail(r.id,'마감 이후 리롤 반복');
        if(r.id==='2-1'){
          const subs=step.board.map(u=>step.fallback.get(u.instanceId));
          if(subs.includes(undefined) || new Set(subs).size!==step.board.length) fail(r.id,'첫 구매 대체 중복 또는 누락');
        }
        if(turn.transition){
          for (const u of turn.buy) {
            if(held.has(u.instanceId))fail(r.id,'중복 구매');
            held.add(u.instanceId);
          }
          if(!turn.opening){
            for (const u of step.back) if(!held.has(u.instanceId))fail(r.id,'미보유 기물 복귀');
            for (const u of step.out) if(!held.delete(u.instanceId))fail(r.id,'미보유 기물 판매');
          }
          const required=[...step.board,...step.reserve];
          if(required.length!==held.size || required.some(u=>!held.has(u.instanceId)))fail(r.id,'시작 이후 보유 명단 오류');
        }
        if(turn.cost!==turn.buy.reduce((sum,u)=>sum+(price(u.characterId)<=5?price(u.characterId):0),0))
          fail(r.id,'특수 기물 비용 포함');
        level=step.level;
      }
    }
    return {count:ids.length*rounds.length,errors:errors.slice(0,10),strategies:[...strategies].sort()};
  });
  expect(result.count).toBe(155*53);
  expect(result.errors).toEqual([]);
  expect(result.strategies).toEqual([5,6,7,8,9]);
});

test('2-1부터 다음 할 일을 따라가고 4-2 리롤 한도와 4-5 보강을 비교한다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  await page.locator('.finder-decks>button').filter({hasText:'전쟁기계 자크'}).click();
  const turn=page.getByLabel('공략 라운드');
  const tasks=page.locator('.level-tasks');
  await expect(turn).toHaveValue('2-1');
  await expect(tasks).toContainText('4레벨 올리기');
  await expect(tasks).toContainText('없는 기물 사기');
  await expect(tasks).toContainText('앞줄');
  await expect(tasks).toContainText('뒷줄');
  await page.locator('.level-next').click();
  await expect(turn).toHaveValue('2-5');
  await expect(tasks).toContainText('5레벨 올리기');
  await turn.selectOption('3-4');
  await expect(tasks).toContainText('공동 선택');
  await expect(tasks).not.toContainText(/사기|리롤|팔기/);
  await turn.selectOption('4-1');
  await expect(tasks).toContainText('7레벨 유지');
  await expect(tasks).toContainText('요릭 보이면 한 장 사기 → 바루스 대신 잠깐 배치해 자크 해금');
  await expect(tasks).not.toContainText('팔기');
  await page.locator('.level-next').click();
  await expect(turn).toHaveValue('4-2');
  await expect(tasks).toContainText('8레벨 올리기');
  await expect(page.locator('.level-actions .round-tip')).toContainText('4-5까지 미루기');
  await expect(tasks).toContainText(/요릭 없으면 한 장 사기.*베인.*중단.*팔기.*배치/);
  await expect(tasks).toContainText('10골드');
  const budget=page.locator('.round-budget');
  await budget.locator('summary').click();
  const planned=Number(await budget.getByLabel('구매비').inputValue());
  await budget.getByLabel('보유 골드').fill('54');
  await budget.getByLabel('8레벨까지 XP').fill('21');
  await budget.getByLabel('구매비').fill('7');
  await expect(budget).toContainText('XP 24골드 → 리롤 최대 6회');
  await budget.getByLabel('보유 골드').fill('39');
  await expect(budget).toContainText('2골드 부족');
  await budget.getByLabel('8레벨까지 XP').fill('61');
  await expect(budget).not.toContainText('리롤 최대');
  await page.locator('.level-next').click();
  await expect(turn).toHaveValue('4-5');
  await expect(tasks).not.toContainText('팔기');
  await expect(page.locator('.level-swaps')).toHaveCount(0);
  await budget.locator('summary').click();
  await budget.getByLabel('보유 골드').fill(String(20+planned+10-1));
  await budget.getByLabel('8레벨까지 XP').fill('20');
  await expect(budget).toContainText('1골드 부족');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  await page.reload();
  await expect(turn).toHaveValue('4-5');
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-settings summary')).toContainText('4-5 · 8레벨');
});

test('입문 보드 완성 뒤 선택 레벨로 가면 다음 버튼이 낮은 레벨로 돌아가지 않는다',async({page})=>{
  await page.goto('/');
  await page.locator('.match-level-link').click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText('라운드별로 보기',{exact:true}).click();
  await dialog.getByRole('button',{name:'8레벨',exact:true}).click();
  await expect(dialog.locator('.level-next')).toHaveText('공략 닫기');
  await dialog.locator('.level-next').click();
  await expect(dialog).toHaveCount(0);
});

test('2-1부터 따라간 경우 나중에 복귀할 기물도 먼저 사서 대기시킨다',async({page})=>{
  await page.goto('/');
  await page.getByLabel('추천 덱 검색').fill('안무가 유미');
  await page.locator('.finder-decks button').filter({hasText:'안무가 유미'}).click();
  await expect(page.locator('.level-tasks')).toContainText('니코 사서 대기석에 두기');
  await page.getByLabel('공략 라운드').selectOption('3-2');
  await expect(page.locator('.level-tasks')).toContainText('니코 대기석에서 꺼내기');
});

test('해금 기한과 6레벨 리롤, 같은 레벨의 다른 라운드가 작은 창에 보존된다',async({page,context})=>{
  await page.goto('/');
  await page.locator('.finder-decks>button').filter({hasText:'하이퍼팝 코부코'}).click();
  const turn=page.getByLabel('공략 라운드');
  const tasks=page.locator('.level-tasks');
  await expect(tasks).toContainText('2-4 전까지');
  await expect(tasks).toContainText('총 4회');
  await expect(tasks).toContainText('직스 2성 만들고 아이템 1개 주기');
  await turn.selectOption('3-2');
  await expect(tasks).toContainText('6레벨 올리기');
  await expect(tasks).toContainText('32골드');
  // One more Seraphine plus Tristana, even though Seraphine was fielded at 5.
  await expect(page.locator('.level-actions header')).toContainText('1장씩 총 4골드');
  await page.locator('.round-budget summary').click();
  await expect(page.getByLabel('구매비',{exact:true})).toHaveValue('4');
  await page.locator('.level-next').click();
  await expect(turn).toHaveValue('3-5');
  await expect(tasks).toContainText('6레벨 유지');
  await expect(tasks).toContainText('50골드');
  await expect(tasks).not.toContainText('팔기');
  const popup=page.waitForEvent('popup');
  await page.getByRole('button',{name:'작은 창으로 보기'}).click();
  const manual=await popup;
  const auto=await context.newPage();
  await auto.goto('/?guide=1&starter=1&auto=1');
  for(const target of [manual,auto]){
    await expect(target.getByLabel('공략 라운드')).toHaveValue('3-5');
    await expect(target.locator('.level-tasks')).toContainText('50골드');
    await expect(target.locator('.round-budget')).toHaveCount(0);
    await target.locator('.level-next').click();
    await expect(target.getByLabel('공략 라운드')).toHaveValue('4-5');
    await expect(target.locator('.level-tasks')).toContainText('3성 추격 종료');
  }
  await page.reload();
  await expect(turn).toHaveValue('3-5');
});
