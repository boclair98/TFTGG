import { expect, test } from '@playwright/test';
import type { Catalog, CompositionPage } from '../apps/desktop/src/types';

const api = 'http://127.0.0.1:8080';

test('초보자 덱 연습에서 기물 중복, 조회 복구와 작성 중인 덱 보호', async ({ page, request }) => {
  const catalog = await (await request.get(`${api}/api/v1/catalog`)).json() as Catalog;
  const observations = await (await request.get(`${api}/api/v1/compositions?page=0&size=100&sort=sample`)).json() as CompositionPage;
  const observed = observations.items.find(row => row.setNumber === catalog.setNumber);
  if (!observed) throw new Error('현재 세트의 실제 관측 자료가 필요합니다.');
  const owned = catalog.champions.find(unit => unit.id === observed.unitIds[0]);
  if (!owned) throw new Error('관측 기물과 카탈로그가 달라요.');

  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
  await page.locator('.composition-row').first().waitFor();
  await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
  const draftName = '아직 저장하지 않은 연습 덱';
  await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill(draftName);
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
  await page.getByRole('button', { name: '내 기물로 덱 연습', exact: true }).click();
  await expect(page.getByRole('heading', { name: '기물이나 아이템을 골라 보세요', exact: true })).toBeVisible();

  const pageIndex = observations.totalPages > 1 ? 1 : 0;
  const unavailable = new RegExp(`/api/v1/compositions\\?page=${pageIndex}&size=100&`);
  await page.route(unavailable, route => route.fulfill({ status: 503, json: { message: '검증용 조합 조회 오류' } }));
  await page.getByRole('searchbox', { name: '연습 기물 검색', exact: true }).fill(owned.name);
  const option = page.getByRole('button', { name: `${owned.name}${owned.cost === null ? '' : ` ${owned.cost}코스트`} 추가`, exact: true }).first();
  await option.click();
  await option.click();
  await expect(page.getByRole('alert')).toContainText('검증용 조합 조회 오류');
  await expect(page.getByRole('region', { name: '내 기물', exact: true })).toContainText('×2');
  await expect(page.getByRole('button', { name: '내 기물만 배치', exact: true })).toBeEnabled();

  await page.unroute(unavailable);
  await page.getByRole('button', { name: '다시 비교', exact: true }).click();
  await expect(page.getByRole('heading', { name: '배치 예시', exact: true })).toBeVisible();
  await expect(page.locator('.practice-plan .hex-cell')).toHaveCount(28);
  await expect(page.getByRole('button', { name: '팀 빌더에서 열기', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '팀 빌더에서 열기', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '작성 중인 덱을 바꿀까요?', exact: true });
  await expect(confirmation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirmation).not.toBeVisible();
  await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '덱 이름', exact: true })).toHaveValue(draftName);

  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
  await page.getByRole('button', { name: '내 기물로 덱 연습', exact: true }).click();
  await expect(page.getByRole('region', { name: '내 기물', exact: true })).toContainText('×2');
  await page.getByRole('button', { name: '내 기물만 배치', exact: true }).click();
  await confirmation.getByRole('button', { name: '계속하기', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '덱 이름', exact: true })).toHaveValue('연습 배치 예시');
  await expect(page.locator('.hex-cell.occupied')).toHaveCount(2);
});

test('세트 19 예시에서 바로 비교하고 정확한 재료로 아이템을 조합', async ({ page }) => {
  const listRequests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/compositions' && url.searchParams.get('size') === '100') listRequests.push(url.toString());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '내 기물로 덱 연습', exact: true }).click();
  await page.getByRole('button', { name: '예시로 시작', exact: true }).click();
  const input = page.getByRole('region', { name: '남는 아이템', exact: true });
  await expect(input).toContainText('곡궁');
  await expect(input).toContainText('쓸데없이 큰 지팡이');
  const items = page.getByRole('region', { name: '아이템 조합', exact: true });
  await expect(items.getByRole('heading', { name: '만들 수 있는 아이템', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '배치 예시', exact: true })).toBeVisible();
  const initialRequests = listRequests.length;
  expect(initialRequests).toBeGreaterThanOrEqual(1);

  await items.getByRole('button', { name: '구인수의 격노검 연습에서 조합', exact: true }).click();
  await expect(input).toContainText('구인수의 격노검');
  await expect(input).not.toContainText('곡궁');
  await expect(input).not.toContainText('쓸데없이 큰 지팡이');
  await expect(items.getByText('구인수의 격노검 조합 완료', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '배치 예시', exact: true })).toBeVisible();
  expect(listRequests.length).toBe(initialRequests);

  await items.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect(input).toContainText('곡궁');
  await expect(input).not.toContainText('구인수의 격노검');
  await input.getByRole('button', { name: '곡궁 한 개 빼기', exact: true }).click();
  await expect(items.getByRole('button', { name: '구인수의 격노검 연습에서 조합', exact: true })).not.toBeVisible();
  await expect(items.getByRole('heading', { name: '재료 하나가 더 필요한 아이템', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '배치 예시', exact: true })).toBeVisible();
  expect(listRequests.length).toBe(initialRequests);
});
