import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const roots = ['tests', 'apps/desktop/electron/tests', 'apps/desktop/src/tests'];
const files = (await Promise.all(roots.map(async directory => (await readdir(directory))
  .filter(name => /\.test\.(mjs|cjs)$/.test(name)).map(name => `${directory}/${name}`)))).flat();
const child = spawn(process.execPath, ['--test', ...files], { stdio: 'inherit', windowsHide: true });
child.once('error', () => { console.error('테스트 프로세스를 시작하지 못했습니다.'); process.exitCode = 1; });
child.once('exit', (code) => { process.exitCode = code ?? 1; });
