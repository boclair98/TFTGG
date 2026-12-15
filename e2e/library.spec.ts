import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const library = JSON.parse(readFileSync('apps/desktop/src/guide-library.json','utf8')) as {decks: {id: string}[]};

test('공략 목록 전체, 별도 창, 검색·빈 결과와 마지막 덱 기억', async ({page}) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/')) requests.push(request.url()); });
  await page.goto('/');
  const rows = page.locator('.guide-result');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await expect(rows.first()).toBeVisible();
  const seen = new Set<string>();
  for (let i = 0; i < library.decks.length; i++) {
    for (const key of await rows.evaluateAll(entries => entries.map(e => e.getAttribute('data-guide')!))) seen.add(key);
    const next = page.getByRole('button', {name:'다음', exact:true});
    if (!(await next.isEnabled())) break;
    await next.click();
  }
  expect(seen).toEqual(new Set(library.decks.map(d => d.id)));
  const input = page.getByRole('searchbox', {name:'공략 검색'});
  await input.fill('없는공략XYZ');
  await expect(rows).toHaveCount(0);
  await page.getByText('검색 초기화').click();
  await expect(input).toBeFocused();
  await input.fill('베인 구인수');
  await rows.first().press('Enter');
  const heading = await page.locator('.library-detail h1').innerText();
  await expect(page.locator('.guide-gear').first()).toBeVisible();
  const opened = page.waitForEvent('popup');
  await page.getByText('작은 창으로 보기').click();
  const popup = await opened;
  await expect(popup.locator('.library-detail h1')).toHaveText(heading);
  await popup.close();
  await page.reload();
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await expect(rows.first()).toBeVisible();
  await page.getByRole('button',{name:/지난 덱 이어 보기/}).click();
  await expect(page.locator('.library-detail h1')).toHaveText(heading);
  await page.getByText('전체 덱', {exact:true}).click();
  await expect(rows.first()).toBeVisible();
  expect(requests).toHaveLength(0);
});

test('기물 없이 아이템만으로도 모든 관측 조합을 비교한다', async ({page}) => {
  await page.goto('/');
  await page.getByText('더보기',{exact:true}).click();
  await page.getByText('내 기물로 덱 연습').click();
  await page.getByText('재료·아이템 추가').click();
  await page.getByRole('searchbox', { name:'연습 아이템 검색' }).fill('구인수의 격노검');
  await page.getByRole('button', {name:'구인수의 격노검 추가',exact:true}).click();
  await expect(page.locator('.practice-candidate').first()).toContainText('장비 1종 일치');
  await expect(page.locator('.practice-board-pane .hex-cell.occupied').first()).toBeVisible();
  await page.getByText('팀 빌더에서 열기').click();
  await expect(page.getByRole('textbox', {name:'덱 이름',exact:true})).toBeVisible();
});

test('기물만으로 먼저 여섯 개를 추리면 놓쳤던 장비 일치와 앞뒤 배치', async ({ page }) => {
  // In the bundled KR sample only roster #8 of 27 Ahri rosters has this emblem.
  await page.goto('/');
  await page.getByText('더보기',{exact:true}).click();
  await page.getByText('내 기물로 덱 연습').click();
  await page.getByRole('searchbox', {name: '연습 기물 검색'}).fill('아리');
  await page.getByRole('button', {name:'아리 4코스트 추가', exact:true}).first().click();
  await expect(page.locator('.practice-candidate').first()).toBeVisible();
  await page.getByText('재료·아이템 추가').click();
  await page.getByRole('searchbox',{name:'연습 아이템 검색'}).fill('비전 마법사 상징');
  await page.getByRole('button',{name:'비전 마법사 상징 추가',exact:true}).first().click();
  await expect(page.locator('.practice-candidate').first()).toContainText('장비 1종 일치');
  const board = page.locator('.practice-board-pane');
  await expect(board.getByRole('button', { name: /^4행 .*아리,/ })).toBeVisible();
  await expect(board.getByRole('button', { name: /^1행 .*브라움,/ })).toBeVisible();
  await page.screenshot({path: '.local/all-guides/practice-fixed.jpg', quality: 90});
});
