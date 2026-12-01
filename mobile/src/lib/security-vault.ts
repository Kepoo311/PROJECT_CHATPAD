import 'expo-sqlite/localStorage/install';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { Platform } from 'react-native';

const SECURE_VAULT_KEY = 'chatpad_mobile_security_vault_v1';

interface StoredMobileVault {
  pinSalt: string;
  pinHash: string;
  appLockEnabled: boolean;
}

export interface MobileSecurityStatus {
  hasPin: boolean;
  appLockEnabled: boolean;
  biometricAvailable: boolean;
  secureHardwareBacked: boolean;
}

async function readVault(): Promise<StoredMobileVault | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? localStorage.getItem(SECURE_VAULT_KEY)
        : await SecureStore.getItemAsync(SECURE_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMobileVault;
    if (!parsed.pinSalt || !parsed.pinHash) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeVault(vault: StoredMobileVault): Promise<void> {
  const serialized = JSON.stringify(vault);
  if (Platform.OS === 'web') {
    localStorage.setItem(SECURE_VAULT_KEY, serialized);
    return;
  }
  await SecureStore.setItemAsync(SECURE_VAULT_KEY, serialized);
}

async function hashPinWithSalt(pin: string, saltHex: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${saltHex}:${pin}`,
  );
}

function randomHex(byteLength = 16): string {
  const bytes = Crypto.getRandomBytes(byteLength);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getMobileSecurityStatus(): Promise<MobileSecurityStatus> {
  const vault = await readVault();
  let biometricAvailable = false;

  if (Platform.OS !== 'web') {
    try {
      const [hasHardware, isEnrolled] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
      ]);
      biometricAvailable = hasHardware && isEnrolled;
    } catch {
      biometricAvailable = false;
    }
  }

  return {
    hasPin: Boolean(vault),
    appLockEnabled: vault?.appLockEnabled ?? false,
    biometricAvailable,
    secureHardwareBacked: Platform.OS !== 'web',
  };
}

export async function promptMobileBiometric(
  reason: string,
): Promise<{ ok: boolean; error?: string }> {
  if (Platform.OS === 'web') {
    return { ok: false, error: 'Biometrik tidak tersedia di web.' };
  }

  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    if (!hasHardware || !isEnrolled) {
      return {
        ok: false,
        error: 'Sensor sidik jari / wajah belum diaktifkan pada perangkat ini.',
      };
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Gunakan PIN',
      fallbackLabel: 'Gunakan PIN',
      disableDeviceFallback: false,
    });

    if (result.success) return { ok: true };
    return { ok: false, error: 'Verifikasi biometrik dibatalkan.' };
  } catch {
    return { ok: false, error: 'Gagal memanggil sensor biometrik.' };
  }
}

export async function setupMobileMasterPin(params: {
  pin: string;
  currentPin?: string;
  enableAppLock?: boolean;
}): Promise<{ ok: boolean; error?: string; appLockEnabled?: boolean }> {
  const cleanPin = params.pin.trim();
  if (!/^\d{4,8}$/.test(cleanPin)) {
    return { ok: false, error: 'Master PIN harus terdiri dari 4 hingga 8 angka.' };
  }

  const existing = await readVault();
  if (existing) {
    const candidateCurrent = (params.currentPin ?? '').trim();
    const currentHash = await hashPinWithSalt(
      candidateCurrent,
      existing.pinSalt,
    );
    if (!candidateCurrent || currentHash !== existing.pinHash) {
      return { ok: false, error: 'Master PIN lama tidak sesuai.' };
    }
  }

  const saltHex = randomHex(16);
  const pinHash = await hashPinWithSalt(cleanPin, saltHex);
  const appLockEnabled =
    typeof params.enableAppLock === 'boolean'
      ? params.enableAppLock
      : existing?.appLockEnabled ?? false;

  await writeVault({ pinSalt: saltHex, pinHash, appLockEnabled });
  return { ok: true, appLockEnabled };
}

export async function verifyMobileMasterPin(
  pin: string,
): Promise<{ ok: boolean; error?: string }> {
  const vault = await readVault();
  if (!vault) {
    return { ok: false, error: 'Master PIN belum diatur.' };
  }
  const candidateHash = await hashPinWithSalt(pin.trim(), vault.pinSalt);
  if (candidateHash !== vault.pinHash) {
    return { ok: false, error: 'Master PIN salah.' };
  }
  return { ok: true };
}

export async function setMobileAppLock(params: {
  enabled: boolean;
  pin: string;
}): Promise<{ ok: boolean; error?: string; appLockEnabled?: boolean }> {
  const vault = await readVault();
  if (!vault) {
    return {
      ok: false,
      error: 'Atur Master PIN terlebih dahulu sebelum mengaktifkan App Lock.',
    };
  }
  const check = await verifyMobileMasterPin(params.pin);
  if (!check.ok) return check;

  await writeVault({ ...vault, appLockEnabled: params.enabled });
  return { ok: true, appLockEnabled: params.enabled };
}

/**
 * Blocks screenshots & recent-apps thumbnails on Android/iOS whenever
 * viewing a locked contact room (`is_locked = true`) or lock screen.
 */
export function useLockedScreenCaptureGuard(shouldProtect: boolean): void {
  useEffect(() => {
    if (Platform.OS === 'web' || !shouldProtect) return;

    const guardKey = 'chatpad-locked-contact-guard';
    void ScreenCapture.preventScreenCaptureAsync(guardKey).catch(() => {});

    return () => {
      void ScreenCapture.allowScreenCaptureAsync(guardKey).catch(() => {});
    };
  }, [shouldProtect]);
}
