import { expect, test } from '@playwright/test';

const auto='/?guide=1&starter=1&auto=1';

test('첫 화면에서 장비와 챔피언으로 추천받고 단계별 배치를 본 뒤 조건을 복원한다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const pivot=page.locator('.browse-caption .pivot');
  await pivot.locator('summary').click();
  await pivot.getByLabel('완성 아이템 추가').fill('구인수');
  await pivot.locator('.pivot-members button').filter({hasText:'구인수의 격노검 +'}).click();
  const top=pivot.locator('.pivot-results button').first();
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
  await page.getByRole('button',{name:'전체 덱',exact:true}).click();
  await expect(top).toContainText('유지 · 카이사');
  await expect(top).toContainText('구인수의 격노검');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});

test('남길 기물과 조합 재료로 덱을 바꾼 후 게임 시작 시 착용자와 배치를 연다',async({page})=>{
  await page.goto('/');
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

test('추천은 비정상 2명 덱을 빼고 재료·완성품 착용자와 접기 후 입력을 유지한다',async({page})=>{
  await page.goto('/');
  const pivot=page.locator('.browse-caption .pivot');
  await pivot.locator('summary').click();
  await pivot.getByLabel('다른 기물 추가').fill('그라가스');
  await pivot.getByRole('button',{name:'그라가스 +',exact:true}).click();
  const top=pivot.locator('.pivot-results button').first();
  await expect(top).toContainText('추가 ·');
  await expect(top).not.toContainText('관측 1회');
  await pivot.locator('summary').click();
  await pivot.locator('summary').click();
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
});
