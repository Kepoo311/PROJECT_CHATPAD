import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopUpdaterStatus {
  runtimeVersion: string;
  appVersion: string;
  activeSource: 'dev' | 'embedded' | 'ota';
  activeBundleId: string;
  pendingReady: boolean;
  pendingKind: 'ota' | 'native' | null;
  pendingNote: string | null;
  checking: boolean;
  lastCheckMessage: string | null;
}

const electronAPI = {
  isElectron: true as const,
  getSecurityStatus: () => ipcRenderer.invoke('security:getStatus'),
  promptBiometric: (reason: string) =>
    ipcRenderer.invoke('security:promptBiometric', reason),
  setupPin: (payload: {
    pin: string;
    currentPin?: string;
    enableAppLock?: boolean;
  }) => ipcRenderer.invoke('security:setupPin', payload),
  verifyPin: (pin: string) => ipcRenderer.invoke('security:verifyPin', pin),
  setAppLock: (payload: { enabled: boolean; pin: string }) =>
    ipcRenderer.invoke('security:setAppLock', payload),
  minimizeToTray: () => ipcRenderer.invoke('window:minimizeToTray'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  copyText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  getUpdateStatus: (): Promise<DesktopUpdaterStatus> =>
    ipcRenderer.invoke('updater:getStatus'),
  checkForUpdates: (): Promise<DesktopUpdaterStatus> =>
    ipcRenderer.invoke('updater:check'),
  applyUpdate: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('updater:apply'),
  onFocusComposer: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('shortcut:focus-composer', handler);
    return () => {
      ipcRenderer.removeListener('shortcut:focus-composer', handler);
    };
  },
  onLockNow: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('security:lock-now', handler);
    return () => {
      ipcRenderer.removeListener('security:lock-now', handler);
    };
  },
  onUpdateStatus: (callback: (status: DesktopUpdaterStatus) => void) => {
    const handler = (_evt: unknown, status: DesktopUpdaterStatus) =>
      callback(status);
    ipcRenderer.on('updater:status', handler);
    return () => {
      ipcRenderer.removeListener('updater:status', handler);
    };
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
