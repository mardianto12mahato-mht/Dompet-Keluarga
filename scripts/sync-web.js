#!/usr/bin/env node
/**
 * Sinkronisasi aset web Dompet Keluarga (../keuangan-keluarga-app)
 * ke dalam project Android APK (app/src/main/assets/www)
 * + generate ikon launcher PNG (mdpi s.d. xxxhdpi).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const APK_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.resolve(APK_ROOT, '..', 'keuangan-keluarga-app');
const DEST_DIR = path.join(APK_ROOT, 'app', 'src', 'main', 'assets', 'www');

const INCLUDE_FILES = ['index.html', 'manifest.webmanifest'];
const INCLUDE_DIRS = ['css', 'js', 'icons'];

function copyRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) copyRecursive(srcPath, dstPath);
    else if (entry.isFile()) fs.copyFileSync(srcPath, dstPath);
  }
}

function syncWebAssets() {
  if (!fs.existsSync(SRC_DIR)) {
    throw new Error(`Folder sumber tidak ditemukan: ${SRC_DIR}`);
  }
  if (fs.existsSync(DEST_DIR)) {
    fs.rmSync(DEST_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(DEST_DIR, { recursive: true });

  let count = 0;
  for (const file of INCLUDE_FILES) {
    const s = path.join(SRC_DIR, file);
    if (!fs.existsSync(s)) throw new Error(`File wajib tidak ditemukan: ${s}`);
    fs.copyFileSync(s, path.join(DEST_DIR, file));
    count++;
  }
  for (const dir of INCLUDE_DIRS) {
    const s = path.join(SRC_DIR, dir);
    if (!fs.existsSync(s)) throw new Error(`Folder wajib tidak ditemukan: ${s}`);
    copyRecursive(s, path.join(DEST_DIR, dir));
    count += fs.readdirSync(s).length;
  }
  console.log(`[OK] ${count} file/aset web berhasil disalin ke ${DEST_DIR}`);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function inRoundedRect(nx, ny, x0, y0, x1, y1, rad) {
  if (nx < x0 || nx > x1 || ny < y0 || ny > y1) return false;
  const cx = nx < x0 + rad ? x0 + rad : (nx > x1 - rad ? x1 - rad : nx);
  const cy = ny < y0 + rad ? y0 + rad : (ny > y1 - rad ? y1 - rad : ny);
  return Math.hypot(nx - cx, ny - cy) <= rad;
}

function makeIconPng(size, round) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const rOuter = size * 0.48;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      // Gradient Emerald (#059669 -> #064e3b)
      const mix = Math.min(1, (nx + ny) * 0.62);
      let r = Math.round(5 * (1 - mix) + 6 * mix);
      let g = Math.round(150 * (1 - mix) + 78 * mix);
      let b = Math.round(105 * (1 - mix) + 59 * mix);
      let a = 255;

      if (round && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > rOuter) {
        r = 0; g = 0; b = 0; a = 0;
      }

      if (a > 0) {
        // Siluet atap rumah lembut
        const roofY = 0.22 + Math.abs(nx - 0.5) * 0.68;
        if (ny >= roofY && ny <= 0.44 && nx >= 0.18 && nx <= 0.82) {
          r = Math.min(255, r + 24);
          g = Math.min(255, g + 26);
          b = Math.min(255, b + 24);
        }

        // Badan dompet putih
        if (inRoundedRect(nx, ny, 0.22, 0.39, 0.78, 0.78, 0.08)) {
          r = 255; g = 255; b = 255;
          // Garis bibir dompet atas warna mint muda
          if (ny < 0.46) {
            r = 209; g = 250; b = 229;
          }
          // Dua garis aksen isi dompet
          if (inRoundedRect(nx, ny, 0.29, 0.54, 0.49, 0.58, 0.015) ||
              inRoundedRect(nx, ny, 0.29, 0.62, 0.43, 0.66, 0.015)) {
            r = 167; g = 243; b = 208;
          }
        }

        // Tutup kancing dompet emerald di kanan
        if (inRoundedRect(nx, ny, 0.57, 0.52, 0.81, 0.66, 0.05)) {
          r = 4; g = 120; b = 87;
          if (Math.hypot(nx - 0.64, ny - 0.59) <= 0.032) {
            r = 255; g = 255; b = 255;
          }
        }

        // Koin emas tabungan di atas dompet
        const coinDist = Math.hypot(nx - 0.44, ny - 0.34);
        if (coinDist <= 0.125) {
          if (coinDist >= 0.105) {
            r = 255; g = 255; b = 255;
          } else {
            r = 245; g = 158; b = 11;
            if (coinDist <= 0.075 && ny < 0.34) {
              r = 252; g = 211; b = 77;
            }
          }
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

function generateLauncherIcons() {
  const densities = [
    { dir: 'mipmap-mdpi', size: 48 },
    { dir: 'mipmap-hdpi', size: 72 },
    { dir: 'mipmap-xhdpi', size: 96 },
    { dir: 'mipmap-xxhdpi', size: 144 },
    { dir: 'mipmap-xxxhdpi', size: 192 }
  ];
  const resBase = path.join(APK_ROOT, 'app', 'src', 'main', 'res');
  for (const d of densities) {
    const outDir = path.join(resBase, d.dir);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'ic_launcher.png'), makeIconPng(d.size, false));
    fs.writeFileSync(path.join(outDir, 'ic_launcher_round.png'), makeIconPng(d.size, true));
  }
  console.log('[OK] Ikon launcher PNG Android (mdpi s.d. xxxhdpi) berhasil dibuat.');
}

syncWebAssets();
generateLauncherIcons();
