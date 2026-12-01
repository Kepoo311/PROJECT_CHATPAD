import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

/**
 * Ensures electron-builder's winCodeSign-2.6.0 cache exists on Windows without
 * failing on unused macOS dylib symlinks when Developer Mode is disabled.
 */
async function ensureWinCodeSignCache() {
  if (process.platform !== 'win32') return;

  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const cacheRoot = path.join(
    localAppData,
    'electron-builder',
    'Cache',
    'winCodeSign',
  );
  const targetDir = path.join(cacheRoot, 'winCodeSign-2.6.0');

  if (fs.existsSync(path.join(targetDir, 'rcedit-x64.exe'))) {
    return;
  }

  fs.mkdirSync(cacheRoot, { recursive: true });
  const archivePath = path.join(cacheRoot, 'winCodeSign-2.6.0.7z');

  if (!fs.existsSync(archivePath)) {
    const res = await fetch(
      'https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z',
    );
    if (!res.ok) {
      throw new Error(`Failed downloading winCodeSign-2.6.0.7z: HTTP ${res.status}`);
    }
    fs.writeFileSync(archivePath, Buffer.from(await res.arrayBuffer()));
  }

  const require = createRequire(import.meta.url);
  const { path7za } = require('7zip-bin');

  fs.rmSync(targetDir, { recursive: true, force: true });
  execFileSync(
    path7za,
    ['x', '-bd', '-y', '-xr!darwin', archivePath, `-o${targetDir}`],
    { stdio: 'ignore' },
  );
}

ensureWinCodeSignCache().catch((err) => {
  console.warn('Warning preparing winCodeSign cache:', err);
});
