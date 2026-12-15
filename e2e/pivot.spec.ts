import { expect, test } from '@playwright/test';

const auto='/?guide=1&starter=1&auto=1';

test('첫 화면에서 장비와 챔피언으로 추천받고 단계별 배치를 본 뒤 조건을 복원한다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'맞춤 추천',exact:true}).click();
  const pivot=page.locator('.recommendation-page .pivot');
  await pivot.getByLabel('완성 아이템 추가').fill('구인수');
  await pivot.locator('.pivot-members button').filter({hasText:'구인수의 격노검 +'}).click();
  const top=pivot.locator('.pivot-results > button').first();
  await expect(top).toContainText('장비 1/1개');
  await pivot.getByLabel('다른 기물 추가').fill('카이사');
  await pivot.locator('.pivot-members button').filter({hasText:'카이사 +'}).click();
  await expect(top).toContainText('유지 · 카이사');
  await expect(top).toContainText('구인수의 격노검 → 카이사');
  await top.click();
  await expect(page.locator('.guide-gear').first()).toContainText('구인수의 격노검');
  const stages=page.locator('.stage-plan button');
  for(const [i,size] of [4,6].entries()){
    await stages.nth(i).click();
    await expect(page.locator('.occupied')).toHaveCount(size);
  }
  await stages.last().click();
  await expect(page.locator('.field-next')).toHaveCount(0);
  await page.getByRole('button',{name:'추천 결과',exact:true}).click();
  await expect(top).toContainText('유지 · 카이사');
  await expect(top).toContainText('구인수의 격노검');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});

test('남길 기물과 조합 재료로 덱을 바꾼 후 게임 시작 시 착용자와 배치를 연다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').nth(1).press('Enter');
  const first=page.locator('.library-detail h1');
  const title=await first.innerText();
  const pivot=page.locator('.pivot');
  await pivot.locator('summary').press('Space');
  await expect(pivot.locator('.pivot-members button[aria-pressed=true]')).toHaveCount(4);
  await pivot.getByText('모두 빼기').click();
  await expect(pivot.locator('.pivot-results button')).toHaveCount(0);
  const add=pivot.getByRole('searchbox');
  await add.fill('없는기물');
  await expect(pivot).toContainText('추가할 기물이 없어요');
  await add.fill('카이사');
  await pivot.getByRole('button',{name:/카이사/}).first().press('Enter');
  await pivot.getByRole('button',{name:'곡궁',exact:true}).click();
  await pivot.getByRole('button',{name:'쓸데없이 큰 지팡이',exact:true}).click();
  const top=pivot.locator('.pivot-results button').first();
  await expect(top).toContainText('구인수의 격노검');
  await expect(top).toContainText('유지 · 카이사');
  await top.press('Enter');
  const target=await first.innerText();
  expect(target).not.toBe(title);
  await expect(page.locator('.guide-gear').first()).toContainText('구인수의 격노검');
  await page.getByRole('button',{name:'이전 덱'}).click();
  await expect(first).toHaveText(title);
  await expect(page.locator('.occupied')).toHaveCount(4);
  await expect(pivot.locator('.pivot-formula')).toContainText('구인수의 격노검');
  const retained=pivot.locator('.pivot-members button[aria-pressed=true]');
  await expect(retained).toHaveCount(1);
  await expect(retained).toHaveAccessibleName('카이사');
  await expect(top).toContainText('구인수의 격노검 → 카이사');
  await page.getByRole('button',{name:'이전 덱'}).click();
  await page.goto(auto);
  await expect(first).toHaveText(target);
  await expect(page.locator('.guide-gear').first()).toContainText('구인수의 격노검');
  await expect(pivot).toHaveCount(0);
  await page.getByRole('button',{name:'전체 덱',exact:true}).click();
  await page.reload();
  await expect(page.locator('.opening-picks button')).toHaveCount(3);
});

test('입문 배치가 바뀌면 추천 기물을 갱신하고 비교 후에도 재료를 유지한다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').first().click();
  const pivot=page.locator('.pivot');
  const summary=pivot.locator('summary');
  const selected=pivot.locator('.pivot-members button[aria-pressed=true]');
  await summary.click();
  await expect(selected).toHaveCount(2);
  await pivot.getByRole('button',{name:'곡궁',exact:true}).click();
  await pivot.getByRole('button',{name:'쓸데없이 큰 지팡이',exact:true}).click();
  await page.getByRole('button',{name:'중반 5레벨 배치'}).click();
  await expect(selected).toHaveCount(5);
  await pivot.locator('.pivot-results button').first().click();
  await page.getByRole('button',{name:'이전 덱'}).click();
  await expect(selected).toHaveCount(5);
  await expect(pivot.locator('.pivot-formula')).toContainText('구인수의 격노검');
  await summary.click();
  await page.getByRole('button',{name:'완성 7레벨 배치'}).click();
  await summary.click();
  await expect(selected).toHaveCount(7);
  await expect(pivot.locator('.pivot-formula')).toContainText('구인수의 격노검');
});

test('입문 단계 복원, 재료 중복 선택과 접근 불가 시 비교 중단',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').first().click();
  await page.getByRole('button',{name:'중반 5레벨 배치'}).press('Enter');
  const summary=page.locator('.pivot summary');
  await summary.press('Enter');
  const sword=page.locator('.pivot-parts button').first();
  await sword.click(); await sword.click();
  await expect(page.locator('.pivot-formula')).toContainText('죽음의 검');
  await sword.press('Escape');
  await expect(summary).toBeFocused();
  await page.evaluate(()=>Object.defineProperty(window,'tftgg',{value:{getPracticeStatus:async()=>({tftClientDetected:true})}}));
  await summary.press('Enter');
  await expect(page.locator('.pivot')).toContainText('게임이 종료된');
  await expect(page.locator('.pivot-results')).toHaveCount(0);
  await page.goto(auto);
  await expect(page.locator('.occupied')).toHaveCount(5);
  await expect(page.locator('.pivot')).toHaveCount(0);
});

test('기물 합류와 반전만 움직이고 동작 줄이기 설정을 지킨다',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').nth(1).click();
  await page.locator('.occupied').first().waitFor();
  const changes=()=>page.locator('.battlefield').evaluate(el=>el.getAnimations({subtree:true}).filter(a=>!(a instanceof CSSAnimation || a instanceof CSSTransition)).length);
  await page.getByRole('button',{name:'5명',exact:true}).click();
  await expect(page.locator('.field-tools')).toContainText('합류');
  expect(await changes()).toBeGreaterThan(0);
  await page.locator('.flip-field').click();
  expect(await changes()).toBeGreaterThan(0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('.flip-field').click();
  expect(await changes()).toBe(0);
});

test('추천은 비정상 2명 덱을 빼고 재료·완성품 착용자와 탭 이동 후 입력을 유지한다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'맞춤 추천',exact:true}).click();
  const pivot=page.locator('.recommendation-page .pivot');
  await pivot.getByLabel('다른 기물 추가').fill('그라가스');
  await pivot.getByRole('button',{name:'그라가스 +',exact:true}).click();
  const top=pivot.locator('.pivot-results > button').first();
  await expect(top).toContainText('추가 ·');
  await expect(top).not.toContainText('관측 1회');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.getByRole('button',{name:'맞춤 추천',exact:true}).click();
  await expect(pivot.locator('.pivot-members button[aria-pressed=true]')).toContainText('그라가스');
  await pivot.getByText('모두 빼기').click();
  await pivot.getByLabel('다른 기물 추가').fill('나르');
  await pivot.getByRole('button',{name:'나르 +',exact:true}).click();
  await pivot.getByRole('button',{name:'쇠사슬 조끼',exact:true}).click();
  await pivot.getByRole('button',{name:'음전자 망토',exact:true}).click();
  await expect(top).toContainText('가고일 돌갑옷 → 나르');
  const craftTopTitle=await top.locator('strong').first().innerText();
  await pivot.getByRole('button',{name:'재료 지우기'}).click();
  await pivot.getByLabel('완성 아이템 추가').fill('가고일');
  await pivot.getByRole('button',{name:'가고일 돌갑옷 +',exact:true}).click();
  await expect(top).toContainText('가고일 돌갑옷 → 나르');
  expect((await top.locator('strong').first().innerText()).split(' ')[0]).toBe(craftTopTitle.split(' ')[0]);
  await pivot.getByRole('button',{name:'쇠사슬 조끼',exact:true}).click();
  await pivot.getByRole('button',{name:'음전자 망토',exact:true}).click();
  await expect(top.locator('.pivot-item')).toHaveCount(1);
  await pivot.getByRole('button',{name:'전체 초기화'}).click();
  await expect(top).toHaveCount(0);
  await expect(pivot.locator('[aria-pressed=true]')).toHaveCount(0);
});

test('직접 뺀 기물과 추가한 기물을 유지하고 합류할 때 중복하지 않는다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').first().click();
  const pivot=page.locator('.pivot');
  await pivot.locator('summary').click();
  await pivot.getByRole('button',{name:'나르',exact:true}).click();
  await pivot.getByLabel('다른 기물 추가').fill('카이사');
  await pivot.getByRole('button',{name:'카이사 +',exact:true}).click();
  await page.getByRole('button',{name:'중반 5레벨 배치'}).click();
  await expect(pivot.getByRole('button',{name:'나르',exact:true})).toHaveAttribute('aria-pressed','false');
  await expect(pivot.locator('.pivot-members button[aria-pressed=true]')).toHaveCount(4);
  await expect(pivot.getByText('남길 기물 4명')).toBeVisible();
});

test('조합 결과와 보유 장비를 중복 가산하지 않고 장갑은 한 명의 슬롯을 독점한다',async({page})=>{
  await page.goto('/');
  const errors=await page.evaluate(async()=>{
    const {pivotOptions}=await import('/src/components/GuidePivot.tsx');
    const {recipes,guides}=await import('/src/guide-index.ts');
    const errors:string[]=[];
    for (const guide of guides) {
      const gloves=guide.gear.find((entry:any)=>entry.item.includes('ThiefsGloves'));
      if (!gloves) continue;
      const owned=guide.gear.map((e:any)=>e.item);
      const part=recipes.get(gloves.item)?.[0];
      for (const option of pivotOptions('',[gloves.champion],part,gloves.item,owned)) {
        if (option.retainedWearers!==option.badges.filter((e:any)=>e.champion===gloves.champion).length) errors.push('duplicate');
        const slots=new Map<string,number>();
        for (const e of option.badges) {
          const count=(slots.get(e.champion)??0)+(e.item.includes('ThiefsGloves')?3:1);
          if (count>3) errors.push(e.champion);
          slots.set(e.champion,count);
        }
      }
    }
    return errors;
  });
  expect(errors).toEqual([]);
});

test('서버 없이 반전한 4명 배치를 빌더로 옮기고 편집 중인 덱을 보호한다',async({page})=>{
  await page.route('**/api/v1/catalog**',route=>route.abort());
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').nth(1).click();
  await page.locator('.flip-field').click();
  const occupied=()=>page.locator('.battlefield .hex-cell').evaluateAll(cells=>cells.flatMap((c,i)=>c.classList.contains('occupied')?[i]:[]));
  const cells=await occupied();
  expect(cells).toHaveLength(4);
  await page.getByRole('button',{name:'현재 배치로 팀 빌더 열기'}).click();
  await expect(page.locator('.board-panel .occupied')).toHaveCount(4);
  expect(await occupied()).toEqual(cells);
  const title=page.getByRole('textbox',{name:'덱 이름',exact:true});
  await title.fill('수정 중');
  await page.getByRole('button',{name:'덱 저장',exact:true}).click();
  const exported=JSON.parse(await page.locator('#export-json').inputValue());
  expect(exported.deck.units.map((u:{cell:number})=>u.cell).sort((a:number,b:number)=>a-b)).toEqual(cells);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.opening-picks button').nth(2).click();
  await page.getByRole('button',{name:'현재 배치로 팀 빌더 열기'}).click();
  await expect(page.getByRole('dialog',{name:'작성 중인 덱을 바꿀까요?'})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'팀 빌더',exact:true}).click();
  await expect(title).toHaveValue('수정 중');
});
