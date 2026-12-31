/**
 * Generates multi-resolution Windows icon assets (PNGs + multi-size .ico)
 * from the master 3D modeled icon image.
 *
 * Small sizes (16..128) are encoded as 32-bit BGRA BMP/DIB inside the .ico
 * for maximum compatibility with NSIS makensis.exe and Windows Explorer,
 * while 256x256 uses standard Vista+ PNG-in-ICO compression.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const sourcePath = path.join(root, 'src', 'assets', 'images', 'rjsp_icon_3d_model_1798692219492.jpg');
const outDir = path.join(root, 'build', 'icons');
const sizes = [16, 24, 32, 48, 64, 128, 256];

if (!fs.existsSync(sourcePath)) {
  console.error(`Master 3D icon not found at ${sourcePath}`);
  process.exit(1);
}

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.error('Install sharp temporarily to generate Windows ICO/PNG sizes: npm install --no-save sharp');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

// Rounded squircle alpha mask so Windows taskbar & shortcuts have clean transparent corners
async function createPngBuffer(size) {
  const radius = Math.round(size * 0.19);
  const maskSvg = Buffer.from(
    `<svg width="${size}" height="${size}"><rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="white"/></svg>`
  );
  return sharp(sourcePath)
    .resize(size, size, { fit: 'cover' })
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function createDibBuffer(pngBuffer, size) {
  const { data } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND mask)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(size * size * 4, 20); // biSizeImage

  // Bottom-up BGRA pixels
  const xorPixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const srcRow = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const sIdx = (srcRow * size + x) * 4;
      const dIdx = (y * size + x) * 4;
      xorPixels[dIdx] = data[sIdx + 2];     // B
      xorPixels[dIdx + 1] = data[sIdx + 1]; // G
      xorPixels[dIdx + 2] = data[sIdx];     // R
      xorPixels[dIdx + 3] = data[sIdx + 3]; // A
    }
  }

  // 1-bit AND mask padded to 4-byte row boundary (0 = opaque/alpha-controlled)
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andMask = Buffer.alloc(andRowBytes * size);

  return Buffer.concat([header, xorPixels, andMask]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Icon type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const img of entries) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(img.size >= 256 ? 0 : img.size, 0);
    entry.writeUInt8(img.size >= 256 ? 0 : img.size, 1);
    entry.writeUInt8(0, 2); // Palette
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(img.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += img.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.data)]);
}

const icoEntries = [];
for (const size of sizes) {
  const png = await createPngBuffer(size);
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
  const icoData = size < 256 ? await createDibBuffer(png, size) : png;
  icoEntries.push({ size, data: icoData });
}

fs.writeFileSync(path.join(outDir, 'icon.ico'), encodeIco(icoEntries));
console.log(`Generated ${sizes.length} PNG icons and multi-resolution build/icons/icon.ico from 3D master icon.`);
