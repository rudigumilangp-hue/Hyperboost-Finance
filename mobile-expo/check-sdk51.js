const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NODE_MODULES = path.join(ROOT, 'node_modules');
const args = process.argv.slice(2);

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function toForwardSlash(p) {
  return String(p || '').replace(/\\/g, '/');
}

function checkSdk51() {
  const issues = [];

  if (!fs.existsSync(NODE_MODULES)) {
    return ['node_modules belum ada'];
  }

  const expectedPrefixes = {
    expo: '51.',
    'expo-font': '12.',
    'expo-modules-core': '1.12.',
    'expo-asset': '10.',
    'expo-constants': '16.',
    'expo-file-system': '17.',
    'expo-keep-awake': '13.',
    'expo-linear-gradient': '13.',
    'expo-status-bar': '1.12.',
    'expo-system-ui': '3.',
    '@expo/vector-icons': '14.0.',
    'react-native': '0.74.'
  };

  for (const [pkg, prefix] of Object.entries(expectedPrefixes)) {
    const pkgJsonPath = path.join(NODE_MODULES, ...pkg.split('/'), 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      issues.push(`${pkg} belum terpasang`);
      continue;
    }
    try {
      const ver = String(readJson(pkgJsonPath).version || '');
      if (!ver.startsWith(prefix)) {
        issues.push(`${pkg} versi ${ver} tidak cocok dengan Expo SDK 51 (harus ${prefix}*)`);
      }
    } catch {
      issues.push(`${pkg} package.json rusak`);
    }
  }

  // Pastikan tidak ada modul Android di node_modules yang memakai expo-module-gradle-plugin (SDK 52+)
  const checkBuildGradle = (gradlePath, label) => {
    if (!fs.existsSync(gradlePath)) return;
    try {
      const content = fs.readFileSync(gradlePath, 'utf8');
      if (content.includes('expo-module-gradle-plugin')) {
        issues.push(`${label} memakai expo-module-gradle-plugin (versi SDK 52+, tidak cocok dengan SDK 51)`);
      }
    } catch {
      // Abaikan file yang tidak bisa dibaca
    }
  };

  for (const entry of fs.readdirSync(NODE_MODULES, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('@')) {
      const scopeDir = path.join(NODE_MODULES, entry.name);
      for (const sub of fs.readdirSync(scopeDir, { withFileTypes: true })) {
        if (!sub.isDirectory()) continue;
        checkBuildGradle(
          path.join(scopeDir, sub.name, 'android', 'build.gradle'),
          `${entry.name}/${sub.name}`
        );
      }
    } else if (entry.name.startsWith('expo')) {
      checkBuildGradle(
        path.join(NODE_MODULES, entry.name, 'android', 'build.gradle'),
        entry.name
      );
    }
  }

  return issues;
}

function patchGradle() {
  const androidDir = path.join(ROOT, 'android');
  if (!fs.existsSync(androidDir)) {
    console.error('[GAGAL] Folder android tidak ditemukan.');
    process.exit(1);
  }

  const sdkDir = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
  const javaHome = process.env.BUILD_JAVA_HOME || process.env.JAVA_HOME || '';

  if (sdkDir) {
    const localPropsPath = path.join(androidDir, 'local.properties');
    fs.writeFileSync(localPropsPath, `sdk.dir=${toForwardSlash(sdkDir)}\n`, 'utf8');
    console.log(`[OK] Menulis android\\local.properties -> ${toForwardSlash(sdkDir)}`);
  }

  const gradlePropsPath = path.join(androidDir, 'gradle.properties');
  let props = fs.existsSync(gradlePropsPath) ? fs.readFileSync(gradlePropsPath, 'utf8') : '';

  const upsert = (key, value) => {
    const re = new RegExp(`^${key.replace(/\./g, '\\.')}=.*$`, 'm');
    if (re.test(props)) {
      props = props.replace(re, `${key}=${value}`);
    } else {
      props = props.replace(/\s*$/, '') + `\n${key}=${value}\n`;
    }
  };

  upsert('android.compileSdkVersion', '34');
  upsert('android.targetSdkVersion', '34');
  upsert('android.minSdkVersion', '23');
  upsert('android.buildToolsVersion', '34.0.0');
  upsert('org.gradle.jvmargs', '-Xmx2048m -XX:MaxMetaspaceSize=512m');
  if (javaHome) {
    upsert('org.gradle.java.home', toForwardSlash(javaHome));
    console.log(`[OK] Menyetel org.gradle.java.home -> ${toForwardSlash(javaHome)}`);
  }

  fs.writeFileSync(gradlePropsPath, props.replace(/\r?\n/g, '\n'), 'utf8');
  console.log('[OK] Memperbarui android\\gradle.properties (SDK 34 + RAM 2GB)');
}

function cleanStale() {
  for (const target of ['node_modules', 'package-lock.json', 'android']) {
    const full = path.join(ROOT, target);
    if (fs.existsSync(full)) {
      console.log(`[CLEAN] Menghapus ${target}...`);
      fs.rmSync(full, { recursive: true, force: true });
    }
  }
}

if (args.includes('--patch-gradle')) {
  patchGradle();
  process.exit(0);
}

if (args.includes('--clean')) {
  cleanStale();
  process.exit(0);
}

const issues = checkSdk51();
if (issues.length > 0) {
  console.log('[CHECK] Ditemukan ketidakcocokan Expo SDK 51:');
  for (const issue of issues) {
    console.log('  - ' + issue);
  }
  process.exit(2);
}

console.log('[OK] Semua modul Expo SDK 51 sinkron (expo-font 12.x, tanpa expo-module-gradle-plugin).');
process.exit(0);
