import type { DeckUnit } from './types';
import { gateFor } from './set19-guide';

// A teaching layout for set 19 only. Riot match history doesn't supply cell positions.
const front = new Set('AkaliKDA Akali_TrueDamage Alistar Amumu Annie BaronNashor Braum Briar Camille DrMundo Ekko Elise Evelynn Galio Garen Gragas Graves Gwen Illaoi Jax Katarina Kayn Kennen Kobuko KSante LeeSin Leona Lillia Locke Mordekaiser Nasus Nidalee Nunu Olaf Pyke Qiyana Rakan Rell Renekton Sett Shyvana Smeech Swain Taric Thresh Tibbers Vi Viego Vladimir Wukong Yasuo Yone Yorick Zac'.split(' ').map(id => 'DA_' + id + '19'));
const frontCells = [3, 2, 4, 1, 5, 0, 6, 10, 9, 11, 8, 12, 7, 13];
const backCells = [26, 22, 24, 21, 27, 23, 25, 15, 19, 17, 14, 20, 16, 18];
const frontFirst = [...frontCells, ...backCells];
const backFirst = [...backCells, ...frontCells];
export const isFront = (id:string) => front.has(id);

// A subset of a target lineup, not a reconstruction of earlier rounds.
export function guideSteps(ids: string[], champions: ReadonlyMap<string, {cost?: number | null}>) {
  const priority = (id:string) => {
    const cost = champions.get(id)?.cost ?? 99;
    const gate = gateFor(id);
    // Keep cheap, ungated units first, and push level-gated unlocks past the 4-unit opening.
    const gatePenalty = gate ? (gate.level ?? 4) * 10 : 0;
    return cost + gatePenalty;
  };
  const sorted = ids.map((characterId, index) => ({
    instanceId:String(index), characterId, itemIds:[], starLevel:1, cell:null,
  })).sort((a,b) => priority(a.characterId) - priority(b.characterId));
  const ordered: typeof sorted = [];
  const seen = new Set<string>();
  for (const unit of sorted) {
    if (seen.has(unit.characterId)) continue;
    seen.add(unit.characterId);
    ordered.push(unit);
  }
  // Keep a frontline and a backline when both exist without pulling high-level unlocks into early slots.
  const canLead = (id: string) => (gateFor(id)?.level ?? 0) < 7;
  const other = ordered.findIndex(u => front.has(u.characterId) !== front.has(ordered[0].characterId) && canLead(u.characterId));
  if (other > 1) ordered.splice(1,0,...ordered.splice(other,1));
  ordered.push(...sorted.filter(u => !ordered.includes(u)));
  return examplePlacement(ordered);
}

export function guideBoard(steps: DeckUnit[], count: number, mirrored: boolean) {
  return steps.slice(0,count).map(unit => !mirrored || unit.cell === null ? unit :
    {...unit, cell:unit.cell + 6 - 2 * (unit.cell % 7)});
}

export function examplePlacement(units: DeckUnit[]): DeckUnit[] {
  const occupied = new Set(units.flatMap(unit => unit.cell === null ? [] : [unit.cell]));
  return units.map(unit => {
    if (unit.cell !== null) return unit;
    const order = front.has(unit.characterId) ? frontFirst : backFirst;
    const cell = order.find(n => !occupied.has(n));
    if (cell === undefined) return unit;
    occupied.add(cell);
    return { ...unit, cell };
  });
}
