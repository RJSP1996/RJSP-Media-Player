/**
 * Updates BOTH the program version and Build Kit version in lockstep.
 * Usage:
 *   node scripts/bump-version.mjs 1.1
 *   node scripts/bump-version.mjs 1.2.3
 */
import fs from 'node:fs';
import path from 'node:path';

const arg = process.argv[2];
if (!arg || !/^\d+\.\d+(\.\d+)?$/.test(arg)) {
  console.error('Usage: node scripts/bump-version.mjs <major.minor[.patch]>  (e.g. 1.1)');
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
    /artifactName:\s*"RJSP-Medial-Player-Setup-v[\d.]+-\$\{arch\}\.\$\{ext\}"/m,
    `artifactName: "RJSP-Medial-Player-Setup-v${displayVersion}-\${arch}.\${ext}"`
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

console.log(`Updated RJSP Medial Player to Version ${displayVersion} (${semver}) and Build Kit v${displayVersion} (build #${manifest.buildNumber}).`);
