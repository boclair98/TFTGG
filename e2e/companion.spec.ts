import { test, expect, _electron as electron } from '@playwright/test';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

test('Windows 기기 초안 복구와 지정한 정적 공략의 자동 열기', async () => {
  test.setTimeout(240_000);
  await mkdir('.local/ui-checks', { recursive: true });
  const profile = path.resolve(`.local/companion-e2e-${Date.now()}`);
  const directory = path.resolve('apps/desktop');
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const launch = () => electron.launch({ args: [directory, `--test-user-data-dir=${profile}`], env: environment });
  let app = await launch();
  const pinnedTitle = '미리 정한 공략';
  const draftTitle = '다시 열어 계속 편집할 덱';
  const originalCode = '020SyntheticTFTPlannerCode';
  try {
    let page = await app.firstWindow();
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
    await expect(page.locator('.composition-row').first()).toBeVisible();
    await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
    await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill(pinnedTitle);
    await page.locator('.champion-button').first().click();
    await page.getByRole('button', { name: /^1행 1열/ }).click();
    await page.getByRole('button', { name: '게임 준비', exact: true }).click();
    let setup = page.getByRole('dialog', { name: '게임 준비' });
    await expect(setup.getByRole('checkbox', { name: /TFT 실행 시 공략 자동 열기/ })).not.toBeChecked();
    await setup.getByRole('textbox', { name: /팀 플래너 코드/ }).fill(originalCode);
    await setup.getByRole('button', { name: '시작 공략으로 지정', exact: true }).click();
    await expect(setup.getByText('시작 공략으로 지정했어요.', { exact: true })).toBeVisible();
    await page.screenshot({ path: '.local/ui-checks/game-preparation-1440.png' });
    await setup.getByRole('button', { name: '닫기', exact: true }).click();

    await page.getByRole('textbox', { name: '덱 이름', exact: true }).fill(draftTitle);
    await expect.poll(() => page.evaluate(async () => {
      const bridge = (window as any).tftgg;
      const settings = await bridge.getSettings();
      const draft = await bridge.getDraft({ apiBaseUrl: settings.apiBaseUrl });
      return draft?.persisted ? draft.deck.name : null;
    })).toBe(draftTitle);
    await test.step('재실행 후 기기 초안과 배치 복구', async () => {
      await app.close();
      app = await launch();
      page = await app.firstWindow();
      await expect(page.getByText('복구할 기기 초안이 있어요', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '초안 복구', exact: true }).click();
      await expect(page.getByRole('textbox', { name: '덱 이름', exact: true })).toHaveValue(draftTitle);
      await expect(page.locator('.hex-cell.occupied')).toHaveCount(1);
    });

    // Stub the process observation in this isolated Electron instance only.
    // The production watcher, IPC, saved snapshot and BrowserWindow are real.
    await app.evaluate(({ app: electronApp }) => {
      const require = process.mainModule!.require.bind(process.mainModule);
      const path = require('node:path');
      const { ClientStatusMonitor } = require(path.join(electronApp.getAppPath(), 'electron', 'client-status.cjs'));
      const presence = { detected: false, reads: 0 };
      (globalThis as any).tftggTestPresence = presence;
      ClientStatusMonitor.prototype.get = async (enabled: boolean) => {
        if (enabled) presence.reads++;
        return { state: !enabled ? 'disabled' : presence.detected ? 'tft_client_running' : 'not_detected',
          tftClientDetected: enabled && presence.detected, clientDetected: false, gameProcessDetected: false,
          tftConfirmed: false, liveDataAvailable: false, checkedAt: new Date().toISOString(), message: '격리된 검증 입력' };
      };
    });
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
    await page.getByRole('button', { name: '내 기물로 덱 연습', exact: true }).click();
    await page.getByRole('group', { name: '기물 목록', exact: true }).getByRole('button').first().click();
    await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
    await page.getByRole('button', { name: '게임 준비', exact: true }).click();
    setup = page.getByRole('dialog', { name: '게임 준비' });
    await expect(setup.locator('dd').filter({ hasText: pinnedTitle })).toContainText('1개 기물 · 코드 보관됨');
    const enable = setup.getByRole('checkbox', { name: /TFT 실행 시 공략 자동 열기/ });
    const readsBeforeEnable = await app.evaluate(() => (globalThis as any).tftggTestPresence.reads);
    await enable.click();
    await expect(enable).toBeChecked();
    await expect.poll(() => app.evaluate(() => (globalThis as any).tftggTestPresence.reads)).toBeGreaterThan(readsBeforeEnable);
    await setup.getByRole('button', { name: '닫기', exact: true }).click();
    const opened = app.waitForEvent('window', { timeout: 16_000 });
    await app.evaluate(() => { (globalThis as any).tftggTestPresence.detected = true; });
    const guide = await opened;
    await expect(guide.getByRole('heading', { name: pinnedTitle, exact: true })).toBeVisible();
    await expect(guide.getByRole('button', { name: '코드 복사', exact: true })).toBeVisible();
    expect(await guide.evaluate(async () => (window as any).tftgg.getGuidePlannerCode())).toBe(originalCode);
    const guideWindow = await app.browserWindow(guide);
    await expect.poll(() => guideWindow.evaluate(window => window.isVisible()), { timeout: 15_000 }).toBe(true);
    expect(await guideWindow.evaluate(window => window.isFocused())).toBe(false);
    expect(await guide.evaluate(async () => (window as any).tftgg.getPracticeStatus().then(() => false, () => true))).toBe(true);
    await guide.evaluate(async () => { await document.fonts.ready; });
    await guide.screenshot({ path: '.local/ui-checks/pinned-guide.png' });
    await guide.close();
    const reads = await app.evaluate(() => (globalThis as any).tftggTestPresence.reads);
    await expect.poll(() => app.evaluate(() => (globalThis as any).tftggTestPresence.reads), { timeout: 10_000 }).toBeGreaterThan(reads);
    expect(app.windows()).toHaveLength(1);

    await test.step('게임 실행 신호 중에는 보유 기물 기반 연습만 멈춤', async () => {
      await page.locator('.extra-navigation summary').click();
      await page.getByRole('button', { name: '덱 탐색', exact: true }).click();
      await page.getByRole('button', { name: '내 기물로 덱 연습', exact: true }).click();
      await expect(page.getByText('TFT 클라이언트 실행 중', { exact: true })).toBeVisible();
      await expect(page.getByRole('searchbox', { name: '연습 기물 검색' })).not.toBeVisible();
      await app.evaluate(() => { (globalThis as any).tftggTestPresence.detected = false; });
      await expect(page.getByRole('searchbox', { name: '연습 기물 검색' })).toBeEnabled({ timeout: 10_000 });
      await expect(page.getByRole('region', { name: '내 기물', exact: true })).toContainText('1개');
      await page.getByRole('button', { name: '팀 빌더', exact: true }).click();
    });

    await page.getByRole('button', { name: '게임 준비', exact: true }).click();
    setup = page.getByRole('dialog', { name: '게임 준비' });
    await setup.getByRole('button', { name: '지정 해제', exact: true }).click();
    await setup.getByRole('button', { name: '삭제하고 지정 해제', exact: true }).click();
    await expect(setup.getByText('시작 공략 지정을 해제했어요.', { exact: true })).toBeVisible();
    await expect(setup.getByText('기본 공략', { exact: true })).toBeVisible();
  } finally {
    await app.close();
  }
});
