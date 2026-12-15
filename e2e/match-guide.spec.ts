import { expect, test } from '@playwright/test';
import library from '../apps/desktop/src/guide-library.json' with { type:'json' };

test('한 판 대상 전체에서 단계별 칸, 가격, 장비 착용자와 조합 재료가 유효하다',async({page})=>{
  await page.goto('/');
  const report=await page.evaluate(async()=>{
    const {matchPlan,matchBoard}=await import('/src/match-plan.ts');
    const {guides,champions,items,recipes}=await import('/src/guide-index.ts');
    const plans=['starter',...guides.map(g=>g.deck.id)].map(id=>matchPlan(id)).filter(Boolean);
    const invalid=plans.filter(({units,gear,sizes})=>{
      if (new Set(units.map(u=>u.instanceId)).size!==units.length || sizes.at(-1)!==units.length) return true;
      if (units.some(u=>!(champions.get(u.characterId)?.cost>0))) return true;
      if (gear.some(e=>!units.some(u=>u.instanceId===e.instanceId && u.characterId===e.champion) ||
        !items.has(e.item) || recipes.get(e.item)?.length!==2 || !recipes.get(e.item).every(id=>items.has(id)))) return true;
      return sizes.some((size,stage)=>{
        const cells=matchBoard({stage,flipped:true},units,size).map(u=>u.cell);
        return new Set(cells).size!==size || cells.some(c=>!Number.isInteger(c) || c<0 || c>=28);
      });
    });
    return {count:plans.length,invalid:invalid.map(p=>p.title)};
  });
  expect(report).toEqual({count:1+library.decks.filter(d=>d.unitIds.length>=6).length,invalid:[]});
});

test('한 명이 안 나와도 다음 단계에 누락된 챔피언과 구매 비용이 남는다',async({page})=>{
  await page.goto('/');
  const skip=page.getByRole('button',{name:/중반 명단 먼저 보기/});
  await expect(skip).toHaveCount(0);
  await page.getByRole('button',{name:/나르.*1골드/}).click();
  await skip.click();
  const shop=page.getByRole('region',{name:'구매 목록'});
  await expect(shop).toContainText('남은 비용 9골드');
  await expect(shop.locator('.match-list button:visible')).toHaveCount(4);
  await shop.getByRole('button',{name:/올라프/}).click();
  await expect(shop).toContainText('남은 비용 8골드');
  await expect(shop.locator('.match-list button:visible')).toHaveCount(3);
});

test('직접 배치는 단계마다 따로 보관하고 반전된 칸에서 교환하고 복원한다',async({page})=>{
  await page.setViewportSize({width:320,height:750});
  await page.goto('/');
  const board=page.getByRole('button',{name:'배치 보기'});
  const custom=page.getByRole('button',{name:'B 직접 배치'});
  const cell=(id:number)=>page.locator(`.hex-cell[data-cell="${id}"]`);
  await board.click();
  await custom.click();
  await page.getByRole('button',{name:'좌우 반전'}).click();
  await cell(26).press('Enter');
  await cell(5).press('Space');
  await expect(cell(5)).toHaveAttribute('aria-label',/나르/);
  await expect(cell(26)).toHaveAttribute('aria-label',/올라프/);
  await cell(26).dragTo(cell(14));
  await expect(cell(14)).toHaveAttribute('aria-label',/올라프/);
  await page.getByRole('button',{name:'A 기본'}).click();
  await expect(cell(5)).toHaveAttribute('aria-label',/올라프/);
  await custom.click();
  await page.reload();
  await board.click();
  await expect(custom).toHaveAttribute('aria-pressed','true');
  await expect(cell(5)).toHaveAttribute('aria-label',/나르/);
  await expect(cell(14)).toHaveAttribute('aria-label',/올라프/);
  await page.keyboard.press('Escape');
  await page.getByLabel('한 판 단계').selectOption('1');
  await board.click();
  await expect(custom).toHaveAttribute('aria-pressed','false');
  await expect(cell(5)).toHaveAttribute('aria-label',/올라프/);
  await page.keyboard.press('Escape');
  await page.getByLabel('한 판 단계').selectOption('0');
  await board.click();
  await page.getByRole('button',{name:'B 초기화'}).click();
  await expect(cell(26)).toHaveAttribute('aria-label',/나르/);
});

test('골드 계산기는 구매비를 빼고 리롤과 이자, 부족액을 보여 준다',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.goto('/');
  await page.getByRole('button',{name:'한 판 메뉴'}).click();
  await page.getByRole('button',{name:'골드 계산기'}).click();
  const values=page.locator('.gold-budget dd');
  await expect(values).toHaveText(['2골드','9회','30골드','3골드','0골드']);
  const gold=page.getByLabel('현재 골드');
  await gold.fill('1');
  await expect(values).toHaveText(['2골드','0회','구매 불가','계산 불가','31골드']);
  await gold.fill('-0.5');
  await expect(values).toHaveCount(0);
  await expect(gold).toHaveAttribute('aria-invalid','true');
  await gold.fill('63');
  await page.getByLabel('남기고 싶은 골드').selectOption('50');
  await expect(values).toHaveText(['2골드','5회','51골드','5골드','0골드']);
  expect(await page.locator('dialog').evaluate(d=>d.scrollWidth-d.clientWidth)).toBe(0);
});

test('복기는 선택한 순위와 메모, 미구매 명단을 종료 후에도 남기고 지울 수 있다',async({page})=>{
  await page.goto('/');
  await page.locator('.match-list button').first().click();
  const menu=page.getByRole('button',{name:'한 판 메뉴'});
  await menu.click();
  await page.getByRole('button',{name:'한 판 종료'}).click();
  await page.locator('.match-note summary').click();
  await page.getByLabel('최종 순위').selectOption('3');
  await page.getByLabel('다음 판에 기억할 점').fill('앞줄 보강하기');
  await page.getByRole('button',{name:'복기 저장하고 종료'}).click();
  await expect(page.locator('.match-shop')).toContainText('남은 비용 2골드');
  await page.reload();
  await menu.click();
  await page.getByRole('button',{name:'최근 복기'}).click();
  const note=page.locator('.match-notes article');
  await expect(note).toContainText('3위 · 나르와 올라프');
  await expect(note).toContainText('앞줄 보강하기');
  await expect(note).toContainText('못 모은 챔피언: 올라프');
  await note.getByRole('button',{name:'복기 삭제'}).click();
  await expect(note).toHaveCount(0);
});

test('복기 저장에 실패하면 구매 기록과 입력을 보존하고 재시도 시 최근 10판만 남긴다',async({page})=>{
  await page.goto('/');
  await page.evaluate(key=>{
    const history=Array.from({length:10},(_,i)=>({
      at:Date.now()-1000*(i+1),rank:4,deck:`연습 ${i+1}번`,memo:'',recap:'중반'
    }));
    localStorage.setItem(key,JSON.stringify(history));
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if (k===key) {
        Storage.prototype.setItem=write;
        throw new DOMException('용량 초과','QuotaExceededError');
      }
      write.call(this,k,v);
    };
  },`tftgg.match.${library.catalog.releaseId}.notes`);
  await page.locator('.match-list button').first().click();
  const menu=page.getByRole('button',{name:'한 판 메뉴'});
  await menu.click();
  await page.getByRole('button',{name:'한 판 종료'}).click();
  await page.locator('.match-note summary').click();
  await page.getByLabel('최종 순위').selectOption('2');
  const save=page.getByRole('button',{name:'복기 저장하고 종료'});
  await save.click();
  await expect(page.getByRole('alert')).toContainText('저장하지 못했어요');
  await expect(page.getByLabel('최종 순위')).toHaveValue('2');
  await expect(page.locator('.match-shop')).toContainText('남은 비용 1골드');
  await save.click();
  await menu.click();
  await page.getByRole('button',{name:'최근 복기'}).click();
  const notes=page.locator('.match-notes article');
  await expect(notes).toHaveCount(10);
  await expect(notes.first()).toContainText('2위 · 나르와 올라프');
  await expect(notes.last()).toContainText('연습 9번');
});

test('중복 기물 구매는 독립적이고 착용자를 구분할 수 없는 장비는 배정하지 않는다',async({page})=>{
  const deck=library.decks.find(d=>d.unitIds.filter(id=>id==='DA_Braum19').length===2)!;
  await page.goto('/');
  await page.evaluate(({key,id})=>localStorage.setItem(key,JSON.stringify({
    id,stage:2,bought:[],crafted:[],layouts:{2:{cells:Array(7).fill(0),active:true}}
  })),{key:`tftgg.match.${library.catalog.releaseId}`,id:deck.id});
  await page.reload();
  await page.getByRole('button',{name:/브라움 2/}).click();
  await page.reload();
  await expect(page.getByRole('button',{name:/브라움 1/})).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('button',{name:/브라움 2/})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'배치 보기'}).click();
  await expect(page.locator('.hex-cell.occupied')).toHaveCount(7);
  await expect(page.locator('.hex-cell[aria-label*="브라움"]')).toHaveCount(2);
  await expect(page.locator('.hex-cell[aria-label*="브라움"][aria-label*="장비"]')).toHaveCount(0);
});

test('자동 창이 먼저 열려도 주 창에서 고른 공략이 도착하면 한 번만 이어받는다',async({page,context})=>{
  await page.goto('/');
  const auto=await context.newPage();
  await auto.goto('/?guide=1&starter=1&auto=1');
  await expect(auto.locator('.match-shop')).toBeVisible();
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.guide-result').first().click();
  const title=await page.locator('.library-detail h1').innerText();
  await expect(auto.locator('.library-detail h1')).toHaveText(title);
  await page.getByRole('button',{name:'전체 덱',exact:true}).click();
  await page.locator('.guide-result').nth(1).click();
  await expect(page.locator('.library-detail h1')).not.toHaveText(title);
  await expect(auto.locator('.library-detail h1')).toHaveText(title);
});

test('입문 예시에서 살펴본 단계로 시작하고 저장할 수 없어도 체크를 이어간다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.addInitScript(()=>{
    const setItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if (key.startsWith('tftgg.match.')) throw new DOMException('no space','QuotaExceededError');
      setItem.call(this,key,value);
    };
  });
  await page.goto('/');
  await page.getByRole('button',{name:'다른 덱',exact:true}).click();
  await page.getByRole('button',{name:/배치와 장비 배우기/}).click();
  await page.getByRole('button',{name:'중반 5레벨 배치'}).click();
  await page.getByRole('button',{name:'이 덱으로 한 판'}).click();
  await expect(page.getByRole('alert')).toContainText('이 창에서만 체크');
  await expect(page.locator('.match-list button')).toHaveCount(5);
  await expect(page.locator('.match-shop')).toContainText('남은 비용 10골드');
  await page.locator('.match-list button').first().click();
  await page.getByRole('button',{name:'다른 덱',exact:true}).click();
  await page.locator('.match-banner').click();
  await expect(page.locator('.match-shop')).toContainText('남은 비용 9골드');
});

test('첫 판을 2명부터 7명까지 맞추고 창을 다시 열어 마무리한다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  await expect(page.locator('.library-list,.recommendation-page,.match-board,.match-gear')).toHaveCount(0);
  await expect(page.locator('.match-list button')).toHaveCount(2);
  const shop=page.getByRole('region',{name:'구매 목록'});
  const buy=shop.locator('.match-list button:visible');
  await expect(shop).toContainText('남은 비용 2골드');
  await buy.nth(0).press('Space');
  await expect(shop).toContainText('남은 비용 1골드');
  await buy.nth(0).press('Space');
  await expect(shop).toContainText('남은 비용 2골드');
  await buy.nth(0).click();
  await buy.nth(1).click();
  await page.locator('.next-stage').click();
  await expect(shop).toContainText('남은 비용 8골드');
  await expect(buy).toHaveCount(3);
  await page.locator('.past-buys summary').click();
  await shop.getByRole('button',{name:/나르/}).click();
  await expect(shop).toContainText('남은 비용 9골드');
  await shop.getByRole('button',{name:/나르/}).click();
  await page.getByRole('button',{name:'장비 보기',exact:true}).click();
  const armor=page.getByRole('button',{name:/가고일 돌갑옷.*브라움.*쇠사슬 조끼.*음전자 망토/});
  await armor.click();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'배치 보기'}).click();
  await page.getByRole('button',{name:'좌우 반전'}).click();
  await page.reload();
  await expect(buy).toHaveCount(3);
  await page.getByRole('button',{name:'장비 보기',exact:true}).click();
  await expect(armor).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'배치 보기'}).click();
  await expect(page.getByRole('button',{name:'좌우 반전'})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.hex-cell.occupied')).toHaveCount(5);
  await page.keyboard.press('Escape');
  await expect(shop).toContainText('남은 비용 8골드');
  await page.getByLabel('한 판 단계').selectOption('2');
  await expect(buy).toHaveCount(5);
  await page.getByRole('button',{name:'배치 보기'}).click();
  await expect(page.locator('.hex-cell.occupied')).toHaveCount(7);
  await page.keyboard.press('Escape');
  for (const unit of ['그라가스','브라움','카이사','드레이븐','요릭']) await shop.getByRole('button',{name:new RegExp(unit)}).click();
  await expect(shop).toContainText('덱 완성!');
  await page.getByRole('button',{name:'한 판 종료'}).click();
  await expect(page.getByRole('dialog')).toContainText('7/7명 구매 · 장비 1개');
  await page.keyboard.press('Escape');
  await expect(shop).toContainText('덱 완성!');
  await page.getByRole('button',{name:'한 판 종료'}).click();
  await page.getByRole('button',{name:'기록 지우고 종료'}).click();
  await page.reload();
  await expect(shop).toContainText('남은 비용 2골드');
  await page.getByRole('button',{name:'장비 보기',exact:true}).click();
  await expect(armor).toHaveAttribute('aria-pressed','false');
});

test('추천 장비를 가져오고 진행 중인 한 판을 바꾸기 전에 확인한다',async({page})=>{
  await page.goto('/');
  await page.locator('.match-list button').first().click();
  await page.getByRole('button',{name:'맞춤 추천',exact:true}).click();
  await page.locator('.pivot-starters button').filter({hasText:'베인'}).click();
  await page.locator('.pivot-results>button').first().click();
  await page.locator('.guide-gear').filter({hasText:'죽음의 검'}).first().click();
  await page.getByRole('button',{name:'이 덱으로 한 판'}).click();
  await page.getByRole('button',{name:'취소'}).click();
  await page.getByRole('button',{name:'추천 결과'}).click();
  await page.locator('.match-banner').click();
  await expect(page.locator('.match-shop')).toContainText('남은 비용 1골드');
  await page.getByRole('button',{name:'다른 덱',exact:true}).click();
  await page.locator('.pivot-results>button').first().click();
  await page.locator('.guide-gear').filter({hasText:'죽음의 검'}).first().click();
  await page.getByRole('button',{name:'이 덱으로 한 판'}).click();
  await page.getByRole('button',{name:'덱 바꾸기'}).click();
  await expect(page.locator('.match-list [aria-pressed=true]')).toHaveCount(0);
  await page.getByRole('button',{name:'장비 보기',exact:true}).click();
  await expect(page.locator('.match-gear>button').first()).toContainText('죽음의 검 → 베인');
  await page.keyboard.press('Escape');
  await page.getByLabel('한 판 단계').selectOption('2');
  await page.getByRole('button',{name:'배치 보기'}).click();
  await page.getByRole('button',{name:'베인 죽음의 검 장비 보기'}).click();
  await expect(page.locator('.match-position')).toContainText('죽음의 검 = B.F. 대검 + B.F. 대검');
  await expect(page.locator('.shop-plan')).toContainText('7레벨 이상');
  await page.reload();
  await page.getByRole('button',{name:'장비 보기',exact:true}).click();
  await expect(page.locator('.match-gear>button').first()).toContainText('죽음의 검 → 베인');
});

test('작은 창과 자동 공략에서 동일한 한 판의 구매와 종료를 공유한다',async({page,context})=>{
  await page.goto('/');
  await page.getByLabel('한 판 단계').selectOption('1');
  const opened = page.waitForEvent('popup');
  await page.getByRole('button',{name:'한 판 메뉴'}).click();
  await page.getByRole('button',{name:'작은 창으로 보기'}).click();
  const small = await opened;
  await expect(small.locator('.match-list button')).toHaveCount(5);
  await small.locator('.match-list button').last().click();
  await expect(page.locator('.match-list button').last()).toHaveAttribute('aria-pressed','true');
  const auto = await context.newPage();
  await auto.goto('/?guide=1&starter=1&auto=1');
  await expect(auto.locator('.match-list button').last()).toHaveAttribute('aria-pressed','true');
  await auto.getByRole('button',{name:'한 판 메뉴'}).click();
  await auto.getByRole('button',{name:'한 판 종료'}).click();
  await auto.getByRole('button',{name:'기록 지우고 종료'}).click();
  await expect(page.locator('.match-shop')).toContainText('남은 비용 2골드');
  await expect(small.locator('.match-shop')).toContainText('남은 비용 2골드');
});

test('서버가 꺼져도 재료를 합쳐 착용 예시를 팀 빌더로 옮긴다',async({page})=>{
  await page.route('**/api/**',route=>route.abort());
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'내 기물로 덱 연습'}).click();
  await expect(page.locator('.practice-page')).toContainText('오프라인');
  await page.getByRole('button',{name:'예시로 시작'}).click();
  await page.getByRole('button',{name:'구인수의 격노검 연습에서 조합'}).click();
  await expect(page.locator('.practice-equipped-preview')).toContainText('구인수의 격노검');
  await page.getByRole('button',{name:'팀 빌더에서 열기'}).click();
  await expect(page.locator('.hex-cell.occupied[aria-label*="구인수의 격노검"]')).toHaveCount(1);
});
