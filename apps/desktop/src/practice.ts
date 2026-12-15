import { rosterMatches, compareCandidates } from './roster';
import { api, ApiError, getApiBaseUrl, validateApiBaseUrl } from './api';
import { fillEmptyCells, MAX_UNITS, newUnit, validateDeck } from './model';
import { PRACTICE_COMPONENT_IDS, practiceRecipes } from './practice-recipes';
import library from './guide-library.json';
import { examplePlacement } from './example-placement';
import type { Catalog, Composition, CompositionInsights, CompositionPage, DeckInput, DeckUnit } from './types';

export type PracticeInput = { units: DeckUnit[]; itemIds: string[] };
type BundledRoster = typeof library.decks[number] & {setNumber:number};
export type PracticeCandidate = {
  composition: Composition | BundledRoster;
  matchedIds: string[];
  missingIds: string[];
  insights: CompositionInsights | null;
  matchingItemIds: string[];
  craftableItemIds: string[];
};

type ObservedDetails = { insights: CompositionInsights; itemIds: ReadonlySet<string> };
type PracticeSnapshot = { compositions: Composition[]; details: Map<string, Promise<ObservedDetails>>; indexed: Map<string, Set<string>> };

const pageSize = 100;
const allSlotItems = new Set(['DA_ThiefsGloves', 'DA_ThiefsGlovesRadiant']);
const readAgain = '관측 조합이 바뀌었거나 일부를 불러오지 못했어요. 입력을 유지한 채 다시 시도해 주세요.';
const wrongSet = '현재 세트의 기물과 관측 조합이 일치하지 않아요. 카탈로그를 새로고침한 뒤 다시 시도해 주세요.';

function requireCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new DOMException('이전 연습 조회를 중단했어요.', 'AbortError');
}

function inventory(input: PracticeInput, catalog: Catalog) {
  const deck = validateDeck({ name: '연습 배치 예시', notes: '', releaseId: catalog.releaseId, units: input.units }, catalog);
  const itemIds = new Set(catalog.items.map(item => item.id));
  if (!Array.isArray(input.itemIds) || input.itemIds.some(id => !itemIds.has(id))) {
    throw new Error('현재 세트에서 사용할 수 있는 장비를 선택해 주세요.');
  }
  return { deck, itemIds, looseItems: [...input.itemIds] };
}

function exactComposition(actual: Composition, expected: Composition) {
  return actual?.id === expected.id && actual.setNumber === expected.setNumber
    && actual.gameVersion === expected.gameVersion && actual.sampleBoards === expected.sampleBoards
    && actual.platform === expected.platform && actual.queueId === expected.queueId && actual.gameType === expected.gameType
    && Array.isArray(actual.unitIds) && actual.unitIds.length === expected.unitIds.length
    && actual.unitIds.every((id, index) => id === expected.unitIds[index]);
}

export function observedItems(insights: CompositionInsights | null, composition: PracticeCandidate['composition'], itemIds: ReadonlySet<string>) {
  const result = new Map<string, Map<string, number>>();
  if ('equipment' in composition) {
    for (const {champion,item,count} of composition.equipment) {
      if (!itemIds.has(item)) continue;
      if (!result.has(champion)) result.set(champion,new Map());
      result.get(champion)!.set(item,count);
    }
    return result;
  }
  if (!insights || !exactComposition(insights.composition, composition) || !Array.isArray(insights.units)) return result;
  const champions = new Set(composition.unitIds);
  for (const unit of insights.units) {
    if (!unit || !champions.has(unit.characterId) || !Array.isArray(unit.equipment?.items)) continue;
    const items = new Map<string, number>();
    for (const observed of unit.equipment.items) {
      if (observed?.idType === 'name' && typeof observed.itemId === 'string' && itemIds.has(observed.itemId)
          && Number.isSafeInteger(observed.instances) && observed.instances > 0 && observed.instances <= unit.equipment.knownInstances) {
        items.set(observed.itemId, observed.instances);
      }
    }
    result.set(unit.characterId, items);
  }
  return result;
}

function rosterIsKnown(composition: PracticeCandidate['composition'], championIds: ReadonlySet<string>) {
  return Array.isArray(composition.unitIds) && composition.unitIds.length > 0 && composition.unitIds.length <= MAX_UNITS
    && composition.unitIds.every(id => championIds.has(id));
}

async function allCompositions(readPage: (page: number) => Promise<CompositionPage>) {
  const first = await readPage(0);
  const summary = first?.dataSummary;
  const total = first?.totalElements;
  if (!summary || !Number.isSafeInteger(total) || total < 0 || first.totalPages !== Math.ceil(total / pageSize)
      || summary.groups !== total || !Number.isSafeInteger(summary.boards) || summary.boards < 0
      || !Number.isSafeInteger(summary.matches) || summary.matches < 0
      || (summary.lastIngestedAt !== null && typeof summary.lastIngestedAt !== 'string')) throw new Error(readAgain);
  const found = new Map<string, Composition>();
  let boards = 0;
  for (let page = 0; page < Math.max(1, first.totalPages); page++) {
    const response = page === 0 ? first : await readPage(page);
    const current = response?.dataSummary;
    if (!current || response.page !== page || response.size !== pageSize || !Array.isArray(response.items)
        || response.items.length !== Math.min(pageSize, total - page * pageSize)
        || response.totalElements !== total || response.totalPages !== first.totalPages
        || current.lastIngestedAt !== summary.lastIngestedAt || current.matches !== summary.matches
        || current.boards !== summary.boards || current.groups !== summary.groups) throw new Error(readAgain);
    for (const row of response.items) {
      if (typeof row?.id !== 'string' || !row.id || found.has(row.id)
          || !Number.isSafeInteger(row.sampleBoards) || row.sampleBoards < 1) throw new Error(readAgain);
      found.set(row.id, row);
      boards += row.sampleBoards;
    }
  }
  if (found.size !== total || boards !== summary.boards) throw new Error(readAgain);
  return { all: [...found.values()], asOf: summary.lastIngestedAt };
}

function practiceTargets<T extends PracticeCandidate['composition']>(catalog:Catalog,{deck,looseItems}:ReturnType<typeof inventory>,rows:T[]) {
  const inventoryCounts = new Map<string, number>();
  for (const unit of deck.units) inventoryCounts.set(unit.characterId, (inventoryCounts.get(unit.characterId) ?? 0) + 1);
  const ownedItemIds = [...new Set([...looseItems, ...deck.units.flatMap(unit => unit.itemIds)])]
    .filter(id => !PRACTICE_COMPONENT_IDS.includes(id));
  const craftableItemIds = practiceRecipes(catalog, looseItems)
    .filter(recipe => recipe.missing.length === 0).map(recipe => recipe.itemId);
  const eligible = rows.map(row => rosterMatches(row, inventoryCounts))
    .filter(candidate => (!deck.units.length || candidate.matchedIds.length > 0)
      && deck.units.length + candidate.missingIds.length <= MAX_UNITS);
  return {eligible,ownedItemIds,craftableItemIds};
}

export function bundledPractice(catalog:Catalog,input:PracticeInput) {
  if (catalog.releaseId!==library.catalog.releaseId) throw new Error(wrongSet);
  const rows = library.decks.filter(row=>row.unitIds.length>=6).map(row=>({...row,setNumber:catalog.setNumber}));
  const {eligible,ownedItemIds,craftableItemIds} = practiceTargets(catalog,inventory(input,catalog),rows);
  const candidates = eligible.filter(candidate=>{
    const ids = new Set(candidate.composition.equipment.map(e=>e.item));
    candidate.matchingItemIds = ownedItemIds.filter(id=>ids.has(id));
    candidate.craftableItemIds = craftableItemIds.filter(id=>ids.has(id));
    return candidate.matchedIds.length || candidate.matchingItemIds.length || candidate.craftableItemIds.length;
  }).sort(compareCandidates).slice(0,3);
  return {candidates,considered:rows.length};
}

export function createPracticeSearch(catalog: Catalog, apiBaseUrl: string) {
  const origin = validateApiBaseUrl(apiBaseUrl);
  const { releaseId, setNumber } = catalog;
  const championIds = new Set(catalog.champions.map(champion => champion.id));
  const catalogItemIds = new Set(catalog.items.map(item => item.id));
  let snapshot: PracticeSnapshot | undefined;
  let pendingSnapshot: Promise<PracticeSnapshot> | undefined;

  async function requireScope(isCurrent: () => boolean) {
    const activeOrigin = validateApiBaseUrl(await getApiBaseUrl());
    requireCurrent(isCurrent);
    if (origin !== activeOrigin) {
      throw new ApiError(409, { code: 'API_ORIGIN_CHANGED', message: '서버 주소가 바뀌었어요. 현재 서버에서 다시 시도해 주세요.' });
    }
    if (catalog.releaseId !== releaseId || catalog.setNumber !== setNumber) throw new Error(wrongSet);
  }

  function read<T>(path: string) {
    return api<T>('GET', path, undefined, origin);
  }

  async function getSnapshot() {
    if (snapshot) return snapshot;
    pendingSnapshot ??= allCompositions(page => read<CompositionPage>(`/api/v1/compositions?page=${page}&size=${pageSize}&sort=sample&minSamples=1`))
      .then(({all, asOf}) => {
        const compositions = all.filter(row => row.setNumber === setNumber);
        if (compositions.some(row => !rosterIsKnown(row, championIds)) || (all.length > 0 && compositions.length === 0)) throw new Error(wrongSet);
        const indexed = new Map<string, Set<string>>();
        if (releaseId === library.catalog.releaseId && asOf === library.asOf) {
          const lookup = new Map(library.decks.map(row => [row.id, row]));
          for (const row of compositions) {
            const local = lookup.get(row.id);
            if (local && row.sampleBoards === local.sampleBoards && row.unitIds.length === local.unitIds.length
                && row.unitIds.every((id, i) => id === local.unitIds[i])) {
              indexed.set(row.id, new Set(local.equipment.map(e => e.item).filter(id => catalogItemIds.has(id))));
            }
          }
        }
        snapshot = { compositions, details: new Map(), indexed };
        return snapshot;
      }).finally(() => { pendingSnapshot = undefined; });
    return pendingSnapshot;
  }

  function getDetails(source: PracticeSnapshot, composition: Composition) {
    const { id } = composition;
    const cached = source.details.get(id);
    if (cached) return cached;
    const pending = read<CompositionInsights>(`/api/v1/compositions/${encodeURIComponent(id)}/insights`)
      .then(insights => {
        if (!insights?.composition || !Array.isArray(insights.units)) throw new Error(readAgain);
        if (!exactComposition(insights.composition, composition)) {
          if (snapshot === source) snapshot = undefined;
          throw new Error(readAgain);
        }
        const observed = observedItems(insights, composition, catalogItemIds);
        return { insights, itemIds: new Set([...observed.values()].flatMap(items => [...items.keys()])) };
      }).catch(error => {
        source.details.delete(id);
        throw error;
      });
    source.details.set(id, pending);
    return pending;
  }

  return async function search(
    input: PracticeInput,
    isCurrent: () => boolean = () => true,
  ): Promise<{ candidates: PracticeCandidate[]; considered: number }> {
    requireCurrent(isCurrent);
    const owned = inventory(input,catalog);
    if (!owned.deck.units.length && !owned.looseItems.length) return { candidates: [], considered: 0 };

    try {
      await requireScope(isCurrent);
      const source = await getSnapshot();
      requireCurrent(isCurrent);
      const {eligible,ownedItemIds,craftableItemIds} = practiceTargets(catalog,owned,source.compositions);
      // Score equipment before trimming. A newer server snapshot needs fresh item data.
      if (ownedItemIds.length || craftableItemIds.length) {
        let next = 0;
        async function score() {
          while (next < eligible.length) {
            requireCurrent(isCurrent);
            const candidate = eligible[next++];
            const ids = source.indexed.get(candidate.composition.id) ??
              (await getDetails(source, candidate.composition)).itemIds;
            candidate.matchingItemIds = ownedItemIds.filter(id => ids.has(id));
            candidate.craftableItemIds = craftableItemIds.filter(id => ids.has(id));
          }
        }
        await Promise.all(Array.from({length: Math.min(4, eligible.length)}, score));
      }
      requireCurrent(isCurrent);
      const closest = eligible.filter(c => c.matchedIds.length || c.matchingItemIds.length || c.craftableItemIds.length)
        .sort(compareCandidates).slice(0, 3);
      const candidates = await Promise.all(closest.map(async candidate => {
        try {
          const details = await getDetails(source, candidate.composition);
          return { ...candidate, insights: details.insights,
            matchingItemIds: ownedItemIds.filter(id => details.itemIds.has(id)),
            craftableItemIds: craftableItemIds.filter(id => details.itemIds.has(id)) };
        } catch (error) {
          if (error instanceof ApiError && ['API_ORIGIN_CHANGED', 'WORKSPACE_SCOPE_CHANGED'].includes(error.code)) throw error;
          return candidate;
        }
      }));
      await requireScope(isCurrent);
      if (snapshot !== source) throw new Error(readAgain);
      return { candidates: candidates.sort(compareCandidates), considered: source.compositions.length };
    } catch (error) {
      requireCurrent(isCurrent);
      throw error;
    }
  };
}

function canEquip(unit: DeckUnit, itemId: string) {
  const equipped = unit.itemIds;
  if (!equipped.length) return true;
  return equipped.length < 3 && !equipped.includes(itemId)
    && !allSlotItems.has(itemId) && !equipped.some(id => allSlotItems.has(id));
}

export function createPracticePlan(
  input: PracticeInput,
  catalog: Catalog,
  candidate?: PracticeCandidate,
): { deck: DeckInput; equipment: { instanceId: string; itemId: string; samples: number }[]; unusedItemIds: string[] } {
  const { deck, itemIds, looseItems } = inventory(input, catalog);
  const equipment: { instanceId: string; itemId: string; samples: number }[] = [];
  const unusedItemIds: string[] = [];
  const arrange = (value: DeckInput) => catalog.setNumber === 19
    ? { ...value, units: examplePlacement(value.units) } : fillEmptyCells(value).deck;
  if (!candidate) return { deck: arrange(deck), equipment, unusedItemIds: looseItems };
  const { composition } = candidate;
  if (composition.setNumber !== catalog.setNumber || !rosterIsKnown(composition, new Set(catalog.champions.map(champion => champion.id)))) {
    throw new Error(wrongSet);
  }
  const available = [...deck.units].sort((a, b) => Number(a.cell === null) - Number(b.cell === null));
  const target = composition.unitIds.map(id => {
    const found = available.findIndex(unit => unit.characterId === id);
    return found < 0 ? newUnit(id, null) : available.splice(found, 1)[0];
  });
  const reserves = available.map(unit => ({ ...unit, cell: null }));
  if (target.length + reserves.length > MAX_UNITS) throw new Error(`준비 영역을 포함해 ${MAX_UNITS}개까지 저장할 수 있어요. 보유 기물을 줄여 다시 시도해 주세요.`);
  const observed = observedItems(candidate.insights, composition, itemIds);
  for (const itemId of looseItems) {
    let best: DeckUnit | undefined;
    let samples = 0;
    for (const unit of target) {
      const count = observed.get(unit.characterId)?.get(itemId) ?? 0;
      if (count <= samples || !canEquip(unit, itemId)) continue;
      best = unit;
      samples = count;
    }
    if (!best) { unusedItemIds.push(itemId); continue; }
    best.itemIds.push(itemId);
    equipment.push({ instanceId: best.instanceId, itemId, samples });
  }
  const placed = arrange({ ...deck, units: target });
  return { deck: { ...placed, units: [...placed.units, ...reserves] }, equipment, unusedItemIds };
}
