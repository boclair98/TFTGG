import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';

const library = JSON.parse(readFileSync('apps/desktop/src/guide-library.json','utf8')) as
  typeof import('../apps/desktop/src/guide-library.json');

test('모바일 덱 목록에서 덱을 확인하고 페이지 이동 후 조건을 바꾸거나 지운다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const first=page.locator('.guide-result').first();
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await expect(first).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  await expect(first).toBeInViewport({ratio:1});
  const condition=page.getByRole('combobox',{name:'덱 조건'});
  await condition.selectOption('repeated');
  await page.getByRole('button',{name:'2페이지',exact:true}).click();
  await expect(first).toBeFocused();
  await expect(page.locator('.shop-stats')).not.toContainText(['관측1회']);
  await condition.selectOption('unlocked');
  await expect(first).toBeVisible();
  for(const row of await page.locator('.shop-stats').all()) await expect(row).toContainText('해금 없음');
  await page.getByRole('button',{name:'조건 지우기'}).click();
  await expect(condition).toHaveValue('all');
  await expect(page.locator('.guide-page.current')).toHaveText('1');
});

test('세트 19 해금, 시간 제한, 앞뒤 역할과 저비용 시작 조건을 분리한다',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.waitForSelector('.guide-result');
  const check=await page.evaluate(async()=>{
    const {guides,starts}=await import('/src/guide-index.ts');
    const {rosterGates}=await import('/src/set19-guide.ts');
    const {default:starter}=await import('/electron/starter-guide.json');
    const gates=rosterGates(guides.flatMap((g:any)=>g.deck.unitIds));
    const invalid=guides.filter((g:any)=>g.easyStart && g.steps.slice(0,4).some((s:any)=>
      g.gates.some((x:any)=>x.id===s.characterId)));
    return {count:guides.length,bad:invalid.length,starter:rosterGates(starter.deck.units.map((u:any)=>u.characterId)).length,
      labels:gates.filter((g:any)=>g.disputed).map((g:any)=>g.id).sort(),
      opening:starts[0].guide.steps.slice(0,4).map((u:any)=>[u.characterId,u.cell<14]),
      akali:gates.filter((g:any)=>g.id.includes('Akali')).length};
  });
  expect(check).toMatchObject({count:library.decks.length,bad:0,starter:0,akali:2,
    labels:['DA_Galio19','DA_Nasus19','DA_RenataGlasc19','DA_Syndra19']});
  expect(check.opening).toContainEqual(['DA_Lillia19',true]);
  expect(check.opening).toContainEqual(['DA_Neeko19',false]);
  const search=page.getByRole('searchbox',{name:'공략 검색'});
  await search.fill('하이퍼팝 세라핀');
  await page.locator('.guide-result').first().press('Enter');
  await expect(page.locator('.shop-plan')).toContainText('공동 선택');
  await expect(page.locator('.shop-plan')).toContainText('4번');
  await page.locator('.shop-plan summary').press('Enter');
  await expect(page.locator('[data-gate=DA_Kobuko19]')).toContainText('직스');
  await page.getByText('전체 덱',{exact:true}).click();
  await search.fill('베인 자크');
  await page.locator('.guide-result').first().press('Enter');
  await expect(page.locator('[data-gate=DA_Vayne19]')).toContainText('7레벨 이상');
  await page.locator('.slot-equipment button[title="자크 · 가고일 돌갑옷"]').press('Enter');
  await expect(page.locator('[data-gate=DA_Zac19]')).toBeVisible();
  await expect(page.locator('.unit-stars')).toContainText('2성 기록');
});

test('시작할 덱을 고르면 첫 네 명과 장비가 열리고 다음 판에 이어 볼 수 있다', async({page})=>{
  await page.setViewportSize({width:460,height:780});
  const auto='/?guide=1&starter=1&auto=1';
  await page.goto(auto);
  await page.getByRole('button',{name:'다른 덱',exact:true}).click();
  const choices=page.locator('.opening-picks button');
  await expect(choices).toHaveCount(3);
  await expect(page.locator('.resume-choice')).toHaveCount(0);
  for (const [i, wearer, item] of [[1,'그라가스','가고일 돌갑옷'],[2,'이즈리얼','죽음의 검']] as const) {
    await choices.nth(i).press('Enter');
    await expect(page.locator('.occupied')).toHaveCount(4);
    await expect(page.locator('.first-purchases span')).toHaveCount(4);
    for(const slot of await page.locator('.first-purchases span').all()) await expect(slot).toHaveText(/[12]골드/);
    await expect(page.locator('.first-purchases')).toContainText(wearer);
    await expect(page.locator('.quick-item')).toContainText(item);
    await expect(page.locator('.quick-item')).toBeInViewport({ratio:1});
    await expect(page.locator('.guide-gear').first()).toContainText(item);
    await page.locator('.field-next').click();
    await expect(page.locator('.occupied')).toHaveCount(5);
    await page.getByRole('button',{name:'전체 덱',exact:true}).press('Enter');
    await expect(choices.nth(i)).toBeFocused();
  }
  await page.goto(auto+'&again=1');
  await page.locator('.resume-choice').click();
  await expect(page.locator('.occupied')).toHaveCount(5);
  await page.getByRole('button',{name:'전체 덱',exact:true}).click();
  await page.getByRole('button',{name:'저비용 시작',exact:true}).click();
  await expect(page.locator('.search-input [role=status]')).toHaveText('9개');
  await page.locator('.guide-result').first().press('Enter');
  await expect(page.locator('.first-purchases span')).toHaveCount(4);
});

test('챔피언 위의 장비를 목록과 보드에서 골라 재료를 확인한다', async ({page})=>{
  await page.goto('/');
  const row = page.locator('.guide-result').first();
  const vayne = row.locator('[data-champion=DA_Vayne19]');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  const item = vayne.locator('[data-gear=DA_Deathblade]');
  const box=await item.boundingBox();
  expect(box!.y+box!.height).toBeLessThanOrEqual((await vayne.locator('.lineup-face').boundingBox())!.y + 1);
  await item.click();
  await expect(page.locator('.first-unit h3')).toContainText('베인');
  await expect(page.locator('.guide-gear').first()).toContainText('죽음의 검');
  const zac = page.locator('.slot-equipment button[title="자크 · 가고일 돌갑옷"]');
  for (const width of [1440,768,460,390,360]) {
    await page.setViewportSize({width,height:900});
    const errors=await page.locator('.equipped-slot').evaluateAll(slots=>slots.filter(slot=>{
      const strip=slot.querySelector('.slot-equipment')!.getBoundingClientRect();
      const hero=slot.querySelector('.hex-cell')!.getBoundingClientRect();
      return strip.bottom>hero.top+3 || Math.abs(strip.left+strip.width/2-hero.left-hero.width/2)>1 ||
        strip.left<0 || strip.right>innerWidth || slot.querySelectorAll('.slot-equipment button').length>3;
    }).length);
    expect(errors).toBe(0);
  }
  await zac.press('Enter');
  await expect(page.locator('.first-unit h3')).toContainText('자크');
  await expect(page.locator('.guide-gear').first()).toContainText('가고일 돌갑옷');
  await expect(page.locator('.guide-gear').first()).toContainText('쇠사슬 조끼');
  await expect(page.locator('.guide-roster')).toHaveCount(0);
});

test('재료 2개로 찾은 완성품과 착용자가 상세와 작은 창에 이어진다', async ({page})=>{
  await page.goto('/');
  const parts = page.getByRole('group',{name:'장비 재료'});
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await parts.getByRole('button',{name:'곡궁'}).press('Enter');
  const recipe = page.locator('.recipe-options button');
  await expect(recipe).toHaveCount(8);
  await recipe.filter({hasText:'구인수의 격노검'}).press('Space');
  const expected = library.decks.filter(d=>d.equipment.some(e=>e.item==='DA_GuinsoosRageblade'));
  await expect(page.locator('.search-input [role=status]')).toHaveText(expected.length+'개');
  const row = page.locator('.guide-result').first();
  await expect(row).toHaveAttribute('data-guide',expected[0].id);
  await expect(row.locator('[data-match=true] .lineup-name')).toHaveText('베인');
  await row.press('Enter');
  await expect(page.locator('.first-unit h3')).toContainText('베인');
  await expect(page.locator('.guide-gear').first()).toContainText('구인수의 격노검');
  await page.getByText('전체 덱',{exact:true}).press('Enter');
  await expect(row).toBeFocused();
  await parts.getByRole('button',{name:'B.F. 대검'}).click();
  await recipe.filter({hasText:'죽음의 검'}).click();
  await row.click();
  await expect(page.locator('.guide-gear').first()).toContainText('죽음의 검');
  const opening=page.waitForEvent('popup');
  await page.getByText('작은 창으로 보기').click();
  const guide=await opening;
  await expect(guide.locator('.guide-gear').first()).toContainText('죽음의 검');
  await guide.close();
  await page.getByText('전체 덱',{exact:true}).click();
  await page.getByRole('searchbox',{name:'공략 검색'}).fill('없는기물xxx');
  await page.getByText('검색 초기화').click();
  await expect(recipe).toHaveCount(0);
  await expect(page.locator('.search-input [role=status]')).toHaveText(library.decks.length+'개');
});

test('기기별 즐겨찾기, 요약, 다른 조합으로 전환한 뒤 돌아오기',async({page})=>{
  await page.goto('/');
  const first = page.locator('.guide-record').first();
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  const save = first.locator('button[aria-pressed]');
  const expand = first.locator('button[aria-expanded]');
  await save.press('Space');
  await expect(save).toHaveAttribute('aria-pressed','true');
  await page.reload();
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.library-tabs button').last().click();
  await expect(page.locator('.guide-record')).toHaveCount(1);
  await expand.press('Enter');
  await expect(first.locator('.row-notes')).toContainText('베인 장비 예시');
  await first.getByText('전체 공략 보기').press('Enter');
  const title = await page.locator('.library-detail h1').innerText();
  const from = await page.locator('.occupied').count();
  await page.getByRole('button',{name:'4명',exact:true}).click();
  await expect(page.locator('.occupied')).toHaveCount(4);
  await expect(page.locator('.guide-variants summary')).toContainText('완성 9명 기준');
  await page.locator('.guide-variants summary').click();
  await page.locator('.field-next').press('Enter');
  await expect(page.locator('.occupied')).toHaveCount(5);
  const alt = page.locator('[data-alternative]').first();
  const id = await alt.getAttribute('data-alternative');
  const to = library.decks.find(d=>d.id===id)!;
  await alt.click();
  await expect(page.locator('.occupied')).toHaveCount(to.unitIds.length);
  await page.getByRole('button',{name:'이전 덱'}).click();
  await expect(page.locator('.library-detail h1')).toHaveText(title);
  await expect(page.locator('.occupied')).toHaveCount(5);
  expect(from).toBeGreaterThan(5);
  await page.getByText('전체 덱',{exact:true}).click();
  await save.click();
  await expect(page.locator('.guide-no-result')).toContainText('북마크');
});

test('360px 장비명 검색은 착용자를 선택하고 상세에 올바른 재료를 표시한다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  const input = page.getByRole('searchbox',{name:'공략 검색'});
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await input.fill('가고일 돌갑옷');
  const first = page.locator('.guide-result').first();
  await expect(first.locator('.composition-item')).toContainText('가고일 돌갑옷');
  await expect(first.locator('[data-match=true] .lineup-name')).toHaveText('자크');
  await first.press('Enter');
  await expect(page.locator('.first-unit h3')).toContainText('자크');
  const example = page.locator('.guide-gear').first();
  await expect(example).toContainText('가고일 돌갑옷');
  await expect(example).toContainText('음전자 망토');
  await page.getByText('전체 덱',{exact:true}).click();
  await input.fill('올라프');
  await first.press('Enter');
  await expect(page.locator('.first-unit h3')).toContainText('올라프');
});

test('저장 실패 안내 후에도 검색과 장비가 없는 조합을 열 수 있다',async({page})=>{
  await page.addInitScript(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if (key.startsWith('tftgg.favorites.')) throw new DOMException('no space','QuotaExceededError');
      original.call(this,key,value);
    };
  });
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.row-actions button').first().press('Enter');
  await expect(page.getByRole('alert')).toContainText('저장하지 못했어요');
  const missing=library.decks.find(d=>d.equipment.length===0)!;
  await page.evaluate(({id,release})=>{
    localStorage.setItem('tftgg.guide.'+release,id);
    localStorage.setItem('tftgg.play.'+release+'.'+id,'{corrupt');
  },{id:missing.id,release:library.catalog.releaseId});
  await page.reload();
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.getByRole('button',{name:/지난 덱 이어 보기/}).click();
  await expect(page.locator('.no-gear')).toContainText('확인한 장비가 없어요');
  await expect(page.locator('.occupied')).toHaveCount(missing.unitIds.length);
});
