import type { Catalog } from './types';

const componentIds = [
  'DA_Component_BFSword',
  'DA_Component_RecurveBow',
  'DA_Component_NeedlesslyLargeRod',
  'DA_Component_TearOfTheGoddess',
  'DA_Component_ChainVest',
  'DA_Component_NegatronCloak',
  'DA_Component_GiantsBelt',
  'DA_Component_SparringGloves',
] as const;

export const PRACTICE_COMPONENT_IDS: readonly string[] = componentIds;

const [sword, bow, rod, tear, vest, cloak, belt, gloves] = componentIds;
type Components = readonly [string, string];
type PracticeRecipe = { itemId: string; components: Components; missing: string[] };

// Set 19 Patch 19.1 recipe pairs verified against both public item guides.
// https://op.gg/ko/tft/game-guide/items
// https://tactics.tools/info/items
// IDs come from Riot Data Dragon 16.24.1.
const recipes = new Map<string, Components>([
  ['DA_Deathblade', [sword, sword]],
  ['DA_GiantSlayer', [sword, bow]],
  ['DA_HextechGunblade', [sword, rod]],
  ['DA_SpearOfShojin', [sword, tear]],
  ['DA_EdgeOfNight', [sword, vest]],
  ['DA_Bloodthirster', [sword, cloak]],
  ['DA_SteraksGage', [sword, belt]],
  ['DA_InfinityEdge', [sword, gloves]],
  ['DA_RedBuff', [bow, bow]],
  ['DA_GuinsoosRageblade', [bow, rod]],
  ['DA_VoidStaff', [bow, tear]],
  ['DA_TitansResolve', [bow, vest]],
  ['DA_KrakensFury', [bow, cloak]],
  ['DA_NashorsTooth', [bow, belt]],
  ['DA_LastWhisper', [bow, gloves]],
  ['DA_RabadonsDeathcap', [rod, rod]],
  ['DA_ArchangelsStaff', [rod, tear]],
  ['DA_Crownguard', [rod, vest]],
  ['DA_IonicSpark', [rod, cloak]],
  ['DA_Morellonomicon', [rod, belt]],
  ['DA_JeweledGauntlet', [rod, gloves]],
  ['DA_BlueBuff', [tear, tear]],
  ['DA_ProtectorsVow', [tear, vest]],
  ['DA_AdaptiveHelm', [tear, cloak]],
  ['DA_SpiritVisage', [tear, belt]],
  ['DA_HandOfJustice', [tear, gloves]],
  ['DA_BrambleVest', [vest, vest]],
  ['DA_GargoyleStoneplate', [vest, cloak]],
  ['DA_SunfireCape', [vest, belt]],
  ['DA_SteadfastHeart', [vest, gloves]],
  ['DA_DragonsClaw', [cloak, cloak]],
  ['DA_Evenshroud', [cloak, belt]],
  ['DA_Quicksilver', [cloak, gloves]],
  ['DA_WarmogsArmor', [belt, belt]],
  ['DA_StrikersFlail', [belt, gloves]],
  ['DA_ThiefsGloves', [gloves, gloves]],
]);

type RecipeCatalog = Pick<Catalog, 'setNumber' | 'releaseId' | 'bundleVersion' | 'locale' | 'items'>;
function catalogRecipes(catalog: RecipeCatalog) {
  if (catalog.setNumber !== 19 || catalog.bundleVersion !== '16.24.1'
      || catalog.releaseId !== `tft-set-19-16.24.1-${catalog.locale}`) return [];
  const ids = new Set(catalog.items.map(item => item.id));
  return [...recipes].filter(([itemId, components]) => ids.has(itemId) && components.every(id => ids.has(id)));
}

export function practiceRecipes(catalog: RecipeCatalog, owned: readonly string[]): PracticeRecipe[] {
  const counts = new Map<string, number>();
  for (const id of owned) counts.set(id, (counts.get(id) ?? 0) + 1);
  return catalogRecipes(catalog).map(([itemId, components]) => {
    const [first, second] = components;
    const missing: string[] = [];
    if (!counts.has(first)) missing.push(first);
    if ((counts.get(second) ?? 0) < (first === second ? 2 : 1)) missing.push(second);
    return { itemId, components, missing };
  });
}

export function craftPracticeItem(catalog: RecipeCatalog, itemIds: readonly string[], resultId: string): string[] | null {
  const recipe = catalogRecipes(catalog).find(([itemId]) => itemId === resultId);
  if (!recipe) return null;
  const [first, second] = recipe[1];
  const firstIndex = itemIds.indexOf(first);
  const secondIndex = itemIds.indexOf(second, first === second ? firstIndex + 1 : 0);
  if (firstIndex < 0 || secondIndex < 0) return null;
  return [...itemIds.filter((_, index) => index !== firstIndex && index !== secondIndex), resultId];
}
