export function summarizeDecks(result) {
  if (result?.isError) throw new Error('OP.GG 메타 덱 도구가 오류를 반환했습니다.');
  const textBlocks = result?.content?.filter((block) => block.type === 'text') ?? [];
  if (!textBlocks.length) throw new Error('메타 덱 응답에 JSON 텍스트가 없습니다.');
  let payload;
  for (const block of textBlocks) {
    try {
      const parsed = JSON.parse(block.text);
      if (Array.isArray(parsed.data)) {
        payload = parsed;
        break;
      }
    } catch {
      // A tool may include explanatory text alongside a JSON content block.
    }
  }
  if (!payload) throw new Error('OP.GG 메타 덱 응답 구조가 변경되었습니다.');

  const decks = payload.data.map((deck) => {
    const units = Array.isArray(deck.units) ? deck.units : [];
    const teamCode = typeof deck.teamCode === 'string' ? deck.teamCode : undefined;
    return {
      id: typeof deck.id === 'string' ? deck.id : null,
      name: deck.name?.ko_KR ?? deck.name?.en_US ?? '이름 미제공',
      set: teamCode?.match(/TFTSet(\d+)$/)?.[1] ?? null,
      unitCount: units.length,
      hasTeamCode: Boolean(teamCode),
      hasGuidePositions: units.some(
        (unit) => Number.isFinite(unit.cell?.x) && Number.isFinite(unit.cell?.y),
      ),
      hasGuideItems: units.some((unit) => Array.isArray(unit.items) && unit.items.length > 0),
    };
  });

  return {
    deckCount: payload.data.length,
    decks,
    coverage: {
      scope: 'provider_response',
      completeness: 'unverified',
      totalAvailableDecks: null,
      responseFields: Object.keys(payload),
    },
    sourceUpdatedAt: null,
    providerGameStatDateTime: typeof payload.metadata?.gameStatDateTime === 'string'
      ? payload.metadata.gameStatDateTime
      : null,
    note: '전체 반환 덱을 요약했으며 전체 가능한 덱이나 전체 추천 덱을 수집했다는 뜻은 아닙니다. hasGuidePositions·hasGuideItems는 최소 한 유닛에서 확인한 값입니다. 게임 적용도 검증하지 않았습니다.',
  };
}
