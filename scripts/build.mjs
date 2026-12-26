import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const publicDir = resolve(rootDir, 'public');
const iconsDir = resolve(publicDir, 'icons');

const requiredIcons = ['icon16.png', 'icon48.png', 'icon128.png'];
if (!requiredIcons.every((name) => existsSync(resolve(iconsDir, name)))) {
  execFileSync(process.execPath, [resolve(__dirname, 'generate-icons.mjs')], { stdio: 'inherit' });
}

// Pass 1: HTML pages (popup.html, viewer.html)
await build({
  root: resolve(rootDir, 'src/extension'),
  base: './',
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: distDir,
    emptyOutDir: true,
    target: 'es2022',
    minify: true,
    rollupOptions: {
      input: {
        popup: resolve(rootDir, 'src/extension/popup/popup.html'),
        viewer: resolve(rootDir, 'src/extension/viewer/viewer.html'),
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});

// Flatten popup/popup.html -> popup.html and viewer/viewer.html -> viewer.html cleanly
for (const page of ['popup', 'viewer']) {
  const nested = resolve(distDir, page, `${page}.html`);
  const flat = resolve(distDir, `${page}.html`);
  if (existsSync(nested)) {
    const html = readFileSync(nested, 'utf8').replaceAll('../assets/', './assets/');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(flat, html, 'utf8');
    rmSync(resolve(distDir, page), { recursive: true, force: true });
  }
}

// Pass 2: MV3 service worker (ESM)
await build({
  root: rootDir,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: distDir,
    emptyOutDir: false,
    target: 'es2022',
    minify: true,
    lib: {
      entry: resolve(rootDir, 'src/extension/background.ts'),
      formats: ['es'],
      fileName: () => 'background.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

// Pass 3: Content script (self-contained IIFE, zero top-level import/export)
await build({
  root: rootDir,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: distDir,
    emptyOutDir: false,
    target: 'es2022',
    minify: true,
    lib: {
      entry: resolve(rootDir, 'src/extension/content/index.ts'),
      name: 'PinwordContent',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

// Copy manifest.json and icons
copyFileSync(resolve(publicDir, 'manifest.json'), resolve(distDir, 'manifest.json'));
mkdirSync(resolve(distDir, 'icons'), { recursive: true });
for (const file of readdirSync(iconsDir)) {
  if (file.endsWith('.png')) {
    copyFileSync(resolve(iconsDir, file), resolve(distDir, 'icons', file));
  }
}

// Post-build assertions
const expectedFiles = [
  'manifest.json',
  'background.js',
  'content.js',
  'popup.html',
  'viewer.html',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
];
for (const rel of expectedFiles) {
  if (!existsSync(resolve(distDir, rel))) {
    throw new Error(`Build verification failed: missing dist/${rel}`);
  }
}

const contentCode = readFileSync(resolve(distDir, 'content.js'), 'utf8');
if (/^\s*(import|export)\b/m.test(contentCode)) {
  throw new Error('Build verification failed: dist/content.js contains top-level ESM import/export');
}

console.log('✓ Pinword MV3 build complete and verified in dist/');
