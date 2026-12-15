import {test,expect,_electron as electron} from '@playwright/test';
import path from 'node:path';

test('156개 목표 조합의 인원별 배치와 반전은 중복 기물과 고유 칸을 보존한다',async ({page})=>{
  await page.goto('/');
  const errors = await page.evaluate(async()=>{
    const {guideSteps,guideBoard}=await import('/src/example-placement.ts');
    const {default:library}=await import('/src/guide-library.json');
    const champions=new Map(library.catalog.champions.map((c:any)=>[c.id,c]));
    const errors:string[]=[];
    for(const deck of library.decks){
      const order=guideSteps(deck.unitIds,champions);
      const full=order.map((u:any)=>u.characterId).sort();
      if(JSON.stringify(full)!==JSON.stringify([...deck.unitIds].sort()))errors.push(deck.id);
      for(let count=Math.min(4,order.length);count<=order.length;count++){
        const normal=guideBoard(order,count,false);
        const flipped=guideBoard(order,count,true);
        if(normal.length!==count || new Set(normal.map((u:any)=>u.cell)).size!==count ||
          normal.some((u:any,i:number)=>u.cell<0 || u.cell>27 || u.cell%7+flipped[i].cell%7!==6 ||
            Math.floor(u.cell/7)!==Math.floor(flipped[i].cell/7)) ||
          JSON.stringify(normal)!==JSON.stringify(guideBoard(flipped,count,true)))errors.push(deck.id);
      }
    }
    return errors;
  });
  expect(errors).toEqual([]);
});

test('덱 공략 검색·단계·좌우 반전·보조 창과 자동 열기의 선택 보존',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'메타 덱',exact:true}).click();
  await page.getByRole('button',{name:'저비용 시작',exact:true}).click();
  const rows=page.locator('.guide-result');
  await expect(rows.first()).toBeVisible();
  await page.getByRole('button',{name:'전체',exact:true}).click();
  await rows.first().click();
  const title=await page.locator('.library-detail h1').innerText();
  await page.getByRole('button',{name:'4명',exact:true}).click();
  await expect(page.locator('.occupied')).toHaveCount(4);
  const flip=page.getByRole('button',{name:'좌우 반전'});
  await flip.press('Space');
  await expect(flip).toHaveAttribute('aria-pressed','true');
  const opened=page.waitForEvent('popup');
  await page.getByText('작은 창으로 보기').click();
  const guide=await opened;
  await expect(guide.locator('.occupied')).toHaveCount(4);
  await expect(guide.locator('.flip-field')).toHaveAttribute('aria-pressed','true');
  await guide.close();
  await page.getByText('전체 덱',{exact:true}).click();
  await rows.nth(1).click();
  const newTitle=await page.locator('.library-detail h1').innerText();
  expect(newTitle).not.toBe(title);
  const nextCount=await page.locator('.occupied').count();
  await page.goto('/?guide=1&starter=1&auto=1');
  await expect(page.locator('.library-detail h1')).toHaveText(newTitle);
  await page.getByRole('group',{name:'예시 인원'}).getByRole('button',{name:/완성 .*명/}).press('Enter');
  await expect(page.locator('.occupied')).toHaveCount(nextCount);
});

test('Electron 공략 창만 불투명도를 조절하고 창을 닫으면 전역 단축키를 반납한다',async()=>{
  test.setTimeout(85000);
  const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
  const profile=path.resolve('.local/electron-test-profile-'+Date.now());
  const app=await electron.launch({args:[path.resolve('apps/desktop'),'--test-user-data-dir='+profile],env,timeout:45000});
  try{
    const page=await app.firstWindow();
    await page.getByRole('button',{name:'메타 덱',exact:true}).click();
    expect(await page.evaluate(()=>window.tftgg!.guideDisplay!(80).then(()=>false,()=>true))).toBeTruthy();
    await page.locator('.guide-result').first().click();
    const opened=app.waitForEvent('window');
    await page.getByText('작은 창으로 보기').click();
    const guide=await opened;
    await expect(guide.locator('.field-tools')).toBeVisible();
    const win=await app.browserWindow(guide);
    expect(await win.evaluate(w=>w.isAlwaysOnTop())).toBe(true);
    const initial=await guide.evaluate(()=>window.tftgg!.guideDisplay!(null));
    await guide.getByRole('button',{name:/창 불투명도/}).click();
    await expect.poll(()=>win.evaluate(w=>w.getOpacity())).toBeCloseTo(.9,1);
    expect(await guide.evaluate(()=>window.tftgg!.guideDisplay!(5 as any).then(()=>false,()=>true))).toBe(true);
    if(initial.shortcutActive)expect(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Control+Shift+G'))).toBe(true);
    await guide.close();
    await expect.poll(()=>app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Control+Shift+G'))).toBe(false);
  }finally{await app.close();}
});
