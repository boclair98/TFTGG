import { test, expect, _electron as electron } from '@playwright/test';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

test('첫 덱은 API 요청 없이 좁은 화면과 보조 창에 맞는다', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) calls.push(pathname);
  });
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.getByRole('button', { name: '입문 예시' }).click();
  await expect(page.locator('.first-unit')).toBeVisible();
  for (const width of [360, 390, 768, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.first-steps button')).toHaveCount(3);
    await page.evaluate(async () => { await document.fonts.ready; });
    await expect.poll(() => page.evaluate(() => {
      const board = document.querySelector('.battlefield-scroll')!;
      return Math.max(document.documentElement.scrollWidth - innerWidth, board.scrollWidth - board.clientWidth);
    })).toBe(0);
  }
  await page.getByRole('button', { name: '중반 5레벨 배치' }).click();
  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: '작은 창으로 보기' }).click();
  const guide = await opened;
  await guide.setViewportSize({ width: 460, height: 780 });
  await expect(guide.locator('.hex-cell.occupied')).toHaveCount(5);
  await expect(guide.locator('.first-recipe').last()).toBeInViewport({ ratio: 1 });
  await guide.close();
  expect(calls).toEqual([]);
});

test('첫 덱과 공략 창에서 서버 없이 단계, 배치와 장착 대상을 확인한다', async () => {
  test.setTimeout(90_000);
  const profile = path.resolve(`.local/beginner-e2e-${Date.now()}`);
  await mkdir(profile, { recursive: true });
  await writeFile(path.join(profile, 'settings.json'), JSON.stringify({ apiBaseUrl: 'http://127.0.0.1:1', clientDetectionEnabled: true }));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [path.resolve('apps/desktop'), `--test-user-data-dir=${profile}`], env });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button',{name:'메타 덱',exact:true}).click();
    await page.getByRole('button', { name: '입문 예시' }).click();
    await expect(page.locator('.first-unit')).toContainText('나르');
    await expect(page.locator('.hex-cell.occupied')).toHaveCount(2);
    await page.getByRole('button', {name:'완성 7레벨 배치'}).click();
    await expect(page.locator('.hex-cell.occupied')).toHaveCount(7);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: '초반 2레벨 배치' }).click();
    await expect(page.locator('.hex-cell.occupied')).toHaveCount(2);
    await expect(page.locator('.first-unit')).toContainText('1골드');
    const nextWindow = app.waitForEvent('window');
    await page.getByRole('button', { name: '작은 창으로 보기' }).click();
    const guide = await nextWindow;
    await expect(guide.locator('.hex-cell.occupied')).toHaveCount(2);
    await guide.getByRole('button', { name: /브라움.*가고일 돌갑옷.*쇠사슬 조끼.*음전자 망토/ }).click();
    await expect(guide.locator('.hex-cell.occupied')).toHaveCount(5);
    await expect(guide.locator('.first-unit')).toContainText('브라움');
    await expect(guide.locator('.first-unit')).toContainText('앞줄 · 왼쪽에서 4번째');
    await guide.getByRole('button', { name: /카이사.*구인수의 격노검.*곡궁.*쓸데없이 큰 지팡이/ }).press('Space');
    await expect(guide.locator('.first-unit')).toContainText('카이사');
    await guide.getByRole('button', { name: '완성 7레벨 배치' }).press('Enter');
    await expect(guide.locator('.hex-cell.occupied')).toHaveCount(7);
    await guide.getByRole('button', { name: /1행 4열, 브라움/ }).press('Enter');
    await expect(guide.locator('.first-unit')).toContainText('가고일 돌갑옷');
    const armor = guide.getByRole('button', { name: '브라움 가고일 돌갑옷 장비 보기' });
    await guide.keyboard.press('Shift+Tab');
    await expect(armor).toBeFocused();
    await guide.keyboard.press('Shift+Tab');
    await expect(guide.getByRole('button', { name: /1행 2열, 올라프/ })).toBeFocused();
    await guide.keyboard.press('Tab');
    await expect(armor).toBeFocused();
    await guide.keyboard.press('Tab');
    await expect(guide.getByRole('button', { name: /1행 4열, 브라움/ })).toBeFocused();
    await expect(guide.getByRole('alert')).toHaveCount(0);
    await expect(guide.locator('.first-unit')).toBeInViewport({ ratio: 1 });
    expect(await guide.evaluate(async () => {
      const images = Array.from(document.images);
      await Promise.all(images.map(image => image.decode()));
      return images.length > 0 && images.every(image => image.src.startsWith('tftgg://app/'));
    })).toBe(true);
    await guide.close();

    await page.getByRole('button', { name: '전체 덱', exact: true }).click();
    await page.locator('.guide-result').first().click();
    const selectedDeck = await page.locator('.library-detail h1').innerText();
    // Exercise passive opening with the prepared main window in the background.
    // Its selection must stay fixed while waiting for the next native check.
    await (await app.browserWindow(page)).evaluate(win=>win.hide());
    const count = await page.locator('.hex-cell.occupied').count();
    expect(count).toBeGreaterThan(0);
    // Only substitute the process observation. Exercise the actual watcher and window.
    await app.evaluate(({ app }) => {
      const load = process.mainModule!.require.bind(process.mainModule);
      const { ClientStatusMonitor } = load(load('node:path').join(app.getAppPath(), 'electron', 'client-status.cjs'));
      ClientStatusMonitor.prototype.get = async () => ({ state: 'tft_client_running', tftClientDetected: true });
    });
    const automatic = await app.waitForEvent('window', { timeout: 16_000 });
    await expect(automatic.locator('.library-detail h1')).toHaveText(selectedDeck);
    const native = await app.browserWindow(automatic);
    await expect.poll(() => native.evaluate(win => win.isVisible())).toBe(true);
    expect(await native.evaluate(win => win.isFocused())).toBe(false);
    await expect(automatic.locator('.pivot')).toHaveCount(0);
    await expect(automatic.locator('.hex-cell.occupied')).toHaveCount(count);
    await expect(automatic.locator('.guide-gear').first()).toBeVisible();
  } finally {
    await app.close();
  }
});
