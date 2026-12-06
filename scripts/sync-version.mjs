import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const rootPkgPath = path.join(rootDir, 'package.json');
const desktopPkgPath = path.join(rootDir, 'desktop', 'package.json');
const androidGradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');

const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
const targetVersion = String(rootPkg.version || '1.0.0').trim();
const buildNumber = parseInt(process.env.BUILD_NUM || process.env.GITHUB_RUN_NUMBER || '1', 10) || 1;

if (fs.existsSync(desktopPkgPath)) {
  const desktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, 'utf8'));
  desktopPkg.version = targetVersion;
  fs.writeFileSync(desktopPkgPath, JSON.stringify(desktopPkg, null, 2) + '\n', 'utf8');
  console.log(`Synced desktop/package.json -> v${targetVersion}`);
}

if (fs.existsSync(androidGradlePath)) {
  let gradle = fs.readFileSync(androidGradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${buildNumber}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${targetVersion}"`);
  fs.writeFileSync(androidGradlePath, gradle, 'utf8');
  console.log(`Synced android/app/build.gradle -> v${targetVersion} (code ${buildNumber})`);
}
