import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { watchPatch } from '../src/collection/patch-watch.mjs';

async function main(args) {
  const usage = '사용법: node scripts/patch-watch.mjs [--dry-run | --help]';
  if (args.length === 1 && args[0] === '--help') {
    console.log(`${usage}\n공식 Data Dragon 한국어 번들을 점검합니다. --dry-run은 로컬 기록과 복구를 생략합니다.`);
    return;
  }
  if (args.length > 1 || (args.length && args[0] !== '--dry-run')) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const result = await watchPatch({ dryRun: args[0] === '--dry-run' });
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'failed' || result.local.lockCleanupFailed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch {
    console.error('패치 감시 실행에 실패했습니다. 저장소 상태를 확인하세요.');
    process.exitCode = 1;
  }
}
