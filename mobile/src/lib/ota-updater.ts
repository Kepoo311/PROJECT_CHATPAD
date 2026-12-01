import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

export interface MobileOtaInfo {
  isEnabled: boolean;
  channel: string;
  runtimeVersion: string;
  updateId: string;
  isEmbeddedLaunch: boolean;
}

export type MobileOtaCheckResult =
  | { status: 'dev_mode'; message: string }
  | { status: 'up_to_date'; message: string }
  | { status: 'ready'; message: string }
  | { status: 'error'; message: string };

export function getMobileOtaInfo(): MobileOtaInfo {
  if (Platform.OS === 'web') {
    return {
      isEnabled: false,
      channel: 'web',
      runtimeVersion: 'web',
      updateId: 'embedded',
      isEmbeddedLaunch: true,
    };
  }

  return {
    isEnabled: Updates.isEnabled && !__DEV__,
    channel: Updates.channel ?? (__DEV__ ? 'dev-expo-go' : 'default'),
    runtimeVersion: Updates.runtimeVersion ?? '1.0.0',
    updateId: Updates.updateId ? Updates.updateId.slice(0, 8) : 'embedded',
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
  };
}

let checkingPromise: Promise<MobileOtaCheckResult> | null = null;

/**
 * Checks EAS Update server and downloads compatible JS/asset bundle in background.
 */
export async function checkAndFetchMobileOta(): Promise<MobileOtaCheckResult> {
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) {
    return {
      status: 'dev_mode',
      message:
        'Mode pengembangan (Expo Go): OTA otomatis aktif pada aplikasi .apk rilis.',
    };
  }

  if (checkingPromise) {
    return checkingPromise;
  }

  checkingPromise = (async (): Promise<MobileOtaCheckResult> => {
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        return {
          status: 'up_to_date',
          message: 'Aplikasi sudah menggunakan paket OTA terbaru.',
        };
      }

      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew) {
        return {
          status: 'ready',
          message: 'Pembaruan OTA berhasil diunduh dan siap diterapkan.',
        };
      }

      return {
        status: 'up_to_date',
        message: 'Aplikasi sudah menggunakan paket OTA terbaru.',
      };
    } catch (err) {
      return {
        status: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memeriksa pembaruan OTA.',
      };
    } finally {
      checkingPromise = null;
    }
  })();

  return checkingPromise;
}

export async function applyMobileOtaReload(): Promise<void> {
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
  await Updates.reloadAsync();
}
