const RESOURCE_FILES = {
  champions: 'tft-champion.json',
  items: 'tft-item.json',
  traits: 'tft-trait.json',
  augments: 'tft-augments.json',
};

export function inspectCatalogResource(kind, payload, bundleVersion) {
  if (!Object.hasOwn(RESOURCE_FILES, kind)) throw new Error('알 수 없는 카탈로그 종류입니다.');
  if (bundleVersion !== undefined && payload?.version !== bundleVersion) {
    throw new Error(`${kind}: Data Dragon 리소스 버전이 없거나 요청한 번들 버전과 다릅니다.`);
  }
  if (!payload?.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    throw new Error(`${kind}: Data Dragon 응답 구조가 변경되었습니다.`);
  }
  const entries = Object.values(payload.data);
  if (!entries.length) throw new Error(`${kind}: 빈 응답을 정상 카탈로그로 사용할 수 없습니다.`);
  const ids = new Set();
  const fieldCounts = new Map();
  for (const entry of entries) {
    if (typeof entry?.id !== 'string' || !entry.id || typeof entry.name !== 'string') {
      throw new Error(`${kind}: ID 또는 이름이 없는 항목이 있습니다.`);
    }
    if (ids.has(entry.id)) throw new Error(`${kind}: 중복된 ID가 있습니다.`);
    ids.add(entry.id);
    for (const field of Object.keys(entry)) {
      fieldCounts.set(field, (fieldCounts.get(field) ?? 0) + 1);
    }
  }
  return {
    resourceVersion: typeof payload.version === 'string' ? payload.version : null,
    entryCount: entries.length,
    fieldsOnEveryEntry: [...fieldCounts].filter(([, count]) => count === entries.length).map(([key]) => key).sort(),
    entries,
  };
}

export async function fetchRiotCatalog({ bundleVersion, locale = 'ko_KR', fetchImpl = fetch }) {
  if (typeof bundleVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(bundleVersion)) {
    throw new Error('Data Dragon 번들 버전을 명시하세요. 예: --version 16.24.1');
  }
  if (typeof locale !== 'string' || !/^[a-z]{2}_[A-Z]{2}$/.test(locale)) throw new Error('언어 형식은 ko_KR처럼 지정하세요.');
  const baseUrl = `https://ddragon.leagueoflegends.com/cdn/${bundleVersion}/data/${locale}/`;
  const resources = await Promise.all(Object.entries(RESOURCE_FILES).map(async ([kind, file]) => {
    const sourceUrl = baseUrl + file;
    const response = await fetchImpl(sourceUrl, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      throw new Error(`${kind}: Data Dragon HTTP ${response.status}. 다른 세트 데이터로 대체하지 않습니다.`);
    }
    const payload = await response.json();
    return [kind, { sourceUrl, ...inspectCatalogResource(kind, payload, bundleVersion) }];
  }));
  return {
    source: 'Riot Data Dragon',
    bundleVersion,
    locale,
    fetchedAt: new Date().toISOString(),
    livePatchVerified: false,
    playableRosterVerified: false,
    recommendationRulesVerified: false,
    resources: Object.fromEntries(resources),
  };
}
