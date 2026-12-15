import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { readSyncOptions, syncApiData } from './sync-api-data.mjs';
import { buildGuideLibrary } from './build-guide-library.mjs';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const intervalSeconds = Number(process.env.TFTGG_COLLECTION_INTERVAL_SECONDS ?? 900);
if (!Number.isInteger(intervalSeconds) || intervalSeconds < 60) throw new Error('수집 주기는 최소 60초인 정수여야 합니다.');
const options = readSyncOptions(process.argv.slice(2));
const abortController = new AbortController();
let collector;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { abortController.abort(); collector?.kill(); });

console.log(`TFTGG 수집 작업 시작: ${intervalSeconds}초 간격, 플랫폼 ${options.platform}. Ctrl+C로 종료합니다.`);
while (!abortController.signal.aborted) {
  const startedAt = Date.now();
  try {
    const exitCode = await new Promise((resolve, reject) => {
      collector = spawn(process.execPath, ['--env-file-if-exists=.env.local', 'scripts/collect-riot.mjs', '--max-requests', '40'], {
        cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'],
        env: { ...process.env, RIOT_PLATFORM: options.platform },
      });
      collector.once('error', () => reject(new Error('수집 프로세스 시작 실패')));
      collector.once('exit', code => resolve(code));
    });
    collector = null;
    if (abortController.signal.aborted) break;
    // A rate limit or partial collection can still leave successfully persisted snapshots.
    const {matches} = await syncApiData(options);
    if (matches && !abortController.signal.aborted && options.platform==='kr' && options.setNumber===19 &&
        options.bundleVersion==='16.24.1' && options.locale==='ko_KR') {
      await buildGuideLibrary({apiBaseUrl:options.apiBaseUrl,refresh:true});
    }
    if (exitCode !== 0) console.log('이번 수집은 전체 성공이 아닙니다. 체크포인트의 대기 시각과 다음 실행에서 복구합니다.');
  } catch (error) {
    console.error(`동기화 실패: ${error.message}`);
  }
  if (abortController.signal.aborted) break;
  const waitMs = Math.max(1000, intervalSeconds * 1000 - (Date.now() - startedAt));
  try { await delay(waitMs, undefined, { signal: abortController.signal }); } catch { break; }
}
console.log('TFTGG 수집 작업 종료');
