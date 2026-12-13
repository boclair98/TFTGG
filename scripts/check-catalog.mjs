import { fetchRiotCatalog } from '../src/integrations/riot-catalog.mjs';

async function main() {
  const args = process.argv.slice(2);
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    if (!['--version', '--locale'].includes(key) || !args[index + 1]) {
      throw new Error('사용법: npm run check:catalog -- --version 16.24.1 [--locale ko_KR]');
    }
    if (Object.hasOwn(options, key)) throw new Error(`중복된 옵션: ${key}`);
    options[key] = args[index + 1];
  }
  const catalog = await fetchRiotCatalog({
    bundleVersion: options['--version'],
    locale: options['--locale'] ?? 'ko_KR',
  });
  console.log(JSON.stringify({
    ...catalog,
    resources: Object.fromEntries(Object.entries(catalog.resources).map(([kind, resource]) => {
      const { entries, ...summary } = resource;
      return [kind, { ...summary, loadedEntryCount: entries.length }];
    })),
    note: '모든 반환 항목을 로드했습니다. 덤프 항목 수는 플레이 가능한 챔피언 수가 아니며, 특성 관계·아이템 효과·팀 코드 ID와 추천 공략의 완전성을 검증한 결과가 아닙니다.',
  }, null, 2));
}

main().catch((error) => {
  console.error(`카탈로그 확인 실패: ${error.message}`);
  process.exitCode = 1;
});
