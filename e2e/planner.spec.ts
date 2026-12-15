import {test,expect} from '@playwright/test';

test('세트 19 코드가 모든 목표 덱 기물을 담고 미확인 기물은 복사하지 않는다',async ({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {teamCode}=await import('/src/components/TeamCode.tsx');
    const {default:data}=await import('/src/guide-library.json');
    const ids:string[]=[...new Set<string>(data.decks.flatMap((d:any)=>d.unitIds))];
    const unique=new Set(ids.map(id=>teamCode([id])?.slice(2,5)));
    const invalid=data.decks.filter((deck:any)=>{
      const code=teamCode(deck.unitIds);
      if(!code || !/^02[0-9a-f]{30}TFTSet19$/.test(code)) return true;
      const slots=code.slice(2,32).match(/.../g).filter((id:string)=>id!=='000');
      const expected=new Set(deck.unitIds.map((id:string)=>teamCode([id])?.slice(2,5)));
      return expected.size!==slots.length || slots.some((id:string)=>!expected.has(id));
    });
    return {unique:unique.size,ids:ids.length,invalid:invalid.length,gnar:teamCode(['DA_Gnar19']),
      missing:teamCode(['DA_Unknown']),akali:teamCode(['DA_AkaliKDA19','DA_Akali_TrueDamage19'])};
  });
  expect(result.unique).toBe(result.ids);
  expect(result.invalid).toBe(0);
  expect(result.gnar).toBe('02402000000000000000000000000000TFTSet19');
  expect(result.missing).toBeNull();
  expect(result.akali).toMatch(/^023ec3ea/);
});

test('한 번 눌러 공략 열기와 복사, 권한 거절 후 직접 선택 복구',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async(value:string)=>{
      if(document.body.dataset.code) throw new Error('clipboard unavailable');
      document.body.dataset.code=value;
    }}});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.locator('.guide-result').first().click();
  await page.setViewportSize({width:360,height:800});
  for (const success of [true,false]){
    const popup=page.waitForEvent('popup');
    await page.getByRole('button',{name:'팀 코드 복사하고 시작'}).click();
    const guide=await popup;
    await expect(guide.locator('.occupied')).toHaveCount(9);
    await expect(page.locator('.team-code-feedback')).toContainText(success?'복사했어요':'복사하지 못했어요');
    const input=page.getByLabel('팀 구성 코드');
    const code=await input.inputValue();
    expect(code).toMatch(/^02[0-9a-f]{27}000TFTSet19$/);
    expect(await page.locator('body').getAttribute('data-code')).toBe(code);
    await input.focus();
    expect(await input.evaluate((e:HTMLInputElement)=>e.selectionEnd)).toBe(code.length);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
    await guide.close();
    await page.getByRole('button',{name:'코드 안내 닫기'}).click();
  }
});
