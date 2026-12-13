'use strict';

// No production feed or signing certificate has been configured or approved.
// Future releases must use electron-updater + NSIS and a reviewed HTTPS feed.
const RELEASE_UPDATE_CONFIG = Object.freeze({ feedUrl: null, windowsCodeSigned: false });

function createUpdateController({ app, dialog, getWindow, config = RELEASE_UPDATE_CONFIG, loadUpdater = () => require('electron-updater').autoUpdater }) {
  let updater;
  const secureFeed = typeof config.feedUrl === 'string' && (() => {
    try {
      const url = new URL(config.feedUrl);
      return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
    } catch { return false; }
  })();
  const configured = Boolean(secureFeed && config.windowsCodeSigned && app.isPackaged);
  const info = () => ({
    updateStatus: configured ? 'manual' : 'unconfigured',
    updateMessage: configured
      ? '업데이트는 사용자가 확인한 뒤 별도로 진행합니다.'
      : '자동 업데이트 주소와 서명 설정이 준비되지 않았습니다. 현재는 로컬 검증용 설치 앱입니다.',
  });
  async function check() {
    if (!configured) {
      await dialog.showMessageBox(getWindow(), { type: 'info', title: 'TFTGG 업데이트', message: info().updateMessage });
      return;
    }
    try {
      updater ??= loadUpdater();
      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = false;
      updater.allowDowngrade = false;
      updater.logger = null;
      updater.setFeedURL({ provider: 'generic', url: config.feedUrl });
      updater.on('error', () => undefined);
      const result = await updater.checkForUpdates();
      const available = result?.updateInfo?.version && result.updateInfo.version !== app.getVersion();
      await dialog.showMessageBox(getWindow(), {
        type: 'info', title: 'TFTGG 업데이트',
        message: available ? '새 앱 버전이 있습니다. 게임을 마친 뒤 공식 다운로드 경로에서 설치해 주세요.' : '현재 앱 버전에 사용할 수 있는 업데이트가 없습니다.',
      });
    } catch {
      await dialog.showMessageBox(getWindow(), { type: 'warning', title: 'TFTGG 업데이트', message: '업데이트 정보를 확인하지 못했습니다. 현재 앱은 계속 사용할 수 있습니다.' });
    }
  }
  return { info, check };
}

module.exports = { createUpdateController, RELEASE_UPDATE_CONFIG };
