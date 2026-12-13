import { observedItems, type createPracticePlan, type PracticeCandidate } from '../practice';
import type { practiceRecipes } from '../practice-recipes';
import type { CatalogEntry, Champion } from '../types';
import { Portrait } from './Portrait';

type Recipe = ReturnType<typeof practiceRecipes>[number];

function recipeMatches(candidate: PracticeCandidate | undefined, items: ReadonlyMap<string, CatalogEntry>) {
  const holders = new Map<string, { characterId: string; count: number }>();
  if (candidate) {
    for (const [characterId, equipment] of observedItems(candidate.insights, candidate.composition, new Set(items.keys()))) {
      for (const [itemId, count] of equipment) {
        if (count > (holders.get(itemId)?.count ?? 0)) holders.set(itemId, { characterId, count });
      }
    }
  }
  return holders;
}

export function PracticeItems({ recipes, candidate, plan, champions, items, craftedName, onCraft, onUndo }: {
  recipes: Recipe[];
  candidate?: PracticeCandidate;
  plan: ReturnType<typeof createPracticePlan> | null;
  champions: ReadonlyMap<string, Champion>;
  items: ReadonlyMap<string, CatalogEntry>;
  craftedName?: string;
  onCraft: (itemId: string) => void;
  onUndo: () => void;
}) {
  const holders = recipeMatches(candidate, items);
  const assigned = new Set(plan?.deck.units.flatMap(unit => unit.itemIds));
  const ranked = [...recipes].sort((a, b) => (holders.get(b.itemId)?.count ?? 0) - (holders.get(a.itemId)?.count ?? 0)
    || (items.get(a.itemId)?.name ?? a.itemId).localeCompare(items.get(b.itemId)?.name ?? b.itemId, 'ko'));
  const ready = ranked.filter(recipe => recipe.missing.length === 0);
  const nearly = ranked.filter(recipe => recipe.missing.length === 1 && !assigned.has(recipe.itemId));
  const recorded = ranked.filter(recipe => holders.has(recipe.itemId) && !assigned.has(recipe.itemId));
  const suggestions = ready.length ? ready : nearly.length ? nearly : recorded;
  const applied = plan?.equipment ?? [];

  function row(recipe: Recipe) {
    const item = items.get(recipe.itemId);
    const holder = holders.get(recipe.itemId);
    const unit = holder && champions.get(holder.characterId);
    return <li key={recipe.itemId} className="practice-recipe">
      <div className="practice-recipe-head">
        <Portrait entry={item} />
        <span><b>{item?.name ?? recipe.itemId}</b>{unit && <small>{unit.name} 장착 기록</small>}</span>
        {recipe.missing.length === 0 && <button className="button" onClick={() => onCraft(recipe.itemId)} aria-label={`${item?.name ?? recipe.itemId} 연습에서 조합`}>조합</button>}
      </div>
      <div className="practice-recipe-parts">
        <span><Portrait entry={items.get(recipe.components[0])} />{items.get(recipe.components[0])?.name}</span>
        <span aria-hidden="true">+</span>
        <span><Portrait entry={items.get(recipe.components[1])} />{items.get(recipe.components[1])?.name}</span>
      </div>
      {recipe.missing.length === 1 && <p className="practice-recipe-missing">{items.get(recipe.missing[0])?.name} 1개 필요</p>}
    </li>;
  }

  return <section className="practice-items-pane" aria-label="아이템 조합">
    <h3>아이템 조합</h3>
    {craftedName && <div className="practice-craft-result" role="status"><span>{craftedName} 조합 완료</span><button className="button ghost" onClick={onUndo}>되돌리기</button></div>}
    {applied.length > 0 && <div className="practice-equipped-preview">
      <h4>배치에 넣은 아이템</h4>
      <ul>{applied.map(gear => {
        const unit = plan?.deck.units.find(value => value.instanceId === gear.instanceId);
        return <li key={`${gear.instanceId}-${gear.itemId}`}><Portrait entry={items.get(gear.itemId)} /><span>{unit && champions.get(unit.characterId)?.name} · {items.get(gear.itemId)?.name}</span></li>;
      })}</ul>
    </div>}
    {suggestions.length > 0 ? <>
      <h4>{ready.length > 0 ? '만들 수 있는 아이템' : nearly.length > 0 ? '재료 하나가 더 필요한 아이템' : '이 덱에서 쓴 아이템'}</h4>
      <ul className="practice-recipe-list">{suggestions.slice(0, 2).map(row)}</ul>
      {suggestions.length > 2 && <details className="practice-recipe-more"><summary>다른 조합 {suggestions.length - 2}개 보기</summary>
        <ul className="practice-recipe-list">{suggestions.slice(2).map(row)}</ul>
      </details>}
    </> : !applied.length && <p className="muted small">{recipes.length > 0 ? '가지고 있는 재료를 추가하면 만들 수 있는 아이템이 나와요.' : '이 버전의 기본 아이템 조합을 확인하지 못했어요.'}</p>}
  </section>;
}
