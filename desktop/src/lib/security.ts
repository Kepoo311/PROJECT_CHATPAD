import type { DesktopUpdaterStatus, SecurityStatus } from '../types/electron';

// Dev-preview fallback key in browser mode when Electron main process is not attached
const BROWSER_VAULT_KEY = 'chatpad.dev.security_vault.v1';

interface BrowserDevVault {
  pinSalt: string;
  pinHash: string;
  appLockEnabled: boolean;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readBrowserVault(): BrowserDevVault | null {
  try {
    const raw = localStorage.getItem(BROWSER_VAULT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as BrowserDevVault;
  } catch {
    return null;
  }
}

function writeBrowserVault(vault: BrowserDevVault): void {
  localStorage.setItem(BROWSER_VAULT_KEY, JSON.stringify(vault));
}

export function isRunningInElectron(): boolean {
  return Boolean(window.electronAPI?.isElectron);
}

export async function getSecurityStatus(): Promise<SecurityStatus> {
  if (window.electronAPI) {
    return window.electronAPI.getSecurityStatus();
  }
  const vault = readBrowserVault();
  return {
    hasPin: Boolean(vault),
    appLockEnabled: vault?.appLockEnabled ?? false,
    safeStorageAvailable: false,
    biometricSupported: false,
  };
}

export async function promptBiometricAuth(
  reason: string,
): Promise<{ ok: boolean; errorCode?: string }> {
  if (window.electronAPI) {
    return window.electronAPI.promptBiometric(reason);
  }
  return { ok: false, errorCode: 'biometric_unavailable' };
}

export async function setupMasterPin(payload: {
  pin: string;
  currentPin?: string;
  enableAppLock?: boolean;
}): Promise<{ ok: boolean; error?: string; appLockEnabled?: boolean }> {
  if (window.electronAPI) {
    return window.electronAPI.setupPin(payload);
  }

  const newPin = payload.pin.trim();
  if (!/^\d{4,8}$/.test(newPin)) {
    return { ok: false, error: 'Master PIN harus terdiri dari 4 hingga 8 angka.' };
  }

  const existing = readBrowserVault();
  if (existing) {
    const current = (payload.currentPin ?? '').trim();
    const candidateHash = await sha256Hex(`${existing.pinSalt}:${current}`);
    if (!current || candidateHash !== existing.pinHash) {
      return { ok: false, error: 'Master PIN lama tidak sesuai.' };
    }
  }

  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const pinHash = await sha256Hex(`${saltHex}:${newPin}`);
  const appLockEnabled =
    typeof payload.enableAppLock === 'boolean'
      ? payload.enableAppLock
      : existing?.appLockEnabled ?? false;

  writeBrowserVault({ pinSalt: saltHex, pinHash, appLockEnabled });
  return { ok: true, appLockEnabled };
}

export async function verifyMasterPin(
  pin: string,
): Promise<{ ok: boolean; error?: string }> {
  if (window.electronAPI) {
    return window.electronAPI.verifyPin(pin);
  }

  const vault = readBrowserVault();
  if (!vault) {
    return { ok: false, error: 'Master PIN belum diatur.' };
  }
  const candidateHash = await sha256Hex(`${vault.pinSalt}:${pin.trim()}`);
  if (candidateHash !== vault.pinHash) {
    return { ok: false, error: 'Master PIN salah.' };
  }
  return { ok: true };
}

export async function updateAppLockSetting(payload: {
  enabled: boolean;
  pin: string;
}): Promise<{ ok: boolean; error?: string; appLockEnabled?: boolean }> {
  if (window.electronAPI) {
    return window.electronAPI.setAppLock(payload);
  }

  const vault = readBrowserVault();
  if (!vault) {
    return {
      ok: false,
      error: 'Atur Master PIN terlebih dahulu sebelum mengaktifkan App Lock.',
    };
  }
  const check = await verifyMasterPin(payload.pin);
  if (!check.ok) return check;

  writeBrowserVault({ ...vault, appLockEnabled: payload.enabled });
  return { ok: true, appLockEnabled: payload.enabled };
}

export async function minimizeWindowToTray(): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.minimizeToTray();
  }
}

export async function copyToClipboard(text: string): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.copyText(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

const BROWSER_FALLBACK_UPDATER_STATUS: DesktopUpdaterStatus = {
  runtimeVersion: '1',
  appVersion: '0.1.0',
  activeSource: 'dev',
  activeBundleId: 'browser-preview',
  pendingReady: false,
  pendingKind: null,
  pendingNote: null,
  checking: false,
  lastCheckMessage:
    'Mode pratinjau browser: pembaruan otomatis aktif di aplikasi .exe.',
};

export async function getDesktopUpdaterStatus(): Promise<DesktopUpdaterStatus> {
  if (window.electronAPI) {
    return window.electronAPI.getUpdateStatus();
  }
  return BROWSER_FALLBACK_UPDATER_STATUS;
}

export async function checkForDesktopUpdates(): Promise<DesktopUpdaterStatus> {
  if (window.electronAPI) {
    return window.electronAPI.checkForUpdates();
  }
  return BROWSER_FALLBACK_UPDATER_STATUS;
}

export async function applyDesktopUpdate(): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.applyUpdate();
  }
}
