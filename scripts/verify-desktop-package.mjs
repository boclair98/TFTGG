import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
const require = createRequire(import.meta.url);
const asar = require('@electron/asar');
const { version } = require('../apps/desktop/package.json');
const directory = path.resolve('dist-windows', version);
const archive = path.join(directory, 'win-unpacked/resources/app.asar');
const installer = path.join(directory, `TFTGG-Setup-${version}.exe`);
const entries = asar.listPackage(archive);
const allowedRoots = new Set(['dist', 'electron', 'node_modules', 'package.json']);
const forbidden = [];
const envSecrets = Object.entries(process.env).filter(([name, value]) => /KEY|TOKEN|SECRET|PASSWORD/.test(name) && value && value.length >= 24).map(([, value]) => value);
const secretPatterns = [/RGAPI-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/];
let textFiles = 0;
for (const entry of entries) {
  const relative = entry.replace(/^[/\\]+/, '').replaceAll('\\', '/');
  if (!allowedRoots.has(relative.split('/')[0]) || /(^|\/)(?:\.env(?:\.[^/]*)?|\.data|\.local|\.git)(?:\/|$)/i.test(relative)
    || relative.startsWith('electron/tests/') || /\.(?:map|pem|p12|key|log)$/.test(relative)) forbidden.push(relative);
  if (!/\.(?:cjs|mjs|js|json|html|css|txt|ya?ml)$/.test(relative)) continue;
  const buffer = asar.extractFile(archive, path.normalize(relative));
  textFiles++;
  const content = buffer.toString('utf8');
  if (secretPatterns.some(pattern => pattern.test(content)) || envSecrets.some(value => content.includes(value))) {
    throw new Error('배포 파일에서 자격 증명으로 의심되는 값이 발견됐습니다. 값은 출력하지 않습니다.');
  }
}
assert.deepEqual(forbidden, [], '설치 앱에는 허용된 입력 경로만 들어가야 합니다.');
const application = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'));
assert.equal(application.main, 'electron/main.cjs');
assert.equal(application.version, version);
const installBytes = await readFile(installer);
assert.equal(installBytes.subarray(0, 2).toString(), 'MZ');
const archiveBytes = (await stat(archive)).size;
const report = { status: 'passed', installer: path.relative(process.cwd(), installer), installerBytes: installBytes.length,
  installerSha256: createHash('sha256').update(installBytes).digest('hex'), archiveBytes,
  packageEntries: entries.length, inspectedTextFiles: textFiles, forbiddenPaths: forbidden.length, detectedCredentials: 0,
  scope: 'NSIS artifact and packaged contents; separate from clean-machine installation and in-game validation' };
await mkdir('.local', { recursive: true });
await writeFile('.local/package-verification.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
