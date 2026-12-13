const MATCH_FIELDS = [
  'matchId', 'platform', 'routing', 'queueId', 'setNumber', 'gameVersion', 'gameType',
  'playedAt', 'gameCreatedAt', 'collectedAt', 'providerEndOfGameResult', 'participants',
];
const PARTICIPANT_FIELDS = ['slot', 'placement', 'units'];
const UNIT_FIELDS = ['characterId', 'starLevel', 'itemNames', 'itemIds'];
export const STANDARD_RANKED_QUEUE_ID = 1100;

function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 형식이 올바르지 않습니다.`);
  }
}

function requireString(value, label) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n\u0000]/.test(value)) {
    throw new Error(`${label} 값이 없거나 형식이 올바르지 않습니다.`);
  }
  return value;
}

function requireInteger(value, label, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label} 숫자 형식이 올바르지 않습니다.`);
  }
  return value;
}

function assertMatchPlatform(matchId, platform) {
  if (!/^[A-Za-z][A-Za-z0-9]*_\d+$/.test(matchId)
    || matchId.split('_')[0].toLowerCase() !== platform.toLowerCase()) {
    throw new Error('경기 ID의 플랫폼이 수집 지역과 다르거나 경기 ID 형식이 불명확합니다.');
  }
}

function requireFields(value, fields, label) {
  requireObject(value, label);
  const keys = Object.keys(value);
  if (keys.length !== fields.length || keys.some((key) => !fields.includes(key))) {
    throw new Error(`${label} 저장 스키마에 허용되지 않은 필드 또는 누락이 있습니다.`);
  }
}

function requireIsoTimestamp(value, label) {
  requireString(value, label);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
    throw new Error(`${label} 시각 형식이 올바르지 않습니다.`);
  }
}

function fromEpochMilliseconds(value, label) {
  requireInteger(value, label, Date.UTC(2019, 0, 1), Date.UTC(2100, 0, 1));
  return new Date(value).toISOString();
}

function normalizeOptionalItems(unit, sourceField, kind) {
  if (!Object.hasOwn(unit, sourceField)) return null;
  const values = unit[sourceField];
  if (!Array.isArray(values)) throw new Error('유닛 아이템 목록 형식이 올바르지 않습니다.');
  return values.map((value) => kind === 'string'
    ? requireString(value, '아이템 이름 ID')
    : requireInteger(value, '아이템 숫자 ID'));
}

export function normalizeTftMatch(payload, { platform, routing, now = new Date() } = {}) {
  requireObject(payload, '경기 응답');
  requireObject(payload.metadata, '경기 metadata');
  requireObject(payload.info, '경기 info');
  const info = payload.info;
  if (info.queue_id !== STANDARD_RANKED_QUEUE_ID) {
    throw new Error('표준 랭크 큐 1100의 경기만 이 저장 형식에 수집할 수 있습니다.');
  }
  if (!Array.isArray(info.participants) || info.participants.length !== 8) {
    throw new Error('표준 랭크 경기에는 정확히 8명의 참가자가 필요합니다.');
  }
  const collectedDate = new Date(now);
  if (!Number.isFinite(collectedDate.getTime())) throw new Error('수집 시각이 올바르지 않습니다.');
  const match = {
    matchId: requireString(payload.metadata.match_id, '경기 ID'),
    platform: requireString(platform, '플랫폼'),
    routing: requireString(routing, '라우팅'),
    queueId: info.queue_id,
    setNumber: requireInteger(info.tft_set_number, 'TFT 세트 번호', 1),
    gameVersion: requireString(info.game_version, '게임 클라이언트 버전'),
    gameType: requireString(info.tft_game_type, 'TFT 게임 유형'),
    playedAt: fromEpochMilliseconds(info.game_datetime, 'game_datetime'),
    gameCreatedAt: Object.hasOwn(info, 'gameCreation')
      ? fromEpochMilliseconds(info.gameCreation, 'gameCreation')
      : null,
    collectedAt: collectedDate.toISOString(),
    providerEndOfGameResult: typeof info.endOfGameResult === 'string'
      ? info.endOfGameResult
      : null,
    participants: info.participants.map((participant, slot) => {
      requireObject(participant, '참가자');
      if (!Array.isArray(participant.units)) throw new Error('참가자 유닛 목록이 없습니다.');
      return {
        slot,
        placement: requireInteger(participant.placement, '참가자 최종 순위', 1, 8),
        units: participant.units.map((unit) => {
          requireObject(unit, '유닛');
          return {
            characterId: requireString(unit.character_id, '유닛 ID'),
            starLevel: requireInteger(unit.tier, '유닛 별 단계', 1),
            itemNames: normalizeOptionalItems(unit, 'itemNames', 'string'),
            itemIds: normalizeOptionalItems(unit, 'items', 'integer'),
          };
        }),
      };
    }),
  };
  assertNormalizedMatch(match);
  return match;
}

export function assertNormalizedMatch(match) {
  requireFields(match, MATCH_FIELDS, '정규화 경기');
  for (const key of ['matchId', 'platform', 'routing', 'gameVersion', 'gameType']) {
    requireString(match[key], key);
  }
  assertMatchPlatform(match.matchId, match.platform);
  if (match.queueId !== STANDARD_RANKED_QUEUE_ID) throw new Error('저장 데이터에는 표준 랭크 경기만 허용됩니다.');
  requireInteger(match.setNumber, 'TFT 세트 번호', 1);
  for (const key of ['playedAt', 'collectedAt']) requireIsoTimestamp(match[key], key);
  if (match.gameCreatedAt !== null) requireIsoTimestamp(match.gameCreatedAt, 'gameCreatedAt');
  if (match.providerEndOfGameResult !== null && typeof match.providerEndOfGameResult !== 'string') {
    throw new Error('공급자의 경기 종료 상태 형식이 올바르지 않습니다.');
  }
  if (!Array.isArray(match.participants) || match.participants.length !== 8) {
    throw new Error('표준 랭크 경기에는 정확히 8명의 참가자가 필요합니다.');
  }
  const slots = new Set();
  const placements = new Set();
  for (const participant of match.participants) {
    requireFields(participant, PARTICIPANT_FIELDS, '저장 참가자');
    requireInteger(participant.slot, '경기 내 참가자 슬롯', 0, 7);
    requireInteger(participant.placement, '참가자 최종 순위', 1, 8);
    if (slots.has(participant.slot) || placements.has(participant.placement)) {
      throw new Error('경기 내 참가자 슬롯 또는 순위가 중복됐습니다.');
    }
    slots.add(participant.slot);
    placements.add(participant.placement);
    if (!Array.isArray(participant.units)) throw new Error('참가자 유닛 목록 형식이 올바르지 않습니다.');
    for (const unit of participant.units) {
      requireFields(unit, UNIT_FIELDS, '저장 유닛');
      requireString(unit.characterId, '유닛 ID');
      requireInteger(unit.starLevel, '유닛 별 단계', 1);
      for (const [field, kind] of [['itemNames', 'string'], ['itemIds', 'integer']]) {
        const values = unit[field];
        if (values === null) continue;
        if (!Array.isArray(values)) throw new Error('저장 아이템 목록 형식이 올바르지 않습니다.');
        for (const value of values) {
          if (kind === 'string') requireString(value, '아이템 이름 ID');
          else requireInteger(value, '아이템 숫자 ID');
        }
      }
    }
  }
  return match;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function matchSnapshotIdentity(match) {
  assertNormalizedMatch(match);
  const { collectedAt, ...snapshot } = match;
  return stableJson(snapshot);
}

export function buildCompositionStatistics(matches) {
  if (!Array.isArray(matches)) throw new Error('집계할 경기 목록 형식이 올바르지 않습니다.');
  const uniqueMatches = new Map();
  for (const match of matches) {
    assertNormalizedMatch(match);
    const key = JSON.stringify([match.platform, match.routing, match.matchId]);
    const existing = uniqueMatches.get(key);
    if (existing && matchSnapshotIdentity(existing) !== matchSnapshotIdentity(match)) {
      throw new Error('같은 경기 ID의 내용이 충돌해 집계를 중단했습니다.');
    }
    if (!existing) uniqueMatches.set(key, match);
  }
  const groups = new Map();
  let totalBoards = 0;
  let excludedEmptyBoards = 0;
  let eligibleMatches = 0;
  let excludedUnverifiedResults = 0;
  for (const match of uniqueMatches.values()) {
    // This is a conservative acceptance policy, not an exhaustive provider enum.
    // Unknown and aborted results remain stored but do not contribute statistics.
    if (match.providerEndOfGameResult !== 'GameComplete') {
      excludedUnverifiedResults++;
      continue;
    }
    eligibleMatches++;
    for (const participant of match.participants) {
      if (!participant.units.length) { excludedEmptyBoards++; continue; }
      const unitIds = participant.units.map((unit) => unit.characterId).sort();
      const scope = {
        platform: match.platform,
        routing: match.routing,
        queueId: match.queueId,
        setNumber: match.setNumber,
        gameVersion: match.gameVersion,
        gameType: match.gameType,
        unitIds,
      };
      const key = stableJson(scope);
      const group = groups.get(key) ?? { ...scope, sampleBoards: 0, wins: 0, top4: 0, placementSum: 0 };
      group.sampleBoards++;
      group.wins += Number(participant.placement === 1);
      group.top4 += Number(participant.placement <= 4);
      group.placementSum += participant.placement;
      groups.set(key, group);
      totalBoards++;
    }
  }
  const summaries = [...groups.values()].map(({ placementSum, ...group }) => ({
    ...group,
    averagePlacement: placementSum / group.sampleBoards,
    winRate: group.wins / group.sampleBoards,
    top4Rate: group.top4 / group.sampleBoards,
  }));
  summaries.sort((left, right) => right.sampleBoards - left.sampleBoards
    || left.averagePlacement - right.averagePlacement
    || stableJson(left).localeCompare(stableJson(right)));
  return {
    schemaVersion: 1,
    scope: 'observed_standard_ranked_boards',
    queueId: STANDARD_RANKED_QUEUE_ID,
    totalMatches: uniqueMatches.size,
    eligibleMatches,
    excludedUnverifiedResults,
    totalBoards,
    excludedEmptyBoards,
    groups: summaries,
    coverage: {
      completeness: 'unverified',
      samplingFrame: 'locally_collected_standard_ranked_matches',
      representativePopulation: false,
      allPossibleCompositions: false,
      completionResultPolicy: 'GameComplete_only',
    },
  };
}
