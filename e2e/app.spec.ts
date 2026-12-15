import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const API = 'http://127.0.0.1:8080';
async function ready(page) {
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
  await expect(page.getByRole('heading', { name: '덱 탐색', exact: true })).toBeVisible();
  await expect(page.locator('.composition-row').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => { await document.fonts.ready; });
  expect(await page.evaluate(() => [...document.fonts].some(face => face.family.includes('Pretendard') && face.status === 'loaded'))).toBe(true);
}
async function editNotes(page, text) {
  const input = page.getByRole('textbox', { name: '플레이 메모' });
  if (!await input.isVisible()) await page.locator('.notes-panel summary').click();
  await input.fill(text);
}
async function openTools(page) {
  if (!await page.getByRole('button', { name: '내보내기', exact: true }).isVisible()) {
    await page.getByRole('button', { name: '덱 도구', exact: true }).click();
  }
}
async function noPageOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const badControls = await page.locator('button,input,textarea,select').evaluateAll(elements => elements.filter(element => {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height || element.closest('.battlefield-scroll') || element.closest('dialog:not([open])')) return false;
    return rect.left < -1 || rect.right > innerWidth + 1;
  }).map(element => element.getAttribute('aria-label') || element.textContent?.trim()).slice(0, 8));
  expect(badControls).toEqual([]);
}

for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
  test(`실제 데이터 탐색·보드 레이아웃 ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport); await ready(page); await noPageOverflow(page);
    await mkdir('.local/ui-checks', { recursive: true });
    await page.screenshot({ path: `.local/ui-checks/explore-${viewport.width}.png` });
    await page.getByRole('button', { name: '관측 상세', exact: true }).first().click();
    const detail = page.getByRole('dialog', { name: '관측 조합 상세' });
    await expect(detail.getByRole('heading', { name: '최종 순위 분포' })).toBeVisible();
    await expect(detail.getByRole('button', { name: '기물 구성 가져오기', exact: true })).toBeInViewport();
    if (viewport.width <= 390) {
      const bounds = await detail.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(viewport.width - 1);
      expect(await detail.locator('.placement-columns small').evaluateAll(values => values.every(value =>
        value.getBoundingClientRect().height <= Number.parseFloat(getComputedStyle(value).lineHeight) + 1))).toBe(true);
    }
    await noPageOverflow(page);
    await page.screenshot({ path: `.local/ui-checks/insights-${viewport.width}.png` });
    await page.keyboard.press('Escape');
    await expect(detail).not.toBeVisible();
    await expect(page.getByRole('button', { name: '관측 상세', exact: true }).first()).toBeFocused();
    await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
    await expect(page.getByRole('heading', { name: '배치 보드', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await noPageOverflow(page);
    await page.screenshot({ path: `.local/ui-checks/builder-${viewport.width}.png`, fullPage: true });
    await page.getByRole('searchbox', { name: '기물 검색', exact: true }).fill('존재하지않는기물검색');
    await expect(page.getByText('검색 결과가 없어요.', { exact: false })).toBeVisible();
    if (viewport.width === 390) await page.screenshot({ path: '.local/ui-checks/empty-search-390.png' });
  });
}

test('탐색 검색·전체 페이지·빈 결과와 키보드', async ({ page, request }) => {
  await ready(page);
  const compositions = await (await request.get(`${API}/api/v1/compositions?page=0&size=20`)).json();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await expect(page.getByText(`2 / ${compositions.totalPages}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: '기물로 덱 탐색' })).toHaveCount(0);
  await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
  await page.getByRole('button', { name: '덱 검색 열기', exact: true }).click();
  await page.getByRole('searchbox', { name: '기물로 덱 탐색' }).fill('나서스');
  await page.getByRole('searchbox', { name: '기물로 덱 탐색' }).press('Enter');
  await expect(page.getByRole('searchbox', { name: '관측 조합 검색' })).toHaveValue('나서스');
  await expect(page.locator('.composition-row').first()).toBeVisible();
  await page.getByRole('searchbox', { name: '관측 조합 검색' }).fill('존재하지않는조합검색');
  await page.getByRole('searchbox', { name: '관측 조합 검색' }).press('Enter');
  await expect(page.getByRole('heading', { name: '검색 결과가 없어요' })).toBeVisible();
  await page.getByRole('button', { name: '공유 덱 열기', exact: true }).click();
  const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: '공유 덱 열기', exact: true })).toBeFocused();
});

test('실제 DB 저장·중복 기물·장비·공유·충돌 입력 보존·JSON', async ({ page, request }) => {
  await ready(page);
  const catalog = await (await request.get(`${API}/api/v1/catalog`)).json();
  const title = `UI 검증 ${Date.now()}`;
  await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
  await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill(title);
  await page.getByRole('searchbox', { name: '기물 검색', exact: true }).fill(catalog.champions[0].name);
  for (const col of [1, 2]) {
    await page.locator('.champion-button').first().click();
    await page.getByRole('button', { name: new RegExp(`^1행 ${col}열`) }).click();
  }
  await page.getByRole('button', { name: /^1행 1열/ }).click();
  await page.getByRole('button', { name: '2성', exact: true }).click();
  await page.getByRole('combobox', { name: '추가할 장비' }).selectOption(catalog.items[0].id);
  await page.getByRole('button', { name: '장비 추가', exact: true }).click();
  await page.locator('.champion-button').first().click();
  await page.getByRole('button', { name: '준비 영역에 추가', exact: true }).click();
  await editNotes(page, '초반 구성과 대체 기물 · UI 통합 검증');
  await page.getByRole('button', { name: '덱 저장', exact: true }).click();
  await expect(page.getByText('서버에 저장됨', { exact: true })).toBeVisible();
  const token = await page.evaluate(() => localStorage.getItem('tftgg.workspace:http://127.0.0.1:8080'));
  expect(Boolean(token)).toBe(true);
  const headers = { Authorization: `Bearer ${token}` };
  try {
    await openTools(page);
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    const exported = JSON.parse(await page.getByRole('textbox', { name: '덱 내보내기 JSON' }).inputValue());
    expect(exported.deck.units).toHaveLength(3);
    expect(new Set(exported.deck.units.map(unit => unit.characterId)).size).toBe(1);
    expect(exported.deck.units.find(unit => unit.cell === 0).starLevel).toBe(2);
    expect(exported.deck.units.find(unit => unit.cell === 0).itemIds).toEqual([catalog.items[0].id]);
    expect(exported.deck.units.some(unit => unit.cell === null)).toBe(true);
    await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('button', { name: '공유', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '계속하기' }).click();
    const shareCode = await page.getByRole('textbox', { name: '공유 코드', exact: true }).inputValue();
    await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('button', { name: '공유 덱 열기', exact: true }).click();
    await page.getByRole('textbox', { name: 'TFTGG 공유 코드', exact: true }).fill(shareCode);
    await page.getByRole('dialog').getByRole('button', { name: '공유 덱 열기', exact: true }).click();
    await expect(page.getByText('공유 덱 · 읽기 전용', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '덱 이름', exact: true })).toHaveAttribute('readonly', '');
    await page.screenshot({ path: '.local/ui-checks/shared-readonly-1440.png' });
    await page.getByRole('button', { name: '복사해 편집', exact: true }).click();
    await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill(`${title} 사본`);
    await page.getByRole('button', { name: '덱 저장', exact: true }).click();
    await expect(page.getByText('서버에 저장됨', { exact: true })).toBeVisible();
    const rows = await (await request.get(`${API}/api/v1/decks?size=100`, { headers })).json();
    const copy = rows.items.find(deck => deck.name === `${title} 사본`);
    expect(Boolean(copy)).toBe(true);
    const external = { ...exported.deck, name: copy.name, notes: '다른 창의 저장', revision: copy.revision };
    expect((await request.put(`${API}/api/v1/decks/${copy.id}`, { headers, data: external })).status()).toBe(200);
    await editNotes(page, '충돌이 나도 이 입력은 유지');
    await page.getByRole('button', { name: '덱 저장', exact: true }).click();
    await expect(page.locator('.conflict-box')).toBeVisible();
    await expect(page.getByRole('textbox', { name: '플레이 메모' })).toHaveValue('충돌이 나도 이 입력은 유지');
    await page.getByRole('button', { name: '새 덱으로 저장', exact: true }).click();
    await expect(page.locator('.conflict-box')).not.toBeVisible();
    await expect(page.getByText('서버에 저장됨', { exact: true })).toBeVisible();
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button', { name: '내 덱', exact: true }).click();
    await page.locator('.saved-deck-row').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).getByRole('button', { name: '덱 열기' }).click();
    await expect(page.getByRole('textbox', { name: '덱 이름', exact: true })).toHaveValue(title);
    await page.getByRole('button', { name: '공유 종료', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '계속하기' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(page.getByText('이 덱의 모든 공유를 종료했어요. 이전 코드는 더 이상 열리지 않습니다.', { exact: true })).toBeVisible();
    expect((await request.get(`${API}/api/v1/shared-decks/${shareCode.slice(6)}`)).status()).toBe(404);
    await page.screenshot({ path: '.local/ui-checks/saved-board.png', fullPage: true });
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button', { name: '내 덱', exact: true }).click();
    const search = page.getByRole('searchbox', { name: '내 덱 이름 검색' });
    await search.fill(title);
    await search.press('Enter');
    const source = page.locator('.saved-deck-row').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await source.getByRole('button', { name: '복제', exact: true }).click();
    await expect(page.getByRole('heading', { name: `${title} 복사본`, exact: true })).toBeVisible();
    const searched = await (await request.get(`${API}/api/v1/decks?search=${encodeURIComponent(title)}`, { headers })).json();
    const duplicate = searched.items.find(deck => deck.name === `${title} 복사본`);
    expect(duplicate.units).toEqual(exported.deck.units);
  } finally {
    const rows = await (await request.get(`${API}/api/v1/decks?size=100`, { headers })).json();
    for (const deck of rows.items || []) if (deck.name.startsWith(title)) await request.delete(`${API}/api/v1/decks/${deck.id}`, { headers });
  }
});

test('서버 실패 뒤 재시도와 작성 입력 유지', async ({ page }) => {
  await ready(page); await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
  await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill('실패 복구 검증');
  await page.route('**/api/v1/decks', route => route.abort('connectionfailed'));
  await page.getByRole('button', { name: '덱 저장', exact: true }).click();
  await expect(page.getByText('서버에 연결하지 못했습니다.', { exact: false })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '덱 이름', exact: true })).toHaveValue('실패 복구 검증');
  await page.screenshot({ path: '.local/ui-checks/save-error-1440.png' });
  await page.unroute('**/api/v1/decks');
});

test('서버 필터·관측 상세 복구·전체 도감 검색', async ({ page, request }) => {
  await ready(page);
  const filtered = await (await request.get(`${API}/api/v1/compositions?page=0&size=20&sort=placement&minSamples=2`)).json();
  await page.getByRole('combobox', { name: '관측 조합 정렬' }).selectOption('placement');
  const filterResponse = page.waitForResponse(response => response.url().includes('sort=placement&minSamples=2') && response.ok());
  await page.getByRole('combobox', { name: '최소 관측 표본' }).selectOption('2');
  await filterResponse;
  await expect(page.locator('.composition-row')).toHaveCount(filtered.items.length);
  const detailRequest = '**/api/v1/compositions/*/insights';
  await page.route(detailRequest, route => route.fulfill({ status: 503, json: { message: '검증용 상세 오류' } }));
  await page.getByRole('button', { name: '관측 상세', exact: true }).first().click();
  const detail = page.getByRole('dialog', { name: '관측 조합 상세' });
  await expect(detail.getByRole('alert')).toContainText('검증용 상세 오류');
  await page.screenshot({ path: '.local/ui-checks/insights-error-1440.png' });
  await page.unroute(detailRequest);
  await detail.getByRole('button', { name: '상세 다시 불러오기' }).click();
  await expect(detail.getByRole('heading', { name: '기물별 별·장비' })).toBeVisible();
  await page.keyboard.press('Escape');

  const catalog = await (await request.get(`${API}/api/v1/catalog`)).json();
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '도감', exact: true }).click();
  await expect(page.getByRole('heading', { name: '게임 도감' })).toBeVisible();
  await expect(page.getByRole('button', { name: `기물 ${catalog.champions.length}`, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: `증강 ${catalog.augments.length}`, exact: true }).click();
  const augment = catalog.augments.find(entry => entry.id === 'DA_AllThatShimmers+') || catalog.augments.at(-1);
  await page.getByRole('searchbox', { name: '도감 검색' }).fill(augment.name);
  await page.locator('.dictionary-entry').filter({ hasText: augment.name }).first().click();
  const augmentDetail = page.getByRole('dialog', { name: augment.name, exact: true });
  await expect(augmentDetail).toBeVisible();
  await expect(augmentDetail).not.toContainText(augment.id);
  if (catalog.releaseId === 'tft-set-19-16.24.1-ko_KR' && augment.id === 'DA_AllThatShimmers+') {
    await expect(augmentDetail.locator('img.is-loaded')).toHaveAttribute('src', /DA_AllThatShimmers\+\.png$/);
  }
  await page.keyboard.press('Escape');
  await page.getByRole('searchbox', { name: '도감 검색' }).fill('존재하지않는도감검색');
  await expect(page.getByRole('heading', { name: '검색 결과가 없어요', exact: true })).toBeVisible();
});
