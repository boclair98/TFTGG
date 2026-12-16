'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tftgg', Object.freeze({
  api: (request) => ipcRenderer.invoke('tftgg:api', request),
  getSettings: () => ipcRenderer.invoke('tftgg:get-settings'),
  setSettings: (settings) => ipcRenderer.invoke('tftgg:set-settings', settings),
  copyText: (text) => ipcRenderer.invoke('tftgg:copy-text', text),
  openGuide: (request) => ipcRenderer.invoke('tftgg:open-guide', request),
  openStarterGuide: level => ipcRenderer.invoke('tftgg:open-starter-guide', level),
  getGuideDeck: () => ipcRenderer.invoke('tftgg:get-guide-deck'),
  getGuideCatalog: () => ipcRenderer.invoke('tftgg:get-guide-catalog'),
  getAppInfo: () => ipcRenderer.invoke('tftgg:get-app-info'),
  getClientStatus: () => ipcRenderer.invoke('tftgg:get-client-status'),
  getReview: () => ipcRenderer.invoke('tftgg:review'),
  guideDisplay: (opacity, alwaysOnTop) => ipcRenderer.invoke('tftgg:guide-display', { opacity, alwaysOnTop }),
  getPracticeStatus: fresh => fresh === true
    ? ipcRenderer.invoke('tftgg:get-practice-status', true)
    : ipcRenderer.invoke('tftgg:get-practice-status'),
  getDraft: (input) => ipcRenderer.invoke('tftgg:get-draft', input),
  saveDraft: (input) => ipcRenderer.invoke('tftgg:save-draft', input),
  clearDraft: (input) => ipcRenderer.invoke('tftgg:clear-draft', input),
  getPinnedGuide: (input) => ipcRenderer.invoke('tftgg:get-pinned-guide', input),
  pinGuide: (input) => ipcRenderer.invoke('tftgg:pin-guide', input),
  clearPinnedGuide: (input) => ipcRenderer.invoke('tftgg:clear-pinned-guide', input),
  openPinnedGuide: (input) => ipcRenderer.invoke('tftgg:open-pinned-guide', input),
  getGuidePlannerCode: () => ipcRenderer.invoke('tftgg:get-guide-planner-code'),
}));
