type Roster = {id: string; unitIds: string[]; sampleBoards: number};
type Candidate = {composition: Roster; matchedIds: string[]; missingIds: string[]; matchingItemIds: string[]; craftableItemIds: string[]};

export function rosterMatches<T extends Roster>(composition: T, inventoryCounts: ReadonlyMap<string, number>) {
  const remaining = new Map(inventoryCounts);
  const matchedIds: string[] = [];
  const missingIds: string[] = [];
  for (const id of composition.unitIds) {
    const count = remaining.get(id) ?? 0;
    if (count > 0) {
      matchedIds.push(id);
      remaining.set(id, count - 1);
    } else missingIds.push(id);
  }
  return { composition, matchedIds, missingIds, insights: null, matchingItemIds: [] as string[], craftableItemIds: [] as string[] };
}

export function compareCandidates(a: Candidate, b: Candidate) {
  return b.matchedIds.length - a.matchedIds.length
    || b.matchingItemIds.length - a.matchingItemIds.length
    || Number(b.craftableItemIds.length > 0) - Number(a.craftableItemIds.length > 0)
    || a.missingIds.length - b.missingIds.length
    || b.composition.sampleBoards - a.composition.sampleBoards
    || a.composition.id.localeCompare(b.composition.id);
}
