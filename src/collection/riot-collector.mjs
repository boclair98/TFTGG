import { canonicalMatchId, MatchLimitError, normalizeTftMatch } from './riot-match-data.mjs';

function boundedInteger(value, name, maximum) {
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} 수집 범위가 올바르지 않습니다.`);
  }
}

// Join only within the raw response lifetime. A league snapshot proves
// membership at collection, not tier at game time or for every opponent.
function learningGroup(match, participants, challengers) {
  if (!challengers.size || match.providerEndOfGameResult !== 'GameComplete' || match.gameType !== 'standard') return;
  const ids = participants.map(p => p.puuid);
  if (ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== 8) return;
  const rosters = match.participants.flatMap(({slot,placement,units}) => {
    if (placement > 4 || !challengers.has(ids[slot]) || units.length < 6 || units.length > 10) return [];
    const roster = units.map(u=>u.characterId).sort();
    return new Set(roster).size === roster.length ? [roster] : [];
  });
  if (rosters.length) return { setNumber:match.setNumber, gameVersion:match.gameVersion, rosters };
}

/** One bounded local ingestion batch. Does not claim exhaustive coverage. */
export async function collectRiotMatches({
  client, dataset, maxPlayers = 3, matchesPerPlayer = 5,
  maxNewMatches = 15, start = 0, gameName = '', tagLine = '', now = () => new Date(), learning = false,
}) {
  boundedInteger(maxPlayers, '플레이어', 200);
  boundedInteger(matchesPerPlayer, '플레이어별 경기', 100);
  boundedInteger(maxNewMatches, '새 경기', 5000);
  if (!Number.isInteger(start) || start < 0) throw new Error('경기 시작 위치가 올바르지 않습니다.');
  if (Boolean(gameName) !== Boolean(tagLine)) throw new Error('Riot ID의 이름과 태그를 함께 설정하세요.');

  const counters = {
    seedPlayers: 0, discoveredMatchIds: 0, newMatches: 0,
    skippedExisting: 0, excludedOtherQueues: 0, excludedOtherPlatforms: 0, unavailableMatches: 0,
    excludedOutOfRange: 0,
  };
  const knownMatches = new Set(dataset.matches.map(match => canonicalMatchId(match.matchId)));
  const excludedMatches = new Set(dataset.excludedMatchIds.map(canonicalMatchId));
  const discovered = new Set();
  const challengers = new Set(), learningGroups = [];
  let stopReason = null;

  try {
    let seeds;
    if (gameName && tagLine) {
      const account = await client.getAccountByRiotId(gameName, tagLine);
      seeds = [account?.puuid];
    } else {
      const league = await client.getChallengerLeague();
      if (!Array.isArray(league?.entries)) throw new Error('리그 응답의 구조가 변경되었습니다.');
      seeds = [...league.entries]
        .sort((a, b) => (b.leaguePoints ?? 0) - (a.leaguePoints ?? 0))
        .map((entry) => entry.puuid);
      if (learning) for (const id of seeds) if (typeof id === 'string' && id.trim()) challengers.add(id);
    }
    seeds = [...new Set(seeds.filter((id) => typeof id === 'string' && id.length > 0))].slice(0, maxPlayers);
    if (!seeds.length) throw new Error('수집할 플레이어 식별자를 제공받지 못했습니다.');

    outer: for (const puuid of seeds) {
      const ids = await client.getMatchIds(puuid, { start, count: matchesPerPlayer });
      if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) {
        throw new Error('경기 목록 응답의 구조가 변경되었습니다.');
      }
      counters.seedPlayers++;
      for (const matchId of ids) {
        const id = canonicalMatchId(matchId);
        if (discovered.has(id)) continue;
        discovered.add(id);
        counters.discoveredMatchIds++;
        if (knownMatches.has(id) || excludedMatches.has(id)) {
          counters.skippedExisting++;
          continue;
        }
        if (matchId.split('_')[0].toLowerCase() !== dataset.platform.toLowerCase()) {
          excludedMatches.add(id);
          dataset.excludedMatchIds.push(matchId);
          counters.excludedOtherPlatforms++;
          continue;
        }
        let payload;
        try {
          payload = await client.getMatch(matchId);
        } catch (error) {
          if (error.status === 404) {
            counters.unavailableMatches++;
            continue;
          }
          throw error;
        }
        if (typeof payload?.metadata?.match_id !== 'string' || canonicalMatchId(payload.metadata.match_id) !== id) {
          throw new Error('요청한 경기와 응답의 식별자가 일치하지 않습니다.');
        }
        const queueId = payload.info?.queue_id ?? payload.info?.queueId;
        if (!Number.isInteger(queueId)) throw new Error('경기 큐를 확인할 수 없습니다.');
        if (queueId !== 1100) {
          excludedMatches.add(id);
          dataset.excludedMatchIds.push(matchId);
          counters.excludedOtherQueues++;
          continue;
        }
        let match;
        try {
          match = normalizeTftMatch(payload, {
            platform: dataset.platform, routing: dataset.routing, now: now(),
          });
        } catch (error) {
          if (!(error instanceof MatchLimitError)) throw error;
          // A bad local clock can be corrected on the next run.
          if (error.field !== 'collectedAt') {
            excludedMatches.add(id);
            dataset.excludedMatchIds.push(matchId);
          }
          counters.excludedOutOfRange++;
          continue;
        }
        const group = learningGroup(match,payload.info.participants,challengers);
        if (group) learningGroups.push(group);
        dataset.matches.push(match);
        knownMatches.add(id);
        counters.newMatches++;
        if (counters.newMatches >= maxNewMatches) break outer;
      }
    }
  } catch (error) {
    // Never forward upstream response bodies, request URLs, player IDs, or credentials.
    stopReason = {
      code: ['CONFIG', 'RATE_LIMIT', 'REQUEST_BUDGET', 'HTTP_ERROR', 'NETWORK', 'INVALID_JSON'].includes(error.code)
        ? error.code : 'DATA_INVALID',
      status: Number.isInteger(error.status) ? error.status : null,
      retryAfterSeconds: Number.isFinite(error.retryAfterSeconds) ? error.retryAfterSeconds : null,
    };
  }

  return {
    dataset,
    learningGroups,
    report: {
      status: stopReason ? 'partial' : 'finished_batch',
      seedType: gameName && tagLine ? 'specified_riot_id' : 'challenger_league_seed',
      counters,
      stopReason,
      coverage: '수집한 표본에 한정됩니다. 챌린저 시드 경기의 모든 참가자가 챌린저라는 뜻이 아닙니다.',
    },
  };
}
