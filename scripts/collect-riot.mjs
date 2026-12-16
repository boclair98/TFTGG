import { readFile, mkdir, open, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { RiotApiClient } from '../src/integrations/riot-api.mjs';
import { collectRiotMatches } from '../src/collection/riot-collector.mjs';
import { buildCompositionStatistics } from '../src/collection/riot-match-data.mjs';
import { writeJsonAtomic } from '../src/collection/riot-dataset.mjs';
import { recoverCollection, saveCollection } from '../src/collection/learning-export.mjs';

const HELP = `TFTGG Riot 로컬 수집기

설정: .env.local의 RIOT_API_KEY (키를 명령행에 넣지 마세요.)
기본 실행: npm run collect:riot
연결만 확인: npm run check:riot
선택 옵션: --players 3 --matches-per-player 5 --max-new 15 --start 0 --max-requests 40
--learning: 새 경기 중 수집 시점 챌린저 본인의 4위 이내 최종 명단만 별도 저장
직접 실행: node --env-file=.env.local scripts/collect-riot.mjs [옵션]

표준 랭크 큐 1100만 저장합니다. 반복 실행은 기존 경기를 중복 저장하지 않습니다.
이 도구는 API 원본이나 플레이어 이름/PUUID를 저장·출력하지 않습니다.
`;

function parseOptions(args) {
  const result = { maxPlayers: 3, matchesPerPlayer: 5, maxNewMatches: 15, start: 0, maxRequests: 40 };
  const names = { '--players': 'maxPlayers', '--matches-per-player': 'matchesPerPlayer', '--max-new': 'maxNewMatches', '--start': 'start', '--max-requests': 'maxRequests' };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--help') return { help: true };
    if (arg === '--check') { result.check = true; continue; }
    if (arg === '--learning') { result.learning = true; continue; }
    if (!Object.hasOwn(names, arg) || seen.has(arg) || !/^\d+$/.test(args[index + 1] ?? '')) {
      throw new Error('수집 옵션이 올바르지 않습니다. --help로 사용법을 확인하세요.');
    }
    seen.add(arg);
    result[names[arg]] = Number(args[++index]);
  }
  const limits = { maxPlayers: [1, 200], matchesPerPlayer: [1, 100], maxNewMatches: [1, 5000], start: [0, 100000], maxRequests: [1, 10000] };
  for (const [name, [min, max]] of Object.entries(limits)) {
    if (!Number.isSafeInteger(result[name]) || result[name] < min || result[name] > max) {
      throw new Error('수집 범위가 허용된 값을 벗어났습니다. --help로 사용법을 확인하세요.');
    }
  }
  return result;
}

async function readCheckpoint(path) {
  try {
    const value = JSON.parse(await readFile(path, 'utf8'));
    if (!Number.isFinite(value.blockedUntilEpochMs) || value.blockedUntilEpochMs < 0) {
      throw new Error('수집 유예 기록을 확인할 수 없습니다.');
    }
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return { blockedUntilEpochMs: 0 };
    throw new Error('수집 유예 기록을 확인할 수 없습니다. 원본을 보존한 채 확인해야 합니다.');
  }
}

function failureMessage(reason) {
  if (reason.status === 401 || reason.status === 403) return '키가 만료됐거나 유효하지 않거나 해당 API 권한이 없습니다. 개발자 포털에서 확인해 주세요.';
  if (reason.code === 'RATE_LIMIT') return 'Riot 요청 제한으로 중단했습니다. 표시된 재개 시각 이후 다시 실행하세요.';
  if (reason.code === 'REQUEST_BUDGET') return '이번 실행의 요청 예산에 도달했습니다. 저장된 결과를 유지했습니다.';
  if (reason.code === 'CONFIG') return '로컬 API 키와 서버 설정을 확인하세요.';
  return 'API 응답 또는 데이터 형식 확인이 필요합니다. 저장된 결과를 유지했습니다.';
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  if (options.help) { console.log(HELP); return; }
  const platform = (process.env.RIOT_PLATFORM || 'kr').toLowerCase();
  const routing = (process.env.RIOT_ROUTING || 'asia').toLowerCase();
  if (options.learning && (process.env.RIOT_GAME_NAME?.trim() || process.env.RIOT_TAG_LINE?.trim())) {
    throw new Error('학습 자료는 챌린저 목록으로만 수집할 수 있습니다.');
  }
  const client = new RiotApiClient({ apiKey: process.env.RIOT_API_KEY, platform, routing, maxRequests: options.maxRequests });
  const directory = resolve('.data', 'riot', platform);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lockPath = join(directory, 'collection.lock');
  let lock;
  try { lock = await open(lockPath, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('같은 서버의 수집이 이미 실행 중이거나 이전 실행의 잠금이 남아 있습니다. README의 복구 절차를 확인하세요.');
    throw error;
  }
  const checkpointPath = join(directory, 'checkpoint.json');
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    const checkpoint = await readCheckpoint(checkpointPath);
    if (Date.now() < checkpoint.blockedUntilEpochMs) {
      console.log(JSON.stringify({ status: 'deferred', resumeAfter: new Date(checkpoint.blockedUntilEpochMs).toISOString(), message: 'Riot의 요청 제한 유예 기간입니다. 외부 요청을 보내지 않았습니다.' }, null, 2));
      process.exitCode = 2;
      return;
    }
    if (options.check) {
      try {
        const league = await client.getChallengerLeague();
        if (!Array.isArray(league?.entries)) throw new Error('리그 응답 형식이 변경되었습니다.');
        console.log(JSON.stringify({ status: 'connected', platform, routing, seedEntries: league.entries.length, credentialPrinted: false }, null, 2));
      } catch (error) {
        console.error(failureMessage(error));
        process.exitCode = 1;
      } finally {
        if (client.blockedUntilEpochMs > Date.now()) await writeJsonAtomic(checkpointPath, { blockedUntilEpochMs: client.blockedUntilEpochMs });
      }
      return;
    }

    const paths={matches:join(directory,'matches.json'), pending:join(directory,'learning.pending.json'),
      learning:resolve('.data','learning',platform)};
    const previous=await recoverCollection(paths,{platform,routing});
    const dataset={...previous,matches:[...previous.matches],excludedMatchIds:[...previous.excludedMatchIds]};
    const collection = await collectRiotMatches({
      client, dataset, ...options,
      gameName: process.env.RIOT_GAME_NAME?.trim() ?? '',
      tagLine: process.env.RIOT_TAG_LINE?.trim() ?? '',
    });
    if (client.blockedUntilEpochMs > Date.now()) {
      await writeJsonAtomic(checkpointPath, { blockedUntilEpochMs: client.blockedUntilEpochMs });
    }
    await saveCollection(paths,previous,collection);
    const statistics = {
      ...buildCompositionStatistics(collection.dataset.matches),
      datasetHash: createHash('sha256').update(JSON.stringify(collection.dataset)).digest('hex'),
      generatedAt: new Date().toISOString(),
    };
    await writeJsonAtomic(join(directory, 'statistics.json'), statistics);
    console.log(JSON.stringify({
      ...collection.report,
      requests: client.requestCount,
      storedMatches: collection.dataset.matches.length,
      learningBoards: collection.learningGroups.reduce((sum,g)=>sum+g.rosters.length,0),
      excludedOutOfRange: statistics.excludedOutOfRange,
      observedBoards: statistics.totalBoards,
      compositionGroups: statistics.groups.length,
      savedTo: '.data/riot/' + platform + '/',
      ...(collection.report.stopReason ? { message: failureMessage(collection.report.stopReason) } : {}),
      ...(client.blockedUntilEpochMs > Date.now() ? { resumeAfter: new Date(client.blockedUntilEpochMs).toISOString() } : {}),
    }, null, 2));
    if (collection.report.stopReason) process.exitCode = 2;
  } finally {
    await lock.close().catch(() => {});
    await unlink(lockPath).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  }
}

main().catch((error) => {
  // Only local validation messages may reach here. Never display upstream bodies or env values.
  const safeMessage = error?.code === 'CONFIG' ? 'RIOT_API_KEY와 서버 설정을 .env.local에서 확인하세요.'
    : error?.code === 'EACCES' || error?.code === 'EPERM' ? '로컬 수집 파일에 접근할 권한이 없습니다.'
    : error?.code ? '로컬 수집 파일 또는 설정을 확인할 수 없습니다. 원본을 보존하고 확인하세요.'
    : '수집 설정이나 저장 데이터가 올바르지 않습니다. --help와 README의 복구 절차를 확인하세요.';
  console.error(safeMessage);
  process.exitCode = 1;
});
