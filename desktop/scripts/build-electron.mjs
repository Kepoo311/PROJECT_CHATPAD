import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const monorepoRoot = path.resolve(desktopRoot, '..');

function loadEnvMap() {
  const map = {};
  const candidates = [
    path.join(monorepoRoot, '.env'),
    path.join(desktopRoot, '.env'),
  ];
  for (const envFile of candidates) {
    if (!fs.existsSync(envFile)) continue;
    for (const rawLine of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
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

function computeDistFingerprint(distDir) {
  if (!fs.existsSync(distDir)) return 'dev-unbuilt';
  const master = crypto.createHash('sha256');
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(distDir, full).replace(/\\/g, '/');
        const fileHash = crypto
          .createHash('sha256')
          .update(fs.readFileSync(full))
          .digest('hex');
        master.update(`${rel}:${fileHash}\n`);
      }
    }
  };
  walk(distDir);
  return master.digest('hex').slice(0, 16);
}

const env = loadEnvMap();
const pkg = JSON.parse(
  fs.readFileSync(path.join(desktopRoot, 'package.json'), 'utf8'),
);
const embeddedBundleId = computeDistFingerprint(path.join(desktopRoot, 'dist'));
const logoPngPath = path.join(desktopRoot, 'public/logo.png');
const logoPngB64 = fs.existsSync(logoPngPath)
  ? fs.readFileSync(logoPngPath).toString('base64')
  : '';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['electron'],
  sourcemap: true,
  define: {
    __CHATPAD_SUPABASE_URL__: JSON.stringify(
      process.env.VITE_SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? '',
    ),
    __CHATPAD_OTA_PUBLIC_KEY__: JSON.stringify(
      process.env.VITE_DESKTOP_OTA_PUBLIC_KEY ??
        env.VITE_DESKTOP_OTA_PUBLIC_KEY ??
        '',
    ),
    __CHATPAD_DESKTOP_RUNTIME_VERSION__: JSON.stringify('1'),
    __CHATPAD_EMBEDDED_VERSION__: JSON.stringify(pkg.version ?? '0.1.0'),
    __CHATPAD_EMBEDDED_BUNDLE_ID__: JSON.stringify(embeddedBundleId),
    __CHATPAD_BUILD_TIMESTAMP__: String(Date.now()),
    __CHATPAD_LOGO_PNG_B64__: JSON.stringify(logoPngB64),
  },
};

await Promise.all([
  build({
    ...common,
    entryPoints: [path.resolve(desktopRoot, 'electron/main.ts')],
    outfile: path.resolve(desktopRoot, 'dist-electron/main.cjs'),
  }),
  build({
    ...common,
    entryPoints: [path.resolve(desktopRoot, 'electron/preload.ts')],
    outfile: path.resolve(desktopRoot, 'dist-electron/preload.cjs'),
  }),
]);
