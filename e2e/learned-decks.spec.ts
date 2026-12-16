import { expect, test, _electron as electron } from '@playwright/test';
import path from 'node:path';
import library from '../apps/desktop/src/guide-library.json' with {type:'json'};

test('AI 추천에서 기물 선택 → 빌드업 → 수동·자동 창, 기존 구매 기록과 검색 조건 보존',async({page,context})=>{
  await page.setViewportSize({width:360,height:800});
  const outgoing:string[]=[];
  page.on('request',r=>{if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:5173/')) outgoing.push(r.url());});
  await page.goto('/');
  const picks=page.locator('.finder-decks>button');
  await expect(picks).toHaveCount(3);
  const ids=await picks.evaluateAll(list=>list.map(b=>b.getAttribute('data-build')));
  for (const id of ids) {
    const deck=library.decks.find(d=>d.id===id)!;
    expect(deck.finishes.slice(0,4).some(Boolean)).toBe(true);
    expect(new Set(deck.unitIds).size).toBe(deck.unitIds.length);
  }
  const key=`tftgg.match.${library.catalog.releaseId}`;
  await page.locator('.match-list button').first().click();
  const before=await page.evaluate(key=>localStorage.getItem(key),key);
  await page.getByLabel('추천 덱 검색').fill('ㅋㅇㅅ');
  await page.getByRole('button',{name:'카이사 포함',exact:true}).click();
  const partners=page.getByLabel('함께 쓸 기물').getByRole('button');
  await expect(partners).toHaveCount(3);
  await partners.first().click();
  await expect(picks.first().locator('[data-kept=true]')).toHaveCount(2);
  await expect(picks.first()).toContainText('카이사');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  const selected=await picks.first().getAttribute('data-build');
  await picks.first().click();
  await expect(page.locator('.level-tasks')).toContainText('놓기');
  await page.getByRole('button',{name:'6레벨',exact:true}).click();
  const title=await page.locator('.build-head h1').innerText();
  const tasks=await page.locator('.level-tasks li').allTextContents();
  const popup=page.waitForEvent('popup');
  await page.getByRole('button',{name:'작은 창으로 보기'}).click();
  const manual=await popup;
  await expect(manual).toHaveURL(new RegExp(`level=6&build=${selected}`));
  const auto=await context.newPage();
  await auto.goto('/?guide=1&starter=1&auto=1');
  await page.reload();
  for(const target of [page,manual,auto]){
    await expect(target.locator('.build-head h1')).toHaveText(title);
    await expect(target.getByRole('button',{name:'6레벨',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(target.locator('.level-tasks li')).toHaveText(tasks);
    expect(await target.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await manual.getByRole('button',{name:'7레벨',exact:true}).click();
  await expect(page.getByRole('button',{name:'6레벨',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'덱 다시 고르기'}).click();
  await expect(page.locator('.match-list [aria-pressed=true]')).toHaveCount(1);
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(before);
  expect(outgoing).toEqual([]);
});

test('보유 기물이 달라지면 신경망의 후보가 바뀌며 보유·충돌·미검수 기물은 직접 추천하지 않는다',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {partners,partnerScores,observedBoards}=await import('/src/roster-recommendations.ts');
    const {gateFor,conflictsWith}=await import('/src/set19-guide.ts');
    const {champions}=await import('/src/guide-index.ts');
    const problems=[];
    for (const id of champions.keys()) {
      const ranked=partners([id]);
      const scores=partnerScores([id]);
      for (const [i,peer] of ranked.entries()) {
        if (id===peer || conflictsWith(id,[peer]) || gateFor(peer)?.disputed ||
          !Number.isFinite(scores.get(peer)) || i>0 && scores.get(peer)>scores.get(ranked[i-1])) problems.push([id,peer]);
      }
    }
    return {problems,observedBoards,a:partners(['DA_Kaisa19']),b:partners(['DA_Ezreal19']),none:partners([])};
  });
  expect(result.problems).toEqual([]);
  expect(result.none).toEqual([]);
  expect(result.a).not.toEqual(result.b);
  expect(result.observedBoards).toBe(99);
});

test('게임 감지와 화면 이동 후 연습 골드·기물·상점 및 화면별 입력을 독립 복구한다',async({page})=>{
  await page.addInitScript(()=>{
    window.tftgg={
      getPracticeStatus:async()=>({state:sessionStorage.getItem('access') || 'not_detected'}),
      getSettings:async()=>({apiBaseUrl:'http://127.0.0.1:8080'}),getAppInfo:async()=>({version:'test'}),
      getDraft:async()=>null,api:async()=>({ok:false,status:503,data:{}}),
    } as any;
  });
  const status=(state:string)=>page.evaluate(value=>{sessionStorage.setItem('access',value);window.dispatchEvent(new Event('focus'));},state);
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  const lab=async()=>{await page.locator('.extra-navigation summary').click();await click('상황 연습');};
  await page.goto('/');
  await lab();
  await click('비우기');
  await page.locator('.lab-market summary').click();
  await click('합성 예시 채우기');
  await click('1번 카이사 구매');
  await status('game_running');
  await expect(page.locator('.lab-market')).toBeHidden();
  await click('설정');
  await status('not_detected');
  await lab();
  await expect(page.locator('.lab-market summary')).toContainText('47골드');
  await expect(page.getByLabel('연습 상점 2번 칸')).toHaveValue('DA_Kaisa19');
  await expect(page.locator('.lab-board')).toContainText('대기석 1 / 9');
  await click('팀 빌더');
  await click('가져오기');
  const draft=page.getByLabel('가져올 덱 JSON');
  await draft.fill('임시 JSON');
  await status('game_running');
  await expect(draft).toBeHidden();
  await click('설정');
  await status('not_detected');
  await click('공유 덱 열기');
  await page.getByLabel('TFTGG 공유 코드').fill('별도 입력');
  await status('game_running');
  await expect(page.locator('#share-code')).toBeHidden();
  await click('팀 빌더');
  await status('not_detected');
  await expect(draft).toBeVisible();
  await expect(draft).toHaveValue('임시 JSON');
  await page.keyboard.press('Escape');
  await expect(draft).toBeHidden();
  await page.locator('.champion-button').first().click();
  await page.locator('.builder-page [data-cell="0"]').click();
  await expect(page.locator('.builder-page .occupied')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.builder-page .occupied')).toHaveCount(0);
  await click('설정');
  await expect(page.getByLabel('TFTGG 공유 코드')).toBeVisible();
  await expect(page.getByLabel('TFTGG 공유 코드')).toHaveValue('별도 입력');
});

test('홈에서 기존 한 판을 이어 하면 재시작과 자동 공략도 마지막 한 판을 연다',async({page,context})=>{
  await page.goto('/');
  await page.locator('.match-list button').first().click();
  await page.locator('.finder-decks button').first().click();
  await page.getByLabel('공략 라운드').selectOption('4-2');
  await page.getByRole('button',{name:'AI 덱 추천 홈'}).click();
  await page.getByLabel('한 판 단계').selectOption('1');
  await page.reload();
  const auto=await context.newPage();
  await auto.goto('/?guide=1&starter=1&auto=1');
  for (const target of [page,auto]) {
    await expect(target.getByLabel('한 판 단계')).toHaveValue('1');
    await expect(target.locator('.build-home')).toHaveCount(0);
  }
});

test('이전 덱의 삭제 확인과 늦게 도착한 공유 코드가 다른 덱에 표시되지 않는다',async({page})=>{
  await page.addInitScript(releaseId=>{
    const items=['A','B'].map(id=>({id,name:`테스트 덱 ${id}`,releaseId,units:[],notes:'',revision:1}));
    window.tftgg={
      getPracticeStatus:async()=>({state:sessionStorage.getItem('access') || 'not_detected'}),
      getSettings:async()=>({apiBaseUrl:'http://127.0.0.1:8080'}),getAppInfo:async()=>({version:'test'}),
      getDraft:async()=>null,api:async({path,method})=>{
        if(method==='DELETE')sessionStorage.setItem('deleted',path);
        if(!path.startsWith('/api/v1/decks'))return {ok:false,status:503,data:{}};
        if(method==='GET' && path.endsWith('/B') && sessionStorage.getItem('hold-open')){
          await new Promise<void>(resolve=>window.addEventListener('finish-open',()=>resolve(),{once:true}));
        }
        if(method==='POST' && path.endsWith('/B/share')){
          await new Promise<void>(resolve=>window.addEventListener('finish-share',()=>resolve(),{once:true}));
          return {ok:true,status:200,data:{shareCode:'B의 공유 코드'}};
        }
        return {ok:true,status:200,data:items.find(d=>path.endsWith('/'+d.id)) ??
          {items,page:0,totalPages:1,totalElements:2}};
      },
    } as any;
  },library.catalog.releaseId);
  const status=(state:string)=>page.evaluate(value=>{sessionStorage.setItem('access',value);window.dispatchEvent(new Event('focus'));},state);
  const decks=async()=>{
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button',{name:'내 덱',exact:true}).click();
  };
  const open=async(id:string)=>{
    await page.locator('.saved-deck-row').filter({hasText:`테스트 덱 ${id}`}).getByRole('button',{name:'덱 열기'}).click();
    await expect(page.getByRole('textbox',{name:'덱 이름',exact:true})).toHaveValue(`테스트 덱 ${id}`);
  };
  await page.goto('/');
  await decks();
  await open('A');
  await page.getByText('내 덱 삭제',{exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await status('game_running');
  await expect(page.getByRole('dialog')).toBeHidden();
  await decks();
  await status('not_detected');
  await open('B');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(()=>sessionStorage.getItem('deleted'))).toBeNull();
  await page.getByRole('button',{name:'공유',exact:true}).click();
  await page.getByRole('dialog').getByText('계속하기').click();
  await expect(page.getByText('내 덱 삭제',{exact:true})).toBeDisabled();
  await decks();
  await open('A');
  await page.evaluate(()=>window.dispatchEvent(new Event('finish-share')));
  await expect(page.getByText('내 덱 삭제',{exact:true})).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Opposite order: B is already loading when A's suspended confirmation
  // and toolbar become visible again. Neither may start a new share.
  const share=page.getByRole('button',{name:'공유',exact:true});
  await share.click();
  const confirm=page.getByRole('dialog',{name:'이 덱을 공유할까요?'});
  await expect(confirm).toBeVisible();
  await status('game_running');
  await expect(confirm).toBeHidden();
  await page.evaluate(()=>sessionStorage.setItem('hold-open','1'));
  await decks();
  await status('not_detected');
  await page.locator('.saved-deck-row').filter({hasText:'테스트 덱 B'}).getByRole('button',{name:'덱 열기'}).click();
  await page.getByRole('button',{name:'팀 빌더',exact:true}).click();
  await expect(confirm.getByRole('button',{name:'계속하기'})).toBeDisabled();
  await confirm.getByRole('button',{name:'취소'}).click();
  await expect(page.getByLabel('덱 이름',{exact:true})).toHaveValue('테스트 덱 A');
  await expect(share).toBeDisabled();
  await expect(page.getByText('내 덱 삭제',{exact:true})).toBeDisabled();
  await page.evaluate(()=>window.dispatchEvent(new Event('finish-open')));
  await expect(page.getByLabel('덱 이름',{exact:true})).toHaveValue('테스트 덱 B');
  await expect(share).toBeEnabled();
});

test('Electron 실제 창은 덱과 라운드를 받고 게임 중 5인 미리보기가 저장된 2인 단계를 덮지 않는다',async()=>{
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const app=await electron.launch({args:[path.resolve('apps/desktop'),`--test-user-data-dir=${path.resolve('.local/learned-'+Date.now())}`],env});
  try {
    const main=await app.firstWindow();
    await main.locator('.finder-decks button').first().click();
    await main.getByLabel('공략 라운드').selectOption('4-1');
    const title=await main.locator('.build-head h1').innerText();
    const opened=app.waitForEvent('window');
    await main.getByRole('button',{name:'작은 창으로 보기'}).click();
    const small=await opened;
    await expect(small.locator('.build-head h1')).toHaveText(title);
    await expect(small.getByLabel('공략 라운드')).toHaveValue('4-1');
    await expect(small.getByRole('button',{name:'7레벨',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(small.locator('.level-tasks button').first()).toBeDisabled();
    await small.close();
    await main.getByText('덱 다시 고르기').click();
    await main.locator('.match-list button').first().click();
    await app.evaluate(({app:desktop})=>{
      const require=process.mainModule!.require.bind(process.mainModule);
      const {ClientStatusMonitor}=require(require('node:path').join(desktop.getAppPath(),'electron','client-status.cjs'));
      ClientStatusMonitor.prototype.get=async()=>({state:'game_running',gameProcessDetected:true});
    });
    await main.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(main.locator('.deck-finder')).toHaveCount(0);
    await main.getByLabel('한 판 단계').selectOption('1');
    await main.locator('.match-more').click();
    const preview=app.waitForEvent('window');
    await main.getByText('작은 창으로 보기',{exact:true}).click();
    const guide=await preview;
    await expect(guide).toHaveURL(/match=1&preview=1/);
    await expect(guide.locator('.match-list>button')).toHaveCount(5);
    await expect(guide.locator('.match-list>button').first()).toBeDisabled();
    expect(await main.evaluate(key=>JSON.parse(localStorage.getItem(key)!).stage,`tftgg.match.${library.catalog.releaseId}`)).toBe(0);
  } finally {await app.close();}
});
