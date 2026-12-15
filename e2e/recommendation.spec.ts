import {expect, test, type Page} from '@playwright/test';

async function recommend(page:Page) {
  await page.getByRole('button',{name:'맞춤 추천',exact:true}).click();
  return page.getByRole('region',{name:'경기 전 덱 추천'});
}

test('초성으로 검색하고 방향키로 고른 뒤 재료별 완성품과 추천을 확인한다', async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  const picks=await recommend(page);
  const field=picks.getByLabel('다른 기물 추가');
  await field.fill('ㅋㅇㅅ');
  await field.press('ArrowDown');
  const choice=picks.getByRole('button',{name:'카이사 +',exact:true});
  await expect(choice).toBeFocused();
  await choice.press('Escape');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await field.fill('ㅋㅇㅅ');
  await field.press('Enter');
  const top=picks.locator('.pivot-results>button').first();
  await expect(top).toBeInViewport({ratio:1});
  await expect(picks.locator('.pivot-related')).toContainText('구인수의 격노검');
  const edit=picks.getByRole('button',{name:'조건 추가'});
  await edit.click();
  await picks.getByRole('button',{name:'곡궁',exact:true}).click();
  const rod=picks.getByRole('button',{name:'쓸데없이 큰 지팡이',exact:true});
  await expect(rod).toContainText('구인수의 격노검');
  await rod.click();
  await expect(top).toContainText('구인수의 격노검 → 카이사');
  await expect(edit).toHaveAttribute('aria-expanded','false');
  await edit.click();
  await picks.getByRole('button',{name:'두 번째 재료 변경'}).click();
  await expect(rod).toBeVisible();
  await expect(picks.getByRole('button',{name:'곡궁',exact:true})).toHaveAttribute('aria-pressed','true');
  await rod.click();
  await edit.click();
  const gear=picks.getByLabel('완성 아이템 추가');
  await gear.fill('ㄱㅇㅅ');
  await picks.getByRole('button',{name:'구인수의 격노검 +',exact:true}).click();
  await expect(picks.locator('.pivot-selection button').filter({hasText:'구인수의 격노검'})).toHaveCount(1);
  await expect(picks.getByRole('button',{name:'재료 지우기'})).toContainText(/곡궁.*지팡이/);
  await expect(top.locator('.pivot-item')).toHaveCount(1);
  await picks.getByRole('button',{name:'전체 초기화'}).click();
  await expect(picks.locator('.pivot-starters button')).toHaveCount(3);
});

test('가격별 초상화와 아이템 목록으로 선택하고 결과가 없는 조합을 바로 수정한다',async({page})=>{
  await page.goto('/');
  const picks=await recommend(page);
  const gallery=page.getByRole('dialog');
  const open=picks.getByRole('button',{name:'챔피언 전체 보기'});
  await open.press('Enter');
  await gallery.getByRole('button',{name:'4골드'}).click();
  await expect(gallery.getByRole('button',{name:'베인',exact:true})).toBeVisible();
  await expect(gallery.getByRole('button',{name:'올라프',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await gallery.getByRole('button',{name:'릴리아',exact:true}).click();
  await picks.getByRole('button',{name:'완성 아이템 전체 보기'}).click();
  await gallery.getByRole('button',{name:'구인수의 격노검',exact:true}).click();
  await expect(picks).toContainText('조건에 맞는 덱이 없어요');
  await picks.getByRole('button',{name:'완성 아이템만으로 찾기'}).click();
  await expect(picks.locator('.pivot-results>button').first()).toContainText('구인수의 격노검');
  await expect(picks.getByRole('button',{name:'릴리아 빼기'})).toHaveCount(0);
});

test('작은 화면에서 추천 두 개와 배치판이 보이고 저장한 덱의 장비와 포커스를 복원한다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  const picks=await recommend(page);
  await picks.locator('.pivot-starters button').filter({hasText:'베인'}).click();
  await page.evaluate(()=>document.fonts.ready);
  const cards=picks.locator('.pivot-results>button');
  await expect(cards.nth(1)).toBeInViewport({ratio:1});
  await cards.first().click();
  await expect(page.locator('.battlefield-scroll')).toBeInViewport({ratio:1});
  const quick=page.locator('.quick-item');
  await quick.click();
  const modal=page.getByRole('dialog',{name:'베인 장비와 조합법'});
  await modal.getByRole('button',{name:/죽음의 검/}).click();
  await expect(quick).toBeFocused();
  await expect(quick).toContainText('죽음의 검');
  const save=page.getByRole('button',{name:'즐겨찾기',exact:true});
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'추천 결과'}).click();
  await expect(cards.first()).toBeFocused();
  await cards.nth(2).press('Enter');
  await page.getByRole('button',{name:'추천 결과'}).click();
  await expect(cards.nth(2)).toBeFocused();
  await page.reload();
  await recommend(page);
  const saved=page.getByRole('button',{name:/즐겨찾기.*1/});
  await saved.click();
  await page.getByRole('dialog').getByRole('button',{name:/전쟁기계 베인/}).click();
  await expect(quick).toContainText('죽음의 검');
  await save.click();
  await page.getByRole('button',{name:'추천 결과'}).click();
  await expect(save).toBeFocused();
  await save.click();
  await expect(page.getByRole('dialog')).toContainText('이 기기에 저장');
});

test('메타 덱에서도 한국어 초성을 조합해 착용자와 장비를 찾는다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.getByRole('searchbox',{name:'공략 검색'}).fill('ㅂㅇ ㄱㅇㅅ');
  const first=page.locator('.guide-result').first();
  await expect(first.locator('[data-match=true] .lineup-name')).toHaveText('베인');
  await first.click();
  await expect(page.locator('.guide-gear').first()).toContainText('구인수의 격노검');
});
