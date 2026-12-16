import {expect,test,_electron as electron} from '@playwright/test';
import path from 'node:path';
import library from '../apps/desktop/src/guide-library.json' with {type:'json'};

test('입문 및 모든 유효 명단의 1~10레벨: 해금, 대기석, 교체·장비와 비용 보존',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {levelPath,temporary,price}=await import('/src/level-path.ts');
    const {guides}=await import('/src/guide-index.ts');
    const {gateFor}=await import('/src/set19-guide.ts');
    const {isFront}=await import('/src/example-placement.ts');
    const paths=['starter',...guides.map(g=>g.deck.id)].map(id=>levelPath(id)).filter(Boolean);
    let changes=0,bench=0;
    const errors=[];
    for (const plan of paths) {
      const held=new Set(),sold=new Set();
      const confirmed=units=>units.filter(u=>!gateFor(u.characterId)?.disputed);
      if (plan.steps.length!==10 || confirmed(plan.steps[9].waiting).length!==Math.max(0,confirmed(plan.units).length-10)) errors.push([plan.title,'누락']);
      const complete=levelPath(plan.guide?.deck.id ?? 'starter',undefined,true).steps[9];
      const roster=units=>units.map(u=>`${u.characterId}:${u.instanceId}`).sort().join('|');
      if (complete.waiting.length!==Math.max(0,plan.units.length-10) ||
          roster([...complete.board,...complete.waiting])!==roster(plan.units)) errors.push([plan.title,'조건 충족 시 최종 명단']);
      for (const s of plan.steps) {
        const fail=message=>errors.push([plan.title,s.level,message]);
        if (s.board.length!==Math.min(s.level,plan.units.length) || new Set(s.board.map(u=>u.cell)).size!==s.board.length) fail('전장');
        if (s.level===1 && (s.cost || s.add.length || s.board[0].itemIds.length)) fail('첫 상점');
        for (const u of s.board) {
          const g=gateFor(u.characterId);
          if (g?.disputed || g?.level>s.level || temporary(u) && (g||price(u.characterId)!==1)) fail('해금');
          if (s.level<=3 && price(u.characterId)>2) fail('초반 고비용');
          if (sold.has(u.instanceId)) fail('재구매');
          if (s.level>1 && !held.has(u.instanceId) && !s.buy.includes(u)) fail('무상 합류');
          if (s.buy.includes(u) && held.has(u.instanceId)) fail('중복 결제');
          held.add(u.instanceId);
        }
        if (s.buy.reduce((n,u)=>n+price(u.characterId),0)!==s.cost) fail('구매 비용');
        const alternatives=s.buy.map(u=>s.fallback.get(u.instanceId)).filter(Boolean);
        if (new Set(alternatives).size!==alternatives.length) fail('같은 대체 기물을 여러 자리에 추천');
        for (const u of s.buy) {
          const id=s.fallback.get(u.instanceId);
          if (id && (gateFor(id) || price(id)!==1 || isFront(id)!==isFront(u.characterId) ||
            s.board.some(v=>v.characterId===id))) fail('대체 기물 역할·비용·해금');
        }
        for (const u of s.out) {
          if (!held.delete(u.instanceId) || !temporary(u)) fail('판매');
          sold.add(u.instanceId);
        }
        if (s.reserve.length>9 || held.size!==s.reserve.length+s.board.length ||
          s.reserve.some(u=>u.cell!==null || !held.has(u.instanceId))) fail('대기석 보존');
        if (new Set(s.swaps.map(p=>p.to.instanceId)).size!==s.swaps.length) fail('교체 중복');
        for (const {from,to,item} of s.transfers) {
          if (!s.out.includes(from) || !s.add.includes(to) || !from.itemIds.includes(item) || !to.itemIds.includes(item)
            || !s.swaps.some(p=>p.from===from && p.to===to)) fail('이전 불일치');
          changes++;
        }
        bench+=s.back.length;
      }
    }
    return {count:paths.length,errors,changes,bench};
  });
  expect(result.count).toBe(1+library.decks.filter(d=>d.unitIds.length>=6).length);
  expect(result.errors).toEqual([]);
  expect(result.changes).toBeGreaterThan(0);
  expect(result.bench).toBeGreaterThan(0);
});

test('추가 슬롯이 있는 11인 최종 명단도 마지막 일반 레벨에서 열고 연습할 수 있다',async({page})=>{
  await page.goto('/');
  await page.locator('.match-list').waitFor();
  const overflow=await page.evaluate(async()=>{
    const {guides}=await import('/src/guide-index.ts');
    const {matchKey}=await import('/src/match-plan.ts');
    const {levelPath}=await import('/src/level-path.ts');
    const guide=guides.find(g=>g.steps.length===10);
    guide.steps.push({...guide.steps[0],instanceId:'extra',cell:14});
    localStorage.setItem(matchKey,JSON.stringify({id:guide.deck.id,stage:2,bought:[],crafted:[]}));
    window.dispatchEvent(new StorageEvent('storage',{key:matchKey}));
    const {board,waiting}=levelPath(guide.deck.id,undefined,true).steps[9];
    return [board.length,waiting.length,new Set([...board,...waiting].map(unit=>unit.instanceId)).size];
  });
  expect(overflow).toEqual([10,1,11]);
  await expect(page.locator('.match-list>button')).toHaveCount(11);
  await page.getByRole('button',{name:'빌드업',exact:true}).click();
  await expect(page.getByRole('button',{name:'10레벨',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.level-guide')).toContainText('추가 전장 칸');
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-board .occupied')).toHaveCount(10);
});

test('상세에서 고른 베인 장비를 레벨 공략과 상황 연습에 그대로 전달한다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'맞춤 추천',exact:true}).click();
  await page.locator('.pivot-starters button').filter({hasText:'베인'}).click();
  await page.locator('.pivot-results>button').first().click();
  await page.locator('.quick-item').click();
  await page.getByRole('dialog').getByRole('button',{name:/죽음의 검/}).click();
  await page.locator('.level-entry').click();
  await page.getByRole('button',{name:'10레벨',exact:true}).click();
  const wearer=/베인, 1성, 장비 죽음의 검/;
  await expect(page.locator('.level-arena').getByRole('button',{name:wearer})).toBeVisible();
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-board').getByRole('button',{name:wearer})).toBeVisible();
  await expect(page.locator('.lab-choices')).toContainText('스테이지를 고르면');
});

test('임시 장비를 넘긴 보드로 연습하고 연승·연패·위기·장비·미등장 예시를 비교한다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'빌드업',exact:true}).click();
  await page.getByRole('button',{name:'5레벨',exact:true}).click();
  await expect(page.locator('.level-guide .occupied')).toHaveCount(5);
  await expect(page.locator('.level-move').first()).toBeHidden();
  await page.locator('.level-notes>summary').click();
  await expect(page.locator('.level-move').first()).toBeVisible();
  await expect(page.locator('.level-move').first()).toContainText('판매 후');
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-board .occupied')).toHaveCount(5);
  for (const [i,text] of ['연승 중','연패를 끊을','생존과 전환','장비 불일치','카이사 미보유'].entries()){
    await page.locator('.lab-presets button').nth(i).click();
    await expect(page.locator('.lab-advice')).toContainText(text);
  }
  await expect(page.locator('.lab-switch article')).toHaveCount(3);
  await expect(page.getByLabel('스테이지',{exact:true})).toBeHidden();
  await page.locator('.lab-settings>summary').click();
  await page.getByLabel('스테이지',{exact:true}).selectOption('2-4');
  await expect(page.locator('.lab-choices')).toContainText('계산하지 않아요');
  await expect(page.getByLabel('레벨',{exact:true})).toHaveValue('7');
  await page.getByLabel('스테이지',{exact:true}).selectOption('1-1');
  await expect(page.locator('.shop-simulator')).toHaveCount(0);
  await page.getByLabel('스테이지',{exact:true}).selectOption('4-1');
  await page.getByLabel('증강과 특수 규칙').selectOption('economy');
  await expect(page.locator('.shop-simulator')).toHaveCount(0);
});

test('입력한 예산·리롤 한도가 확률과 일치하고 아칼리 양쪽 형태를 동시에 추천하지 않는다',async({page})=>{
  await page.goto('/');
  const report=await page.evaluate(async()=>{
    const {similarBoards,exampleState}=await import('/src/coach.ts');
    const {levelPath}=await import('/src/level-path.ts');
    const {shopRestriction}=await import('/src/set19-guide.ts');
    const state=exampleState(levelPath('starter'),0);
    state.units=[{...state.units[0],characterId:'DA_AkaliKDA19'}];
    return {forms:similarBoards(state).flatMap(c=>c.guide.deck.unitIds),lock:shopRestriction('DA_Vayne19',5,[])};
  });
  expect(report.forms).toContain('DA_AkaliKDA19');
  expect(report.forms).not.toContain('DA_Akali_TrueDamage19');
  expect(report.lock).toMatch(/7레벨/);
  await page.locator('.extra-navigation summary').click();
  await page.getByText('상황 연습',{exact:true}).click();
  await expect(page.getByLabel('구매 예산',{exact:true})).toBeHidden();
  await page.locator('.lab-economy>summary').click();
  await page.getByLabel('구매 예산',{exact:true}).fill('6');
  await page.locator('.lab-odds>summary').click();
  await page.locator('.shop-sim-stars button').nth(1).click();
  for (const [i,v] of ['1','20','20','100','10'].entries()) await page.locator('.shop-simulator input[type=text]').nth(i).fill(v);
  const result=page.locator('.shop-sim-outcome').first();
  await expect(result).toContainText('5회');
  await expect(result).toContainText('8.22%');
  await page.getByLabel('리롤 횟수',{exact:true}).fill('0');
  await expect(result).toContainText('0%');
});

test('경기 감지 즉시 연습 접근을 잠그고 종료 후 편집 상태를 복원한다',async({page})=>{
  await page.addInitScript(()=>{
    window.tftgg={getPracticeStatus:async(fresh:boolean)=>({
      state:fresh ? sessionStorage.getItem('test-access')||'not_detected' : 'not_detected',
    })} as any;
  });
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'상황 연습',exact:true}).click();
  await page.locator('.lab-settings>summary').click();
  const gold=page.getByLabel('보유 골드',{exact:true});
  await gold.fill('47');
  for (const state of ['game_running','unknown','not_detected']){
    await page.evaluate(x=>{sessionStorage.setItem('test-access',x);window.dispatchEvent(new Event('focus'))},state);
    if(state!=='not_detected') await expect(gold).toBeHidden();
  }
  await expect(gold).toBeVisible();
  await expect(gold).toHaveValue('47');
});

test('제한 시간을 넘긴 종료 응답은 무시하고 다음 주기에 새 검사로만 잠금을 푼다',async({page})=>{
  await page.clock.install();
  await page.addInitScript(()=>{
    window.tftgg={getPracticeStatus:async(fresh:boolean)=>{
      if (sessionStorage.getItem('probe')==='delay') await new Promise(resolve=>{(window as any).finishProbe=resolve;});
      return {state:fresh?'not_detected':'game_running'};
    }} as any;
  });
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'상황 연습',exact:true}).click();
  const lab=page.locator('.lab-page');
  await expect(lab).toBeVisible();
  await page.evaluate(()=>{sessionStorage.setItem('probe','delay');window.dispatchEvent(new Event('focus'));});
  await page.clock.fastForward(2600);
  const locked=page.getByRole('heading',{name:'게임 상태를 확인할 수 없어요.'});
  await expect(locked).toBeVisible();
  await page.evaluate(()=>{sessionStorage.removeItem('probe');(window as any).finishProbe();});
  await page.clock.runFor(100);
  await expect(locked).toBeVisible();
  await expect(lab).toBeHidden();
  await page.clock.fastForward(2600);
  await expect(lab).toBeVisible();
});

test('주기 검사 도중 팀 빌더로 보내도 이전 응답 때문에 배치가 취소되지 않는다',async({page})=>{
  await page.clock.install();
  await page.addInitScript(()=>{
    let finish:(()=>void)|undefined;
    window.tftgg={
      api:async()=>({ok:false,status:503,data:{}}),
      getPracticeStatus:async(fresh:boolean)=>{
        if (!fresh && sessionStorage.getItem('periodic')==='wait') {
          sessionStorage.setItem('periodic','pending');
          await new Promise<void>(resolve=>{finish=resolve;});
          return {state:'disabled'};
        }
        if(fresh && finish){
          finish();finish=undefined;
          sessionStorage.setItem('periodic','superseded');
          await new Promise(resolve=>setTimeout(resolve,30));
        }
        return {state:'not_detected'};
      },
    } as any;
  });
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'내 기물로 덱 연습',exact:true}).click();
  await page.getByRole('button',{name:'예시로 시작',exact:true}).click();
  await expect(page.getByRole('heading',{name:'배치 예시',exact:true})).toBeVisible();
  await page.evaluate(()=>sessionStorage.setItem('periodic','wait'));
  await page.clock.fastForward(5100);
  expect(await page.evaluate(()=>sessionStorage.getItem('periodic'))).toBe('pending');
  await page.getByRole('button',{name:'내 기물만 배치',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'덱 이름',exact:true})).toHaveValue('연습 배치 예시');
  expect(await page.evaluate(()=>sessionStorage.getItem('periodic'))).toBe('superseded');
});

test('게임 중 한 판의 계산기와 이전 복기는 잠그고 정적 빌드업은 유지한다',async({page})=>{
  await page.addInitScript(()=>{
    window.tftgg={getPracticeStatus:async()=>({state:'tft_client_running',tftClientDetected:true})} as any;
  });
  await page.goto('/');
  await expect(page.locator('.match-list button').first()).toBeDisabled();
  await expect(page.locator('.match-head')).toContainText('예시 비용 2골드');
  await page.getByRole('button',{name:'배치 보기'}).click();
  await expect(page.getByText('B 직접 배치')).toHaveCount(0);
  await page.keyboard.press('Escape');
  for (const name of ['골드 계산기','최근 복기']){
    await page.getByRole('button',{name:'한 판 메뉴'}).click();
    await page.getByRole('button',{name,exact:true}).click();
    await expect(page.getByRole('dialog')).toContainText('게임을 종료하면 열려요.');
    await expect(page.locator('.gold-budget')).toBeHidden();
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button',{name:'빌드업',exact:true}).click();
  await expect(page.locator('.level-guide .occupied')).toHaveCount(2);
  await expect(page.locator('.level-tasks button').first()).toBeDisabled();
  await expect(page.locator('.level-try')).toHaveCount(0);
});

test('빌드업은 할 일만 먼저 보여 주고 레벨·라운드·교체 전후를 독립적으로 고른다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'빌드업',exact:true}).click();
  const level=(n:number)=>page.getByRole('button',{name:`${n}레벨`,exact:true});
  const rows=page.locator('.level-tasks button');
  await level(1).click();
  await expect(page.locator('.level-actions header')).toContainText('첫 보상 가정');
  await expect(rows).toHaveText([/나르 뒷줄에 놓기/]);
  await level(4).click();
  await page.getByRole('button',{name:'다음 · 5레벨'}).click();
  await expect(rows.locator(':scope > span:last-of-type')).toHaveText(['카이사 · 브라움 사기','니코 팔기','브라움 앞줄 · 카이사 뒷줄 배치','구인수의 격노검 → 카이사','가고일 돌갑옷 → 브라움']);
  await expect(rows.locator('.level-price')).toHaveText(['−6골드','+1골드']);
  await expect(page.locator('.level-next')).toBeInViewport({ratio:1});
  await expect(page.locator('.level-notes')).not.toHaveAttribute('open');
  await rows.first().click();
  await expect(rows.first()).toHaveAttribute('aria-pressed','true');
  await expect(rows.nth(1)).toHaveAttribute('aria-current','step');
  const round=page.getByLabel('빌드업 스테이지');
  await round.selectOption('3-4');
  await expect(rows).toHaveText([/공동 선택에서 재료 고르기/]);
  await expect(page.locator('.level-actions')).not.toContainText(/사기|팔기|구매 6/);
  await expect(level(5)).toHaveAttribute('aria-pressed','true');
  await round.selectOption('3-5');
  await level(6).click();
  await expect(page.locator('.level-tasks')).not.toContainText(/구인수|가고일/);
  await expect(round).toHaveValue('3-5');
  await level(10).click();
  await expect(rows).toHaveText([/배치 그대로 유지/]);
  await level(5).click();
  await page.getByRole('button',{name:'변경 전 · 4레벨'}).click();
  await expect(page.locator('.level-arena .occupied')).toHaveCount(4);
  const holder=/니코, 1성, 장비 구인수/;
  await expect(page.locator('.level-arena').getByRole('button',{name:holder})).toBeVisible();
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-settings summary')).toContainText('3-5 · 4레벨');
  await expect(page.locator('.lab-board').getByRole('button',{name:holder})).toBeVisible();
  await page.getByRole('button',{name:'공략으로'}).click();
  await expect(round).toHaveValue('3-5');
  await expect(level(5)).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.level-arena').getByRole('button',{name:holder})).toBeVisible();
  await expect(page.getByRole('button',{name:'변경 후 · 5레벨'})).toBeVisible();
});

test('자동 창은 늦게 저장된 같은 덱의 인원과 착용자를 받고 직접 조작 후에는 덮어쓰지 않는다',async({page,context})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.guide-result').first().press('Enter');
  const auto=await context.newPage();
  await auto.goto('/?guide=1&starter=1&auto=1');
  await expect(auto.locator('.hex-cell.occupied')).toHaveCount(await page.locator('.hex-cell.occupied').count());
  await page.getByRole('button',{name:'4명',exact:true}).click();
  await expect(auto.locator('.hex-cell.occupied')).toHaveCount(4);
  await page.locator('.hex-cell.occupied').last().click();
  await expect(auto.locator('.hex-cell.selected')).toHaveAttribute('aria-label', (await page.locator('.hex-cell.selected').getAttribute('aria-label'))!);
  await auto.getByRole('button',{name:'5명',exact:true}).press('Enter');
  await expect(auto.locator('.hex-cell.occupied')).toHaveCount(5);
  await page.getByRole('button',{name:'6명',exact:true}).click();
  await expect(page.locator('.hex-cell.occupied')).toHaveCount(6);
  await expect(auto.locator('.hex-cell.occupied')).toHaveCount(5);
});

test('체험판 연습에서 돌아올 때 다른 창의 한 판 종료와 즐겨찾기를 이어받는다',async({page,context})=>{
  await page.route('**/src/main.tsx*',route=>route.fulfill({contentType:'application/javascript',body:`import "/src/trial-entry.tsx";`}));
  await page.goto('/');
  await page.locator('.match-list button').first().click();
  await page.getByRole('button',{name:'빌드업',exact:true}).click();
  await page.getByText('이 보드로 상황 연습').click();
  await expect(page.locator('.lab-page')).toBeVisible();
  const other=await context.newPage();
  await other.goto('/');
  await other.getByRole('button',{name:'한 판 메뉴'}).click();
  await other.getByRole('button',{name:'한 판 종료'}).click();
  await other.getByRole('button',{name:'기록 지우고 종료'}).click();
  await other.getByRole('button',{name:'메타 덱',exact:true}).click();
  await other.locator('.guide-result').first().click();
  await other.locator('.save-guide').click();
  await page.getByRole('button',{name:'공략으로'}).click();
  await expect(page.locator('.match-list button[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator('.match-shop')).toContainText('남은 비용 2골드');
  await page.getByRole('button',{name:'다른 덱',exact:true}).click();
  await expect(page.locator('.recommend-heading')).toContainText('즐겨찾기1');
});

test('Electron 공략 창의 항상 위·크기 복원과 125·150·200% 배율에서 정적 빌드업',async()=>{
  test.setTimeout(150000);
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const profile=path.resolve(`.local/lab-display-${Date.now()}`);
  for(const scale of [1.25,1.5,2]){
    const app=await electron.launch({args:[path.resolve('apps/desktop'),`--test-user-data-dir=${profile}`,`--force-device-scale-factor=${scale}`],env});
    try{
      const page=await app.firstWindow();
      await page.locator('.match-more').click();
      const opened=app.waitForEvent('window');
      await page.getByText('작은 창으로 보기',{exact:true}).click();
      const guide=await opened;
      await expect(guide).toHaveURL(/match=1/);
      await expect(guide.locator('.match-list>button')).toHaveCount(2);
      await expect(guide.locator('.match-list>button').first()).toBeDisabled();
      const native=await app.browserWindow(guide);
      const top=guide.getByRole('button',{name:/항상 위/});
      await expect(top).toHaveAttribute('aria-pressed',String(scale===1.25));
      if (scale===1.25) {
        await top.click();
        await expect(top).toHaveAttribute('aria-pressed','false');
        await native.evaluate(w=>w.setBounds({x:60,y:16,width:410,height:488}));
      }
      expect(await native.evaluate(w=>w.isAlwaysOnTop())).toBe(false);
      expect(await guide.evaluate(()=>devicePixelRatio)).toBeCloseTo(scale,1);
      expect(Math.abs((await native.evaluate(w=>w.getSize()[0]))-410)).toBeLessThan(4);
      const bounds=await native.evaluate(w=>w.getBounds());
      for (const [actual,target] of [[bounds.x,60],[bounds.y,16],[bounds.height,488]]) expect(Math.abs(actual-target)).toBeLessThan(4);
      await guide.locator('.match-more').click();
      await expect(guide.getByRole('dialog')).not.toContainText(/골드 계산기|최근 복기/);
      await guide.keyboard.press('Escape');
      await guide.locator('.match-level-link').click();
      await guide.getByRole('button',{name:'5레벨',exact:true}).click();
      await expect(guide.locator('.level-guide .occupied')).toHaveCount(5);
      await expect(guide.locator('.level-try')).toHaveCount(0);
      await guide.evaluate(async()=>{
        await Promise.all([...document.querySelectorAll<HTMLImageElement>('dialog img')].map(img=>img.decode()));
        await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getTiming().iterations)).map(a=>a.finished.catch(()=>{})));
      });
      expect(await guide.evaluate(()=>[document.body,...document.querySelectorAll('dialog,.battlefield-scroll')].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
      await guide.screenshot({path:`.local/lab/guide-${scale}.png`});
      await guide.close();
    }finally{await app.close()}
  }
});
