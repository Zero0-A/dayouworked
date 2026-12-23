'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngInfo(png) {
  assert.ok(png.subarray(0, 8).equals(PNG_SIGNATURE), 'PNG signature');
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    bitDepth: png[24],
    colorType: png[25],
    interlace: png[28],
  };
}

function paethPredictor(left, up, upperLeft) {
  const p = left + up - upperLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upperLeft);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return upperLeft;
}

/** Minimal decoder for non-interlaced 8-bit RGBA PNGs (what our icon script writes). */
function decodeRgbaPng(png) {
  const info = pngInfo(png);
  assert.equal(info.bitDepth, 8);
  assert.equal(info.colorType, 6);
  assert.equal(info.interlace, 0);

  const idat = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idat.push(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bytesPerPixel = 4;
  const stride = info.width * bytesPerPixel;
  assert.equal(raw.length, (stride + 1) * info.height);

  const pixels = Buffer.alloc(stride * info.height);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < info.height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bytesPerPixel ? row[x - bytesPerPixel] : 0;
      const up = previous[x];
      const upperLeft = x >= bytesPerPixel ? previous[x - bytesPerPixel] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) predictor = paethPredictor(left, up, upperLeft);
      else assert.equal(filter, 0);
      row[x] = (raw[y * (stride + 1) + 1 + x] + predictor) & 0xff;
    }
    previous = row;
  }
  return { ...info, pixels };
}

test('macOS template tray icons are 16pt and @2x 32px black/alpha glyphs', () => {
  for (const [file, size] of [['trayTemplate.png', 16], ['trayTemplate@2x.png', 32]]) {
    const png = fs.readFileSync(path.join(ROOT, 'assets', file));
    const image = decodeRgbaPng(png);
    assert.equal(image.width, size);
    assert.equal(image.height, size);
    let alphaMin = 255;
    let alphaMax = 0;
    for (let i = 0; i < image.pixels.length; i += 4) {
      assert.deepEqual([image.pixels[i], image.pixels[i + 1], image.pixels[i + 2]], [0, 0, 0]);
      alphaMin = Math.min(alphaMin, image.pixels[i + 3]);
      alphaMax = Math.max(alphaMax, image.pixels[i + 3]);
    }
    assert.equal(alphaMin, 0, 'template corners should be transparent');
    assert.equal(alphaMax, 255, 'glyph should contain solid strokes');
  }
});

test('icon.icns is a valid container with every standard modern PNG representation', () => {
  const icns = fs.readFileSync(path.join(ROOT, 'assets', 'icon.icns'));
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);

  const expected = new Map([
    ['icp4', 16], ['icp5', 32], ['icp6', 64],
    ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
    ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512],
  ]);
  const found = new Map();
  let offset = 8;
  while (offset < icns.length) {
    assert.ok(offset + 8 <= icns.length);
    const type = icns.toString('ascii', offset, offset + 4);
    const length = icns.readUInt32BE(offset + 4);
    assert.ok(length >= 8);
    assert.ok(offset + length <= icns.length);
    const payload = icns.subarray(offset + 8, offset + length);
    assert.ok(payload.subarray(0, 8).equals(PNG_SIGNATURE), `${type} embeds PNG`);
    found.set(type, pngInfo(payload));
    offset += length;
  }
  assert.equal(offset, icns.length);
  assert.deepEqual([...found.keys()].sort(), [...expected.keys()].sort());

  for (const [type, size] of expected) {
    const info = found.get(type);
    assert.equal(info.width, size, `${type} width`);
    assert.equal(info.height, size, `${type} height`);
  }
});

test('package exposes macOS build scripts and unsigned ad-hoc DMG/ZIP configuration', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.version, '1.2.0');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);

  assert.match(pkg.scripts['dist:mac:arm64'], /electron-builder --mac (dmg zip|--mac).*--arm64/);
  assert.match(pkg.scripts['dist:mac:x64'], /electron-builder --mac (dmg zip|--mac).*--x64/);
  assert.match(pkg.scripts['dist:mac'], /--x64 --arm64/);
  assert.match(pkg.scripts['dist:win'], /--win nsis --x64/);
  assert.match(pkg.scripts.dist, /dist:win/);

  const mac = pkg.build.mac;
  assert.equal(mac.icon, 'assets/icon.icns');
  assert.equal(mac.category, 'public.app-category.productivity');
  assert.deepEqual(mac.target, ['dmg', 'zip']);
  assert.equal(mac.identity, '-');
  assert.equal(mac.hardenedRuntime, false);
  assert.match(mac.artifactName, /\$\{version\}/);
  assert.match(mac.artifactName, /\$\{arch\}/);
  assert.match(mac.artifactName, /\.\$\{ext\}$/);

  assert.equal(pkg.build.win.icon, 'assets/icon.ico');
  assert.equal(pkg.build.nsis.installerIcon, 'assets/icon.ico');
});

test('macOS CI builds both architectures, verifies the bundle and publishes tagged releases', () => {
  const workflow = fs.readFileSync(
    path.join(ROOT, '.github', 'workflows', 'build-macos.yml'),
    'utf8',
  );
  assert.match(workflow, /runs-on: macos-latest/);
  assert.doesNotMatch(workflow, /matrix:/);
  assert.match(workflow, /npm ci/);
  assert.match(workflow, /run: npm run dist:mac\s/);
  assert.match(workflow, /CSC_FOR_PULL_REQUEST: 'true'/);
  assert.match(workflow, /node scripts\/verify-mac-build\.js/);
  assert.match(workflow, /EXPECTED_ARCH: 'x64,arm64'/);
  assert.match(workflow, /name: DayouWorked-macOS-all/);
  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)/);
  assert.match(workflow, /contents: write/);
  assert.match(workflow, /gh release upload/);
});

test('main-process, preload, renderer and verification scripts parse cleanly', () => {
  for (const file of [
    'src/main/main.js',
    'src/main/platform.js',
    'src/preload/preload.js',
    'src/renderer/app.js',
    'scripts/verify-mac-build.js',
  ]) {
    const result = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${file}:\n${result.stderr}`);
  }
});
