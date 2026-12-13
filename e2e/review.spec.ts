import {test, expect, _electron as electron} from '@playwright/test';
import path from 'node:path';

test('복기 화면에서 경기 단계와 후보 선택, 아이템 조합, 키보드와 화면 너비', async ({page}) => {
  const failures:string[] = [];
  page.on('pageerror',error=>failures.push(error.message));
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button',{name:'복기',exact:true}).click();
  await expect(page.locator('.rv-choice')).toHaveCount(3);
  await expect(page.locator('.rv-recipe')).toContainText('구인수의 격노검');
  for (const width of [360,390,768,821,900,1021,1440]) {
    await page.setViewportSize({width,height:844});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(await page.locator('.main-navigation').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  }
  const play = page.getByRole('button',{name:'예시 재생'});
  await play.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.rv-recipe')).toContainText('무한의 대검',{timeout:9000});
  const second = page.locator('.rv-choice').nth(1);
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'이어 재생'})).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.rv-choice').first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await page.getByRole('button',{name:'후반',exact:true}).click();
  await expect(page.locator('.rv-recipe')).toContainText('가고일 돌갑옷');
  await page.getByRole('button',{name:'종료',exact:true}).click();
  await expect(page.locator('.rv-recipe')).toHaveCount(0);
  await page.getByRole('button',{name:'다시 재생'}).click();
  await expect(page.locator('.rv-recipe')).toContainText('구인수의 격노검');
  expect(failures).toEqual([]);
});

test('Electron 복기 IPC는 기본 미연결이며 종료 기록만 표시하고 새 경기에는 지운다',async () => {
  const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
  const profile=path.resolve('.local/electron-test-profile-'+Date.now());
  const app=await electron.launch({args:[path.resolve('apps/desktop'),'--review','--test-user-data-dir='+profile],env});
  try {
    const page=await app.firstWindow();
    await expect(page.getByText('Overwolf 미연결')).toBeVisible();
    expect(await page.evaluate(()=>window.tftgg!.getReview!())).toEqual({status:'unavailable'});
    const reply = (data:object)=>app.evaluate(({ipcMain},payload)=>{
      ipcMain.removeHandler('tftgg:review');
      ipcMain.handle('tftgg:review',()=>payload);
    },data);
    const state = (id:string) => ({status:'ready',snapshot:{board:[{id,stars:2,items:[]}],bench:null,loose:null}});
    await reply(state('DA_Unknown'));
    await page.getByRole('button',{name:'지난 경기 보기'}).click();
    await expect(page.getByText('겹치는 기물이나 장비가 없어요.')).toBeVisible();
    await reply(state('DA_Vayne19'));
    await expect(page.locator('.rv-choice')).toHaveCount(3);
    await reply({status:'locked'});
    await expect(page.locator('.rv-choice')).toHaveCount(0);
    await reply({status:'error'});
    await expect(page.getByRole('status')).toContainText('수신 오류');
    await page.getByRole('button',{name:'모의 경기 보기'}).click();
    await expect(page.locator('.rv-choice')).toHaveCount(3);
  } finally {await app.close();}
});
