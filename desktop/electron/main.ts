import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  clipboard,
  globalShortcut,
  ipcMain,
  nativeImage,
  safeStorage,
  shell,
  systemPreferences,
} from 'electron';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;

declare const __CHATPAD_SUPABASE_URL__: string;
declare const __CHATPAD_OTA_PUBLIC_KEY__: string;
declare const __CHATPAD_DESKTOP_RUNTIME_VERSION__: string;
declare const __CHATPAD_EMBEDDED_VERSION__: string;
declare const __CHATPAD_EMBEDDED_BUNDLE_ID__: string;
declare const __CHATPAD_BUILD_TIMESTAMP__: number;
declare const __CHATPAD_LOGO_PNG_B64__: string;

const SUPABASE_URL =
  typeof __CHATPAD_SUPABASE_URL__ === 'string' ? __CHATPAD_SUPABASE_URL__ : '';
const OTA_PUBLIC_KEY_B64 =
  typeof __CHATPAD_OTA_PUBLIC_KEY__ === 'string'
    ? __CHATPAD_OTA_PUBLIC_KEY__
    : '';
const DESKTOP_RUNTIME_VERSION =
  typeof __CHATPAD_DESKTOP_RUNTIME_VERSION__ === 'string'
    ? __CHATPAD_DESKTOP_RUNTIME_VERSION__
    : '1';
const EMBEDDED_APP_VERSION =
  typeof __CHATPAD_EMBEDDED_VERSION__ === 'string'
    ? __CHATPAD_EMBEDDED_VERSION__
    : '0.1.0';
const EMBEDDED_BUNDLE_ID =
  typeof __CHATPAD_EMBEDDED_BUNDLE_ID__ === 'string'
    ? __CHATPAD_EMBEDDED_BUNDLE_ID__
    : 'embedded';
const EMBEDDED_BUILD_TIMESTAMP =
  typeof __CHATPAD_BUILD_TIMESTAMP__ === 'number'
    ? __CHATPAD_BUILD_TIMESTAMP__
    : 0;
const EMBEDDED_LOGO_PNG_B64 =
  typeof __CHATPAD_LOGO_PNG_B64__ === 'string' ? __CHATPAD_LOGO_PNG_B64__ : '';

interface SecurityVaultPlain {
  pinSalt: string;
  pinHash: string;
  appLockEnabled: boolean;
}

interface SecurityVaultDisk {
  encrypted: boolean;
  data: string;
}

interface OtaDiskState {
  bundleId: string;
  createdAt: string;
  note: string;
  sha256: string;
}

interface OtaManifest {
  schema: string;
  runtimeVersion: string;
  appVersion: string;
  bundleId: string;
  bundlePath: string;
  sha256: string;
  sizeBytes: number;
  createdAt: string;
  note: string;
  signature: string;
}

interface OtaBundlePayload {
  files: {
    relPath: string;
    sha256: string;
    base64: string;
  }[];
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

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let loadedOtaBundleId: string | null = null;

const updaterRuntimeState: {
  pendingReady: boolean;
  pendingKind: 'ota' | 'native' | null;
  pendingNote: string | null;
  checking: boolean;
  lastCheckMessage: string | null;
} = {
  pendingReady: false,
  pendingKind: null,
  pendingNote: null,
  checking: false,
  lastCheckMessage: null,
};

const GLOBAL_SHORTCUT = 'CommandOrControl+Shift+N';

// ============================================================================
// Programmatic PNG Icon Generator (16x16 & 32x32) for System Tray & Window
// ============================================================================

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createChatPadPngBuffer(size = 32): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4), 0);
  const pad = Math.max(2, Math.round(size * 0.09));

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * (1 + size * 4);
    raw[rowOffset] = 0;
    for (let x = 0; x < size; x += 1) {
      const px = rowOffset + 1 + x * 4;
      const inBounds =
        x >= pad && x < size - pad && y >= pad && y < size - pad;
      if (!inBounds) continue;

      const isNoteLine =
        x >= Math.round(size * 0.28) &&
        x <= Math.round(size * 0.72) &&
        (y === Math.round(size * 0.36) ||
          y === Math.round(size * 0.5) ||
          (y === Math.round(size * 0.64) && x <= Math.round(size * 0.58)));

      if (isNoteLine) {
        raw[px] = 246;
        raw[px + 1] = 245;
        raw[px + 2] = 240;
        raw[px + 3] = 255;
      } else {
        raw[px] = 20;
        raw[px + 1] = 99;
        raw[px + 2] = 74;
        raw[px + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Desktop Dual-Engine Updater:
// 1. Ed25519-Signed Renderer OTA via Supabase Storage (no .exe rebuild needed)
// 2. electron-updater Native Binary Updater (when resources/app-update.yml exists)
// ============================================================================

function getOtaPaths() {
  const base = app.getPath('userData');
  return {
    stateFile: path.join(base, 'ota-state.json'),
    currentDir: path.join(base, 'ota-current'),
    stagingDir: path.join(base, 'ota-staging'),
  };
}

function readOtaDiskState(): OtaDiskState | null {
  const { stateFile, currentDir } = getOtaPaths();
  if (
    !fs.existsSync(stateFile) ||
    !fs.existsSync(path.join(currentDir, 'index.html'))
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      fs.readFileSync(stateFile, 'utf8'),
    ) as OtaDiskState;
    if (!parsed.bundleId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearOtaDiskState(): void {
  const { stateFile, currentDir, stagingDir } = getOtaPaths();
  fs.rmSync(stateFile, { force: true });
  fs.rmSync(currentDir, { recursive: true, force: true });
  fs.rmSync(stagingDir, { recursive: true, force: true });
}

function pruneSupersededOtaOnStartup(): void {
  const state = readOtaDiskState();
  if (!state) return;
  const otaTime = Date.parse(state.createdAt);
  if (
    state.bundleId === EMBEDDED_BUNDLE_ID ||
    (Number.isFinite(otaTime) && otaTime <= EMBEDDED_BUILD_TIMESTAMP)
  ) {
    clearOtaDiskState();
  }
}

function buildUpdaterStatus(): DesktopUpdaterStatus {
  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
  const diskOta = readOtaDiskState();
  const activeSource: 'dev' | 'embedded' | 'ota' = isDev
    ? 'dev'
    : loadedOtaBundleId
      ? 'ota'
      : 'embedded';

  const activeBundleId = isDev
    ? 'vite-dev'
    : loadedOtaBundleId ?? diskOta?.bundleId ?? EMBEDDED_BUNDLE_ID;

  return {
    runtimeVersion: DESKTOP_RUNTIME_VERSION,
    appVersion: EMBEDDED_APP_VERSION,
    activeSource,
    activeBundleId,
    pendingReady: updaterRuntimeState.pendingReady,
    pendingKind: updaterRuntimeState.pendingKind,
    pendingNote: updaterRuntimeState.pendingNote,
    checking: updaterRuntimeState.checking,
    lastCheckMessage: updaterRuntimeState.lastCheckMessage,
  };
}

function broadcastUpdaterStatus(): void {
  mainWindow?.webContents.send('updater:status', buildUpdaterStatus());
}

function verifyEd25519Manifest(manifest: OtaManifest): boolean {
  if (!OTA_PUBLIC_KEY_B64 || manifest.schema !== 'chatpad-desktop-ota-v1') {
    return false;
  }
  try {
    const canonical = `chatpad-desktop-ota-v1|${manifest.runtimeVersion}|${manifest.bundleId}|${manifest.createdAt}|${manifest.sha256}`;
    const publicKey = crypto.createPublicKey({
      key: Buffer.from(OTA_PUBLIC_KEY_B64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(
      null,
      Buffer.from(canonical, 'utf8'),
      publicKey,
      Buffer.from(manifest.signature, 'base64'),
    );
  } catch {
    return false;
  }
}

function hasNativePublishConfig(): boolean {
  if (!app.isPackaged) return false;
  return fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
}

function setupNativeAutoUpdater(): void {
  if (!hasNativePublishConfig()) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-downloaded', (info) => {
    updaterRuntimeState.pendingReady = true;
    updaterRuntimeState.pendingKind = 'native';
    updaterRuntimeState.pendingNote = `Installer versi ${info.version} siap dipasang.`;
    updaterRuntimeState.lastCheckMessage = updaterRuntimeState.pendingNote;
    broadcastUpdaterStatus();
  });
}

async function checkDesktopUpdates(): Promise<DesktopUpdaterStatus> {
  if (process.env.VITE_DEV_SERVER_URL) {
    updaterRuntimeState.lastCheckMessage =
      'Mode pengembangan Vite aktif: OTA Desktop berjalan pada aplikasi .exe terpaket.';
    broadcastUpdaterStatus();
    return buildUpdaterStatus();
  }

  if (updaterRuntimeState.checking) {
    return buildUpdaterStatus();
  }

  updaterRuntimeState.checking = true;
  broadcastUpdaterStatus();

  try {
    // 1. Trigger native binary check in parallel when app-update.yml feed is configured
    if (hasNativePublishConfig()) {
      void autoUpdater.checkForUpdates().catch(() => undefined);
    }

    // 2. Check Ed25519-signed Renderer OTA bundle in Supabase Storage
    if (!SUPABASE_URL || !OTA_PUBLIC_KEY_B64) {
      updaterRuntimeState.lastCheckMessage =
        'Konfigurasi server OTA belum tertanam pada build ini.';
      return buildUpdaterStatus();
    }

    const manifestUrl = `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/desktop-ota/manifest.json?t=${Date.now()}`;
    const manifestRes = await fetch(manifestUrl, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });

    if (manifestRes.status === 400 || manifestRes.status === 404) {
      updaterRuntimeState.lastCheckMessage =
        'Aplikasi sudah berada pada versi terbaru.';
      return buildUpdaterStatus();
    }
    if (!manifestRes.ok) {
      throw new Error(`HTTP ${manifestRes.status} saat membaca manifest OTA.`);
    }

    const manifest = (await manifestRes.json()) as OtaManifest;
    if (!verifyEd25519Manifest(manifest)) {
      throw new Error('Tanda tangan kriptografi paket OTA tidak valid.');
    }

    if (manifest.runtimeVersion !== DESKTOP_RUNTIME_VERSION) {
      updaterRuntimeState.lastCheckMessage = `Pembaruan membutuhkan aplikasi Desktop Runtime v${manifest.runtimeVersion} (unduh installer .exe terbaru).`;
      return buildUpdaterStatus();
    }

    const diskOta = readOtaDiskState();
    const currentId = loadedOtaBundleId ?? EMBEDDED_BUNDLE_ID;
    const manifestTime = Date.parse(manifest.createdAt);

    if (
      manifest.bundleId === currentId ||
      manifest.bundleId === diskOta?.bundleId ||
      manifest.bundleId === EMBEDDED_BUNDLE_ID ||
      (Number.isFinite(manifestTime) && manifestTime <= EMBEDDED_BUILD_TIMESTAMP)
    ) {
      updaterRuntimeState.lastCheckMessage = updaterRuntimeState.pendingReady
        ? 'Pembaruan sudah diunduh dan siap dipasang.'
        : 'Aplikasi sudah berada pada versi terbaru.';
      return buildUpdaterStatus();
    }

    // Download & verify compressed OTA bundle
    const bundleUrl = `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/desktop-ota/${manifest.bundlePath}`;
    const bundleRes = await fetch(bundleUrl, {
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!bundleRes.ok) {
      throw new Error(`HTTP ${bundleRes.status} saat mengunduh paket OTA.`);
    }

    const gzBuf = Buffer.from(await bundleRes.arrayBuffer());
    const actualArchiveHash = crypto
      .createHash('sha256')
      .update(gzBuf)
      .digest('hex');
    if (actualArchiveHash !== manifest.sha256) {
      throw new Error('Hash integritas SHA-256 paket OTA tidak cocok.');
    }

    const unpacked = JSON.parse(
      zlib.gunzipSync(gzBuf).toString('utf8'),
    ) as OtaBundlePayload;
    if (!Array.isArray(unpacked.files) || unpacked.files.length === 0) {
      throw new Error('Isi paket OTA kosong.');
    }

    const { stagingDir, currentDir, stateFile } = getOtaPaths();
    fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.mkdirSync(stagingDir, { recursive: true });

    const normalizedStagingRoot = path.resolve(stagingDir) + path.sep;
    for (const entry of unpacked.files) {
      const targetPath = path.resolve(stagingDir, entry.relPath);
      if (!targetPath.startsWith(normalizedStagingRoot)) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        throw new Error('Jalur file tidak aman di dalam paket OTA.');
      }
      const fileBytes = Buffer.from(entry.base64, 'base64');
      const fileSha = crypto
        .createHash('sha256')
        .update(fileBytes)
        .digest('hex');
      if (fileSha !== entry.sha256) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        throw new Error(`Integritas file ${entry.relPath} tidak cocok.`);
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, fileBytes);
    }

    if (!fs.existsSync(path.join(stagingDir, 'index.html'))) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      throw new Error('index.html tidak ditemukan pada paket OTA.');
    }

    fs.rmSync(currentDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, currentDir);

    const nextState: OtaDiskState = {
      bundleId: manifest.bundleId,
      createdAt: manifest.createdAt,
      note: manifest.note,
      sha256: manifest.sha256,
    };
    fs.writeFileSync(stateFile, JSON.stringify(nextState, null, 2), 'utf8');

    updaterRuntimeState.pendingReady = true;
    updaterRuntimeState.pendingKind = 'ota';
    updaterRuntimeState.pendingNote = manifest.note;
    updaterRuntimeState.lastCheckMessage = `Paket OTA #${manifest.bundleId.slice(0, 8)} siap diterapkan.`;
    return buildUpdaterStatus();
  } catch (err) {
    updaterRuntimeState.lastCheckMessage =
      err instanceof Error ? err.message : 'Gagal memeriksa pembaruan.';
    return buildUpdaterStatus();
  } finally {
    updaterRuntimeState.checking = false;
    broadcastUpdaterStatus();
  }
}

function loadAppRenderer(win: BrowserWindow): void {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    loadedOtaBundleId = null;
    void win.loadURL(devServerUrl);
    return;
  }

  const diskOta = readOtaDiskState();
  const { currentDir } = getOtaPaths();
  const otaIndex = path.join(currentDir, 'index.html');
  const embeddedIndex = path.join(__dirname, '../dist/index.html');

  if (diskOta && fs.existsSync(otaIndex)) {
    loadedOtaBundleId = diskOta.bundleId;
    void win.loadFile(otaIndex).catch(() => {
      // Anti-bricking automatic fallback to embedded bundle
      clearOtaDiskState();
      loadedOtaBundleId = null;
      void win.loadFile(embeddedIndex);
    });
    return;
  }

  loadedOtaBundleId = null;
  void win.loadFile(embeddedIndex);
}

// ============================================================================
// Security Vault (Electron safeStorage + scrypt Master PIN + Biometric)
// ============================================================================

function getVaultFilePath(): string {
  return path.join(app.getPath('userData'), 'security-vault.json');
}

function readSecurityVault(): SecurityVaultPlain | null {
  const vaultPath = getVaultFilePath();
  if (!fs.existsSync(vaultPath)) return null;

  try {
    const rawDisk = JSON.parse(
      fs.readFileSync(vaultPath, 'utf8'),
    ) as SecurityVaultDisk;
    const jsonStr = rawDisk.encrypted
      ? safeStorage.decryptString(Buffer.from(rawDisk.data, 'base64'))
      : rawDisk.data;
    const parsed = JSON.parse(jsonStr) as SecurityVaultPlain;
    if (!parsed.pinHash || !parsed.pinSalt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSecurityVault(plain: SecurityVaultPlain): void {
  const vaultPath = getVaultFilePath();
  const serialized = JSON.stringify(plain);
  const canEncrypt = safeStorage.isEncryptionAvailable();

  const diskPayload: SecurityVaultDisk = canEncrypt
    ? {
        encrypted: true,
        data: safeStorage.encryptString(serialized).toString('base64'),
      }
    : {
        encrypted: false,
        data: serialized,
      };

  fs.mkdirSync(path.dirname(vaultPath), { recursive: true });
  fs.writeFileSync(vaultPath, JSON.stringify(diskPayload, null, 2), 'utf8');
}

function hashPin(pin: string, saltHex: string): Buffer {
  return crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 64);
}

function verifyPinHash(pin: string, vault: SecurityVaultPlain): boolean {
  const candidate = hashPin(pin, vault.pinSalt);
  const expected = Buffer.from(vault.pinHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

async function promptWindowsHello(
  reason: string,
): Promise<{ ok: boolean; errorCode?: string }> {
  const sysPrefs = systemPreferences as typeof systemPreferences & {
    canPromptTouchID?: () => boolean;
    promptTouchID?: (promptReason: string) => Promise<void>;
  };

  if (
    process.platform === 'darwin' &&
    typeof sysPrefs.promptTouchID === 'function'
  ) {
    try {
      await sysPrefs.promptTouchID(reason);
      return { ok: true };
    } catch {
      return { ok: false, errorCode: 'biometric_canceled' };
    }
  }

  if (process.platform === 'win32') {
    const psScript = [
      '$ErrorActionPreference = "Stop"',
      'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
      '$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation`1" })[0]',
      'function Await-WinRT($op, $type) { $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; return $task.Result }',
      '[Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime] | Out-Null',
      '$avail = Await-WinRT ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])',
      'if ($avail -ne [Windows.Security.Credentials.UI.UserConsentVerifierAvailability]::Available) { Write-Output "UNAVAILABLE:$avail"; exit 0 }',
      '$res = Await-WinRT ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:CHATPAD_BIO_REASON)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])',
      'Write-Output "RESULT:$res"',
    ].join('; ');

    return new Promise((resolve) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-WindowStyle',
          'Hidden',
          '-Command',
          psScript,
        ],
        {
          timeout: 30000,
          env: {
            ...process.env,
            CHATPAD_BIO_REASON: reason.slice(0, 140),
          },
        },
        (err, stdout) => {
          if (err) {
            resolve({ ok: false, errorCode: 'biometric_unavailable' });
            return;
          }
          const out = stdout.trim();
          if (out.includes('RESULT:Verified')) {
            resolve({ ok: true });
          } else if (out.includes('UNAVAILABLE:')) {
            resolve({ ok: false, errorCode: 'biometric_unavailable' });
          } else {
            resolve({ ok: false, errorCode: 'biometric_canceled' });
          }
        },
      );
    });
  }

  return { ok: false, errorCode: 'biometric_unavailable' };
}

// ============================================================================
// Window, Tray & Global Shortcut
// ============================================================================

function showAndFocusMainWindow(focusComposer = false): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
  if (focusComposer) {
    mainWindow.webContents.send('shortcut:focus-composer');
  }
}

function getChatPadNativeIcon(size: number) {
  if (EMBEDDED_LOGO_PNG_B64) {
    const img = nativeImage.createFromBuffer(
      Buffer.from(EMBEDDED_LOGO_PNG_B64, 'base64'),
    );
    if (!img.isEmpty()) {
      return img.resize({ width: size, height: size, quality: 'best' });
    }
  }
  return nativeImage.createFromBuffer(createChatPadPngBuffer(size));
}

function setupTray(): void {
  const icon = getChatPadNativeIcon(16);
  tray = new Tray(icon);
  tray.setToolTip('ChatPad (Ctrl+Shift+N untuk buka cepat)');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Buka ChatPad (Ctrl+Shift+N)',
      click: () => showAndFocusMainWindow(true),
    },
    {
      label: 'Periksa Pembaruan Aplikasi',
      click: () => {
        showAndFocusMainWindow(false);
        void checkDesktopUpdates();
      },
    },
    {
      label: 'Kunci Aplikasi Sekarang',
      click: () => {
        showAndFocusMainWindow(false);
        mainWindow?.webContents.send('security:lock-now');
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar dari ChatPad',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => showAndFocusMainWindow(true));
}

function createMainWindow(): void {
  const appIcon = getChatPadNativeIcon(64);

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 380,
    minHeight: 540,
    title: 'ChatPad',
    icon: appIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  loadAppRenderer(mainWindow);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed URLs
    }
    return { action: 'deny' };
  });

  mainWindow.on('minimize', () => {
    mainWindow?.hide();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('security:getStatus', () => {
    const vault = readSecurityVault();
    return {
      hasPin: Boolean(vault),
      appLockEnabled: vault?.appLockEnabled ?? false,
      safeStorageAvailable: safeStorage.isEncryptionAvailable(),
      biometricSupported:
        process.platform === 'win32' || process.platform === 'darwin',
    };
  });

  ipcMain.handle('security:promptBiometric', async (_evt, reason: unknown) => {
    const safeReason =
      typeof reason === 'string' && reason.trim()
        ? reason.trim()
        : 'Verifikasi identitas untuk membuka ChatPad';
    return promptWindowsHello(safeReason);
  });

  ipcMain.handle(
    'security:setupPin',
    (
      _evt,
      payload: { pin?: unknown; currentPin?: unknown; enableAppLock?: unknown },
    ) => {
      const newPin = typeof payload?.pin === 'string' ? payload.pin.trim() : '';
      if (!/^\d{4,8}$/.test(newPin)) {
        return {
          ok: false,
          error: 'Master PIN harus terdiri dari 4 hingga 8 angka.',
        };
      }

      const existing = readSecurityVault();
      if (existing) {
        const currentPin =
          typeof payload?.currentPin === 'string'
            ? payload.currentPin.trim()
            : '';
        if (!currentPin || !verifyPinHash(currentPin, existing)) {
          return { ok: false, error: 'Master PIN lama tidak sesuai.' };
        }
      }

      const saltHex = crypto.randomBytes(16).toString('hex');
      const nextVault: SecurityVaultPlain = {
        pinSalt: saltHex,
        pinHash: hashPin(newPin, saltHex).toString('hex'),
        appLockEnabled:
          typeof payload?.enableAppLock === 'boolean'
            ? payload.enableAppLock
            : existing?.appLockEnabled ?? false,
      };

      writeSecurityVault(nextVault);
      return {
        ok: true,
        appLockEnabled: nextVault.appLockEnabled,
        encryptedWithSafeStorage: safeStorage.isEncryptionAvailable(),
      };
    },
  );

  ipcMain.handle('security:verifyPin', (_evt, pin: unknown) => {
    const candidate = typeof pin === 'string' ? pin.trim() : '';
    const vault = readSecurityVault();
    if (!vault) {
      return { ok: false, error: 'Master PIN belum diatur.' };
    }
    if (!verifyPinHash(candidate, vault)) {
      return { ok: false, error: 'Master PIN salah.' };
    }
    return { ok: true };
  });

  ipcMain.handle(
    'security:setAppLock',
    (_evt, payload: { enabled?: unknown; pin?: unknown }) => {
      const vault = readSecurityVault();
      if (!vault) {
        return {
          ok: false,
          error:
            'Atur Master PIN terlebih dahulu sebelum mengaktifkan App Lock.',
        };
      }
      const pin = typeof payload?.pin === 'string' ? payload.pin.trim() : '';
      if (!verifyPinHash(pin, vault)) {
        return { ok: false, error: 'Master PIN salah.' };
      }
      const enabled = Boolean(payload?.enabled);
      writeSecurityVault({ ...vault, appLockEnabled: enabled });
      return { ok: true, appLockEnabled: enabled };
    },
  );

  ipcMain.handle('window:minimizeToTray', () => {
    mainWindow?.hide();
    return { ok: true };
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
    return { ok: true };
  });

  ipcMain.handle('clipboard:writeText', (_evt, text: unknown) => {
    if (typeof text === 'string') {
      clipboard.writeText(text);
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('shell:openExternal', async (_evt, url: unknown) => {
    if (typeof url !== 'string') return { ok: false };
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('updater:getStatus', () => buildUpdaterStatus());

  ipcMain.handle('updater:check', () => checkDesktopUpdates());

  ipcMain.handle('updater:apply', () => {
    if (updaterRuntimeState.pendingKind === 'native') {
      isQuitting = true;
      autoUpdater.quitAndInstall();
      return { ok: true };
    }
    if (mainWindow) {
      updaterRuntimeState.pendingReady = false;
      updaterRuntimeState.pendingKind = null;
      updaterRuntimeState.pendingNote = null;
      updaterRuntimeState.lastCheckMessage = 'Pembaruan berhasil diterapkan.';
      loadAppRenderer(mainWindow);
    }
    return { ok: true };
  });
}

// ============================================================================
// App Lifecycle
// ============================================================================

app.setAppUserModelId('com.chatpad.desktop');

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusMainWindow(true);
  });

  void app.whenReady().then(() => {
    pruneSupersededOtaOnStartup();
    setupNativeAutoUpdater();
    registerIpcHandlers();
    createMainWindow();
    setupTray();

    globalShortcut.register(GLOBAL_SHORTCUT, () => {
      showAndFocusMainWindow(true);
    });

    // Check for signed OTA or native updates 3s after launch & every 30 minutes
    setTimeout(() => {
      void checkDesktopUpdates();
    }, 3000);
    setInterval(
      () => {
        void checkDesktopUpdates();
      },
      30 * 60 * 1000,
    );
  });
}

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    app.quit();
  }
});
