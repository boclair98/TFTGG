import type { Catalog, Composition, Deck, DeckInput, DeckUnit } from './types';

export const MAX_UNITS = 128;
export const MAX_ITEMS = 16;
export const MAX_JSON_BYTES = 2 * 1024 * 1024;
export function emptyDeck(releaseId = ''): DeckInput { return { name: '', notes: '', releaseId, units: [] }; }
export function deckInput(deck: DeckInput | Deck): DeckInput {
  return { name: deck.name, notes: deck.notes, releaseId: deck.releaseId,
    units: deck.units.map(unit => ({ ...unit, itemIds: [...unit.itemIds] })) };
}
export function deckSignature(deck: DeckInput) { return JSON.stringify(deckInput(deck)); }
export function newUnit(characterId: string, cell: number | null): DeckUnit {
  return { instanceId: crypto.randomUUID(), characterId, cell, starLevel: 1, itemIds: [] };
}
export function compositionDeck(composition: Composition, releaseId: string): DeckInput {
  return { name: '관측 조합으로 만든 덱', notes: '최종 기물 구성을 가져왔습니다. 배치·별·장비는 직접 정해 주세요.',
    releaseId, units: composition.unitIds.map(id => newUnit(id, null)) };
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function exactFields(value: Record<string, unknown>, keys: string[], label: string) {
  const found = Object.keys(value);
  if (found.length !== keys.length || found.some(key => !keys.includes(key))) throw new Error(`${label}의 필수 항목 또는 형식을 확인해 주세요.`);
}

export function validateDeck(input: unknown, catalog?: Catalog): DeckInput {
  if (!record(input)) throw new Error('덱 데이터는 JSON 객체여야 합니다.');
  exactFields(input, ['name', 'notes', 'releaseId', 'units'], '덱');
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120) throw new Error('덱 이름은 1~120자로 입력해 주세요.');
  if (typeof input.notes !== 'string' || input.notes.length > 10_000) throw new Error('메모는 10,000자까지 저장할 수 있습니다.');
  if (typeof input.releaseId !== 'string' || !input.releaseId.trim() || input.releaseId.length > 160) throw new Error('카탈로그 버전 정보가 없거나 형식이 올바르지 않습니다.');
  if (catalog && input.releaseId !== catalog.releaseId) throw new Error('현재 카탈로그와 다른 버전의 덱입니다. 원본 JSON을 보존하고 해당 버전에서 열어 주세요.');
  if (!Array.isArray(input.units) || input.units.length > MAX_UNITS) throw new Error(`기물은 준비 영역을 포함해 ${MAX_UNITS}개까지 저장할 수 있습니다.`);
  const champions = catalog ? new Set(catalog.champions.map(entry => entry.id)) : undefined;
  const items = catalog ? new Set(catalog.items.map(entry => entry.id)) : undefined;
  const instances = new Set<string>(); const cells = new Set<number>();
  const units = input.units.map((unit, index): DeckUnit => {
    if (!record(unit)) throw new Error(`${index + 1}번째 기물 형식이 올바르지 않습니다.`);
    exactFields(unit, ['instanceId', 'characterId', 'starLevel', 'itemIds', 'cell'], '기물');
    if (typeof unit.instanceId !== 'string' || !unit.instanceId.trim() || unit.instanceId.length > 160 || instances.has(unit.instanceId)) throw new Error('기물 인스턴스 ID가 없거나 중복됐습니다.');
    instances.add(unit.instanceId);
    if (typeof unit.characterId !== 'string' || !unit.characterId.trim() || unit.characterId.length > 160 || (champions && !champions.has(unit.characterId))) throw new Error('카탈로그에서 찾을 수 없는 기물이 포함돼 있습니다.');
    if (!Number.isInteger(unit.starLevel) || Number(unit.starLevel) < 1 || Number(unit.starLevel) > 4) throw new Error('별 단계는 1~4 사이의 정수여야 합니다.');
    if (unit.cell !== null && (!Number.isInteger(unit.cell) || Number(unit.cell) < 0 || Number(unit.cell) > 27)) throw new Error('보드 위치는 0~27 또는 준비 영역(null)이어야 합니다.');
    if (typeof unit.cell === 'number') { if (cells.has(unit.cell)) throw new Error('같은 보드 칸에 여러 기물이 있습니다.'); cells.add(unit.cell); }
    if (!Array.isArray(unit.itemIds) || unit.itemIds.length > MAX_ITEMS
      || unit.itemIds.some(id => typeof id !== 'string' || !id.trim() || id.length > 160 || (items && !items.has(id)))) throw new Error(`장비 ID를 확인해 주세요. 기물당 최대 ${MAX_ITEMS}개를 보존합니다.`);
    return { instanceId: unit.instanceId, characterId: unit.characterId, starLevel: Number(unit.starLevel), itemIds: [...unit.itemIds] as string[], cell: unit.cell as number | null };
  });
  return { name: input.name, notes: input.notes, releaseId: input.releaseId, units };
}

export function parseDeckJson(text: string, catalog?: Catalog) {
  if (new TextEncoder().encode(text).length > MAX_JSON_BYTES) throw new Error('가져올 JSON은 2MiB 이하여야 합니다.');
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new Error('JSON 문법을 확인해 주세요. 원본 입력은 그대로 보존됩니다.'); }
  if (!record(payload) || payload.format !== 'TFTGG/1') throw new Error('TFTGG/1 형식의 덱 JSON을 붙여 넣어 주세요. Riot 팀 코드와 다른 형식입니다.');
  exactFields(payload, ['format', 'deck'], '가져오기 JSON');
  return validateDeck(payload.deck, catalog);
}
export function exportDeckJson(deck: DeckInput) { return JSON.stringify({ format: 'TFTGG/1', deck: deckInput(deck) }, null, 2); }
export function displayDate(value: string | null | undefined) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return '시각 미제공';
  return new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

export function moveDeckUnit(deck: DeckInput, instanceId: string, cell: number | null): DeckInput {
  if (cell !== null && (!Number.isInteger(cell) || cell < 0 || cell > 27)) throw new Error('이동할 보드 위치가 올바르지 않습니다.');
  const source = deck.units.find(unit => unit.instanceId === instanceId);
  if (!source || source.cell === cell) return deck;
  const occupant = cell === null ? undefined : deck.units.find(unit => unit.cell === cell);
  return { ...deck, units: deck.units.map(unit => unit.instanceId === instanceId ? { ...unit, cell }
    : occupant && unit.instanceId === occupant.instanceId ? { ...unit, cell: source.cell } : unit) };
}
export function mirrorDeck(deck: DeckInput): DeckInput {
  return { ...deck, units: deck.units.map(unit => ({ ...unit, cell: unit.cell === null ? null : Math.floor(unit.cell / 7) * 7 + 6 - unit.cell % 7 })) };
}
export function fillEmptyCells(deck: DeckInput): { deck: DeckInput; placed: number; remaining: number } {
  const occupied = new Set(deck.units.flatMap(unit => unit.cell === null ? [] : [unit.cell]));
  const free = Array.from({ length: 28 }, (_, index) => index).filter(cell => !occupied.has(cell));
  let placed = 0;
  const units = deck.units.map(unit => unit.cell === null && placed < free.length ? { ...unit, cell: free[placed++] } : unit);
  return { deck: { ...deck, units }, placed, remaining: units.filter(unit => unit.cell === null).length };
}
export function duplicateDeckUnit(deck: DeckInput, instanceId: string): DeckInput {
  if (deck.units.length >= MAX_UNITS) throw new Error(`기물은 준비 영역을 포함해 ${MAX_UNITS}개까지 보존할 수 있어요.`);
  const original = deck.units.find(unit => unit.instanceId === instanceId);
  if (!original) return deck;
  return { ...deck, units: [...deck.units, { ...original, instanceId: crypto.randomUUID(), itemIds: [...original.itemIds], cell: null }] };
}
export function plainDescription(value: string | null | undefined) {
  return (value || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g, entity => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' })[entity] || entity).replace(/\s+/g, ' ').trim();
}
export function validateDraftDeck(input: unknown, catalog?: Catalog): DeckInput {
  if (!record(input) || typeof input.name !== 'string' || input.name.length > 120) throw new Error('초안의 이름 형식을 확인할 수 없습니다.');
  const value = validateDeck({ ...input, name: input.name.trim() ? input.name : '이름 없는 초안' }, catalog);
  return { ...value, name: input.name };
}
