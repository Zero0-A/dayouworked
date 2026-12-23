'use strict';

/*
 * CI check for packaged macOS apps. Run on a Mac after `npm run dist:mac*`:
 *   EXPECTED_ARCH=arm64 node scripts/verify-mac-build.js
 *   EXPECTED_ARCH=x64,arm64 node scripts/verify-mac-build.js
 * Without EXPECTED_ARCH, every packaged app is checked against the supported
 * architectures and none is required to be present.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const LIPO_ARCH = { arm64: 'arm64', x64: 'x86_64' };
const REQUESTED_ARCHES = process.env.EXPECTED_ARCH
  ? process.env.EXPECTED_ARCH.split(',').map((arch) => arch.trim().toLowerCase()).filter(Boolean)
  : [];
for (const arch of REQUESTED_ARCHES) {
  assert(Object.hasOwn(LIPO_ARCH, arch), `Unsupported EXPECTED_ARCH entry: ${arch} (use arm64 or x64).`);
}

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
  const actualTokens = actualArch.split(/\s+/);
  const knownArches = Object.keys(LIPO_ARCH).filter((arch) => actualTokens.includes(LIPO_ARCH[arch]));
  assert(knownArches.length === 1, `Expected a single supported architecture (arm64 or x64), found: ${actualArch}`);
  const appArch = knownArches[0];
  if (REQUESTED_ARCHES.length > 0) {
    assert(REQUESTED_ARCHES.includes(appArch), `Unexpected ${appArch} app; expected ${REQUESTED_ARCHES.join(' / ')}.`);
  }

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

  return { app, arch: appArch, version, executable };
}

function main() {
  assert(process.platform === 'darwin', 'macOS verification must run on a Mac.');

  const apps = findApps();
  assert(apps.length > 0, 'No packaged 出勤日历.app found under release/mac*/.');

  const verifiedArches = new Set();
  for (const app of apps) {
    const result = verifyApp(app);
    verifiedArches.add(result.arch);
    console.log(`Verified ${path.relative(process.cwd(), app)} (${result.arch}, v${result.version}, ad-hoc signed)`);
  }
  for (const arch of REQUESTED_ARCHES) {
    assert(verifiedArches.has(arch), `No packaged ${arch} app was verified (found: ${[...verifiedArches].join(', ') || 'none'}).`);
  }
}

main();
