import { test, expect, _electron as electron } from '@playwright/test';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';

test('실제 Electron 격리·서버 저장·공략 창·200% 확대·세션 재실행', async () => {
  test.setTimeout(90_000);
  const directory = path.resolve('apps/desktop');
  const profile = path.resolve(`.local/electron-test-profile-${Date.now()}`);
  const environment = { ...process.env }; delete environment.ELECTRON_RUN_AS_NODE;
  const launch = () => electron.launch({ args: [directory, `--test-user-data-dir=${profile}`], env: environment, timeout: 25000 });
  let app = await launch();
  let deckId: string | undefined;
  const title = `Electron 검증 ${Date.now()}`;
  try {
    let page = await app.firstWindow();
    const mainWindowId = await (await app.browserWindow(page)).evaluate(window => window.id);
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
    await expect(page.getByRole('heading', { name: '덱 탐색', exact: true })).toBeVisible();
    await expect(page.locator('.composition-row').first()).toBeVisible();
    const isolation = await page.evaluate(() => ({ node: typeof (window as any).require, process: typeof (window as any).process }));
    expect(isolation).toEqual({ node: 'undefined', process: 'undefined' });
    const policy = await page.evaluate(async () => {
      try { await (window as any).tftgg.api({ method: 'POST', path: '/api/internal/catalog', body: {} }); return false; }
      catch { return true; }
    });
    expect(policy).toBe(true);
    await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
    await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill(title);
    await page.locator('.champion-button').first().click();
    await page.getByRole('button', { name: /^1행 1열/ }).click();
    if (!await page.getByRole('textbox', { name: '플레이 메모' }).isVisible()) await page.locator('.notes-panel summary').click();
    await page.getByRole('textbox', { name: '플레이 메모' }).fill('Windows Electron 실제 실행 검증');
    await page.getByRole('button', { name: '덱 저장', exact: true }).click();
    await expect(page.getByText('서버에 저장됨', { exact: true })).toBeVisible();
    const owned = await page.evaluate(async () => (window as any).tftgg.api({ method: 'GET', path: '/api/v1/decks?size=100' }));
    expect(owned.ok).toBe(true); expect(Object.hasOwn(owned.data, 'token')).toBe(false);
    deckId = owned.data.items.find(deck => deck.name === title)?.id;
    expect(Boolean(deckId)).toBe(true);
    const guidePromise = app.waitForEvent('window');
    await page.getByRole('button', { name: '공략 창 열기', exact: true }).click();
    const guide = await guidePromise;
    await expect(guide.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(guide.getByText('Windows Electron 실제 실행 검증', { exact: true })).toBeVisible();
    await expect(guide.locator('.hex-cell')).toHaveCount(28);
    expect(await guide.locator('.battlefield-scroll').evaluate(board => board.scrollWidth <= board.clientWidth + 1)).toBe(true);
    await guide.screenshot({ path: '.local/ui-checks/electron-guide.png', fullPage: true });
    const guideProtected = await guide.evaluate(async () => {
      try { await (window as any).tftgg.api({ method: 'GET', path: '/api/v1/decks' }); return false; }
      catch { return true; }
    });
    expect(guideProtected).toBe(true);
    await guide.close();
    await app.evaluate(({ BrowserWindow }, id) => {
      const window = BrowserWindow.fromId(id);
      if (window.isMinimized()) window.restore();
      window.webContents.setZoomFactor(1);
      window.setContentSize(1440, 900);
    }, mainWindowId);
    // Windows can constrain a framed window to the current display work area.
    // The native content size can still be zero while the guide is closing.
    await expect.poll(async () => {
      const width = await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).getContentSize()[0], mainWindowId);
      return width > 0 ? Math.abs(await page.evaluate(() => innerWidth) - width) : Infinity;
    }).toBeLessThanOrEqual(1);
    const beforeZoom = await page.evaluate(() => innerWidth);
    const factor = await app.evaluate(({ BrowserWindow }, id) => {
      const contents = BrowserWindow.fromId(id).webContents;
      contents.setZoomFactor(2);
      return contents.getZoomFactor();
    }, mainWindowId);
    expect(factor).toBeCloseTo(2,5);
    await expect.poll(async () => Math.abs(2 * await page.evaluate(() => innerWidth) - beforeZoom)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const outside = await page.locator('button,input,select,textarea').evaluateAll(elements => elements.filter(element => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || element.closest('.battlefield-scroll') || element.closest('dialog:not([open])')) return false;
      return rect.left < -1 || rect.right > innerWidth + 1;
    }).map(element => element.getAttribute('aria-label') || element.textContent?.trim()).slice(0, 8));
    expect(outside).toEqual([]);
    // CDP fullPage screenshots double-apply Electron's page zoom. Capture the
    // real compositor viewport instead of treating that clipped image as UI.
    const capture = await app.evaluate(async ({ BrowserWindow }, id) =>
      (await BrowserWindow.fromId(id).webContents.capturePage()).toPNG().toString('base64'), mainWindowId);
    await writeFile('.local/ui-checks/electron-200-percent.png', Buffer.from(capture, 'base64'));
    const appInfo = await page.evaluate(async () => (window as any).tftgg.getAppInfo());
    expect(appInfo.packaged).toBe(false);
    if (appInfo.tokenStorage === 'os-encrypted') {
      await app.close(); app = await launch(); page = await app.firstWindow();
      await page.locator('.extra-navigation summary').click();
      await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
      await expect(page.getByRole('heading', { name: '덱 탐색', exact: true })).toBeVisible();
      await page.locator('.extra-navigation summary').click();
      await page.getByRole('button', { name: '내 덱', exact: true }).click();
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    } else {
      await page.getByRole('button', { name: '설정', exact: true }).click();
      await expect(page.getByText('이 기기에서 인증 정보를 안전하게 저장할 수 없습니다.', { exact: false })).toBeVisible();
    }
  } finally {
    try {
      if (deckId && app.windows().length) {
        const deleted = await app.windows()[0].evaluate(async id => (window as any).tftgg.api({ method: 'DELETE', path: `/api/v1/decks/${id}` }), deckId);
        expect(deleted.status).toBe(204);
      }
    } finally { await app.close(); }
  }
});
