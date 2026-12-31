/**
 * Updates BOTH the program version and Build Kit version in lockstep,
 * synchronizes all manifest/installer/doc references, and removes stale Build Kit archives.
 * Usage:
 *   node scripts/bump-version.mjs 1.3
 *   node scripts/bump-version.mjs 1.3.1
 */
import fs from 'node:fs';
import path from 'node:path';

const arg = process.argv[2];
if (!arg || !/^\d+\.\d+(\.\d+)?$/.test(arg)) {
  console.error('Usage: node scripts/bump-version.mjs <major.minor[.patch]>  (e.g. 1.3)');
  process.exit(1);
}

const parts = arg.split('.');
const displayVersion = `${parts[0]}.${parts[1]}`;
const semver = parts.length === 3 ? arg : `${parts[0]}.${parts[1]}.0`;
const today = new Date().toISOString().slice(0, 10);

const root = process.cwd();
const versionPath = path.join(root, 'version.json');
const manifest = JSON.parse(fs.readFileSync(versionPath, 'utf8'));

manifest.version = semver;
manifest.displayVersion = displayVersion;
manifest.buildKitVersion = displayVersion;
manifest.buildNumber = (Number(manifest.buildNumber) || 1) + 1;
manifest.releaseDate = today;

fs.writeFileSync(versionPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

// Keep electron-builder.yml output folder, buildVersion, and installer artifact aligned
const builderPath = path.join(root, 'electron-builder.yml');
if (fs.existsSync(builderPath)) {
  let yml = fs.readFileSync(builderPath, 'utf8');
  yml = yml.replace(/^buildVersion:\s*".*"$/m, `buildVersion: "${semver}"`);
  yml = yml.replace(/output:\s*release\/v[\d.]+/m, `output: release/v${displayVersion}`);
  yml = yml.replace(
    /artifactName:\s*"RJSP-Media-Player-Setup-v[\d.]+-\$\{arch\}\.\$\{ext\}"/m,
    `artifactName: "RJSP-Media-Player-Setup-v${displayVersion}-\${arch}.\${ext}"`
  );
  fs.writeFileSync(builderPath, yml, 'utf8');
}

// Keep package.json version aligned
const pkgPath = path.join(root, 'package.json');
if (fs.existsSync(pkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.version = semver;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

// Keep NSIS fallback defines aligned
const nsiPath = path.join(root, 'scripts', 'installer.nsi');
if (fs.existsSync(nsiPath)) {
  let nsi = fs.readFileSync(nsiPath, 'utf8');
  nsi = nsi.replace(/(!define APP_VERSION\s+")[\d.]+(")/m, `$1${semver}$2`);
  nsi = nsi.replace(/(!define DISPLAY_VERSION\s+")[\d.]+(")/m, `$1${displayVersion}$2`);
  fs.writeFileSync(nsiPath, nsi, 'utf8');
}

// Keep Windows batch builder fallback strings aligned
const batPath = path.join(root, 'scripts', 'build-installer.bat');
if (fs.existsSync(batPath)) {
  let bat = fs.readFileSync(batPath, 'utf8');
  bat = bat.replace(/(RJSP-Media-Player-Build-Kit-v)[\d.]+(-win64\.zip)/g, `$1${displayVersion}$2`);
  bat = bat.replace(/(set "DISPLAY_VER=)[\d.]+(")/g, `$1${displayVersion}$2`);
  bat = bat.replace(/(set "SEM_VER=)[\d.]+(")/g, `$1${semver}$2`);
  fs.writeFileSync(batPath, bat, 'utf8');
}

// Keep server.ts and prepare-build-kit.mjs fallback version aligned
for (const rel of ['server.ts', path.join('scripts', 'prepare-build-kit.mjs')]) {
  const fullPath = path.join(root, rel);
  if (fs.existsSync(fullPath)) {
    let src = fs.readFileSync(fullPath, 'utf8');
    src = src.replace(
      /(displayVersion\s*\|\|\s*')[\d.]+(')/g,
      `$1${displayVersion}$2`
    );
    fs.writeFileSync(fullPath, src, 'utf8');
  }
}

// Keep BUILD_WINDOWS.md version references aligned
const docPath = path.join(root, 'BUILD_WINDOWS.md');
if (fs.existsSync(docPath)) {
  let doc = fs.readFileSync(docPath, 'utf8');
  doc = doc.replace(/Windows Desktop Build Kit \(v[\d.]+\)/g, `Windows Desktop Build Kit (v${displayVersion})`);
  doc = doc.replace(/\(`[\d.]+` \/ `[\d.]+`\)/g, `(\`${displayVersion}\` / \`${semver}\`)`);
  doc = doc.replace(/node scripts\/bump-version\.mjs [\d.]+/g, `node scripts/bump-version.mjs ${displayVersion}`);
  doc = doc.replace(/(RJSP-Media-Player-Build-Kit-v)[\d.]+(-win64\.zip)/g, `$1${displayVersion}$2`);
  doc = doc.replace(/(release[\\/])v[\d.]+([\\/]RJSP-Media-Player-Setup-)v[\d.]+(-x64\.exe)/g, `$1v${displayVersion}$2v${displayVersion}$3`);
  fs.writeFileSync(docPath, doc, 'utf8');
}

// Remove outdated Build Kit archives from previous versions
const buildKitDir = path.join(root, 'build-kit');
const currentZipName = `RJSP-Media-Player-Build-Kit-v${displayVersion}-win64.zip`;
if (fs.existsSync(buildKitDir)) {
  for (const entry of fs.readdirSync(buildKitDir)) {
    if (/^RJSP-Media-Player-Build-Kit-v[\d.]+-win64\.zip$/i.test(entry) && entry !== currentZipName) {
      fs.unlinkSync(path.join(buildKitDir, entry));
    }
  }
}

console.log(`Updated RJSP Media Player to Version ${displayVersion} (${semver}) and Build Kit v${displayVersion} (build #${manifest.buildNumber}).`);
