export interface SecurityStatus {
  hasPin: boolean;
  appLockEnabled: boolean;
  safeStorageAvailable: boolean;
  biometricSupported: boolean;
}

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

export interface ElectronBridgeAPI {
  isElectron: true;
  getSecurityStatus: () => Promise<SecurityStatus>;
  promptBiometric: (
    reason: string,
  ) => Promise<{ ok: boolean; errorCode?: string }>;
  setupPin: (payload: {
    pin: string;
    currentPin?: string;
    enableAppLock?: boolean;
  }) => Promise<{
    ok: boolean;
    error?: string;
    appLockEnabled?: boolean;
    encryptedWithSafeStorage?: boolean;
  }>;
  verifyPin: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  setAppLock: (payload: {
    enabled: boolean;
    pin: string;
  }) => Promise<{ ok: boolean; error?: string; appLockEnabled?: boolean }>;
  minimizeToTray: () => Promise<{ ok: boolean }>;
  quitApp: () => Promise<{ ok: boolean }>;
  copyText: (text: string) => Promise<{ ok: boolean }>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  getUpdateStatus: () => Promise<DesktopUpdaterStatus>;
  checkForUpdates: () => Promise<DesktopUpdaterStatus>;
  applyUpdate: () => Promise<{ ok: boolean }>;
  onFocusComposer: (callback: () => void) => () => void;
  onLockNow: (callback: () => void) => () => void;
  onUpdateStatus: (
    callback: (status: DesktopUpdaterStatus) => void,
  ) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronBridgeAPI;
  }
}
