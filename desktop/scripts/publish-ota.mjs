import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const monorepoRoot = path.resolve(desktopRoot, '..');
const DESKTOP_RUNTIME_VERSION = '1';
const BUCKET_NAME = 'desktop-ota';

function loadEnvMap() {
  const map = {};
  for (const candidate of [
    path.join(monorepoRoot, '.env'),
    path.join(desktopRoot, '.env'),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    for (const rawLine of fs.readFileSync(candidate, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (!map[k]) map[k] = v;
    }
  }
  return map;
}

function collectDistFiles(distDir) {
  const files = [];
  const walk = (dir) => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else {
        const relPath = path.relative(distDir, full).replace(/\\/g, '/');
        const buf = fs.readFileSync(full);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        files.push({
          relPath,
          sha256,
          base64: buf.toString('base64'),
        });
      }
    }
  };
  walk(distDir);
  return files;
}

async function main() {
  const env = loadEnvMap();
  const supabaseUrl = process.env.VITE_SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const supabaseKey =
    process.env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  const privateKeyB64 =
    process.env.DESKTOP_OTA_PRIVATE_KEY ?? env.DESKTOP_OTA_PRIVATE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY wajib tersedia di .env.',
    );
  }
  if (!privateKeyB64) {
    throw new Error(
      'DESKTOP_OTA_PRIVATE_KEY wajib tersedia di .env untuk menandatangani paket OTA Desktop.',
    );
  }

  const releaseNote =
    process.argv.slice(2).join(' ').trim() || 'Pembaruan UI & fitur Desktop';

  console.log('[1/3] Membangun bundle renderer Vite (tanpa build ulang .exe)...');
  execSync('npx tsc --noEmit && npx vite build', {
    cwd: desktopRoot,
    stdio: 'inherit',
  });

  const distDir = path.join(desktopRoot, 'dist');
  const files = collectDistFiles(distDir);
  if (files.length === 0) {
    throw new Error('Folder desktop/dist kosong setelah vite build.');
  }

  console.log(`[2/3] Mengemas & menandatangani ${files.length} file (Ed25519)...`);
  const master = crypto.createHash('sha256');
  for (const f of files) {
    master.update(`${f.relPath}:${f.sha256}\n`);
  }
  const bundleId = master.digest('hex').slice(0, 16);

  const payloadJson = JSON.stringify({ files });
  const gzBuffer = zlib.gzipSync(Buffer.from(payloadJson, 'utf8'), {
    level: 9,
  });
  const archiveSha256 = crypto
    .createHash('sha256')
    .update(gzBuffer)
    .digest('hex');
  const createdAt = new Date().toISOString();

  const canonical = `chatpad-desktop-ota-v1|${DESKTOP_RUNTIME_VERSION}|${bundleId}|${createdAt}|${archiveSha256}`;
  const privateKey = crypto.createPrivateKey({
    key: Buffer.from(privateKeyB64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const signature = crypto
    .sign(null, Buffer.from(canonical, 'utf8'), privateKey)
    .toString('base64');

  const pkg = JSON.parse(
    fs.readFileSync(path.join(desktopRoot, 'package.json'), 'utf8'),
  );
  const bundlePath = `bundles/${bundleId}.json.gz`;
  const manifest = {
    schema: 'chatpad-desktop-ota-v1',
    runtimeVersion: DESKTOP_RUNTIME_VERSION,
    appVersion: pkg.version ?? '0.1.0',
    bundleId,
    bundlePath,
    sha256: archiveSha256,
    sizeBytes: gzBuffer.length,
    createdAt,
    note: releaseNote,
    signature,
  };

  console.log(
    `[3/3] Mengunggah paket OTA #${bundleId} (${(gzBuffer.length / 1024).toFixed(1)} KB) ke Supabase Storage...`,
  );
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error: bundleErr } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(bundlePath, gzBuffer, {
      contentType: 'application/gzip',
      cacheControl: '31536000',
      upsert: true,
    });
  if (bundleErr) {
    throw new Error(`Gagal mengunggah bundle OTA: ${bundleErr.message}`);
  }

  const manifestBuffer = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
  const { error: manifestErr } = await supabase.storage
    .from(BUCKET_NAME)
    .upload('manifest.json', manifestBuffer, {
      contentType: 'application/json',
      cacheControl: '0',
      upsert: true,
    });
  if (manifestErr) {
    throw new Error(`Gagal mengunggah manifest OTA: ${manifestErr.message}`);
  }

  console.log(
    `SUKSES! Paket Desktop OTA #${bundleId} telah aktif untuk Runtime v${DESKTOP_RUNTIME_VERSION}.`,
  );
  console.log(`Catatan rilis: "${releaseNote}"`);
}

main().catch((err) => {
  console.error('Desktop OTA Publish gagal:', err);
  process.exit(1);
});
