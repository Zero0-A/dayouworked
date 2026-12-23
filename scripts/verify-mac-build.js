'use strict';

/*
 * CI check for a packaged macOS app. Run on a Mac after `npm run dist:mac:*`:
 *   EXPECTED_ARCH=arm64 node scripts/verify-mac-build.js
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const EXPECTED_ARCH = (process.env.EXPECTED_ARCH || process.arch).toLowerCase();
const LIPO_ARCH = { arm64: 'arm64', x64: 'x86_64' }[EXPECTED_ARCH];

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

function run(file, args) {
  return execFileSync(file, args, { encoding: 'utf8' }).trim();
}

function readPlist(plist, key) {
  return run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
}

function findApps() {
  const releaseDir = path.join(__dirname, '..', 'release');
  if (!fs.existsSync(releaseDir)) fail('release/ does not exist; build the macOS app first.');

  return fs.readdirSync(releaseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('mac'))
    .map((entry) => path.join(releaseDir, entry.name, '出勤日历.app'))
    .filter((candidate) => fs.existsSync(path.join(candidate, 'Contents', 'Info.plist')));
}

function verifyApp(app) {
  const pkg = require('../package.json');
  const contents = path.join(app, 'Contents');
  const plist = path.join(contents, 'Info.plist');
  const resources = path.join(contents, 'Resources');
  const executableName = readPlist(plist, 'CFBundleExecutable');
  const executable = path.join(contents, 'MacOS', executableName);

  assert(fs.existsSync(executable), `Missing app executable: ${executable}`);
  const actualArch = run('/usr/bin/lipo', ['-archs', executable]);
  assert(actualArch.split(/\s+/).includes(LIPO_ARCH), `Expected ${LIPO_ARCH}, found: ${actualArch}`);

  const bundleId = readPlist(plist, 'CFBundleIdentifier');
  assert(bundleId === 'com.dayouworked.attendance', `Unexpected bundle id: ${bundleId}`);

  const version = readPlist(plist, 'CFBundleShortVersionString');
  assert(version === pkg.version, `App version ${version} does not match package.json ${pkg.version}`);

  const iconName = readPlist(plist, 'CFBundleIconFile');
  const iconPath = fs.existsSync(path.join(resources, iconName))
    ? path.join(resources, iconName)
    : path.join(resources, `${iconName}.icns`);
  assert(fs.existsSync(iconPath), `Missing CFBundleIconFile icon: ${iconName}`);
  assert(fs.existsSync(path.join(resources, 'icon.icns')), 'Missing Resources/icon.icns');

  assert(fs.existsSync(path.join(resources, 'app.asar')), 'Missing Resources/app.asar');
  for (const asset of ['icon.icns', 'trayTemplate.png', 'trayTemplate@2x.png']) {
    const unpacked = path.join(resources, 'app.asar.unpacked', 'assets', asset);
    assert(fs.existsSync(unpacked), `Missing unpacked asset: ${asset}`);
  }

  const verify = spawnSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], {
    encoding: 'utf8',
  });
  assert(verify.status === 0, `codesign --verify failed:\n${verify.stdout}\n${verify.stderr}`);

  const details = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', app], { encoding: 'utf8' });
  const signingText = `${details.stdout}\n${details.stderr}`;
  assert(details.status === 0, `Could not inspect code signature:\n${signingText}`);
  assert(/Signature=adhoc/.test(signingText), `Expected an ad-hoc signature:\n${signingText}`);

  return { app, arch: actualArch, version, executable };
}

function main() {
  assert(process.platform === 'darwin', 'macOS verification must run on a Mac.');
  assert(LIPO_ARCH, `Unsupported EXPECTED_ARCH: ${EXPECTED_ARCH} (use arm64 or x64).`);

  const apps = findApps();
  assert(apps.length > 0, 'No packaged 出勤日历.app found under release/mac*/.');

  for (const app of apps) {
    const result = verifyApp(app);
    console.log(`Verified ${path.relative(process.cwd(), app)} (${result.arch}, v${result.version}, ad-hoc signed)`);
  }
}

main();
