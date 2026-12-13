import { test, expect } from '@playwright/test';

test('수집된 모든 덱을 개별 입력해 빠짐없이 비교하고 아이템과 중복 수량을 반영한다',async ({page})=>{
  await page.goto('/?review=1');
  const coverage = await page.evaluate(async () => {
    const {compareInventory,deckCount,scenes} = await import('/src/review.ts');
    const {default:library} = await import('/src/guide-library.json');
    const piece = (id:string)=>({id,stars:1,items:[]});
    let matched=0,top=0;
    for (const deck of library.decks) {
      const result=compareInventory({board:deck.unitIds.map(piece),bench:[],loose:[]});
      const index=result.candidates.findIndex((m:any)=>m.composition.id===deck.id && !m.missingIds.length);
      if (index>=0) matched++;
      if (index===0) top++;
    }
    const board=[piece('DA_Galio19'),piece('DA_Galio19')];
    const rank=(loose:string[])=>compareInventory({board,bench:[],loose}).candidates;
    const first=rank([])[0].composition.id;
    const changed=library.catalog.items.some((item:any)=>!item.id.startsWith('DA_Component_')
      && rank([item.id])[0].composition.id!==first);
    return {count:deckCount,actual:library.decks.length,matched,top,changed,
      duplicates:rank([]).some((m:any)=>m.matchedIds.length>m.composition.unitIds.filter((id:string)=>id==='DA_Galio19').length),
      missing:scenes.map((scene:any)=>compareInventory(scene.data).unknown)};
  });
  expect(coverage.matched).toBe(coverage.actual);
  expect(coverage.top).toBe(coverage.actual);
  expect(coverage.count).toBe(coverage.actual);
  expect(coverage.changed).toBeTruthy();
  expect(coverage.duplicates).toBeFalsy();
  expect(coverage.missing).toEqual([0,0,0,0]);
});
