import { expect, test, type Locator, type Page } from '@playwright/test';

const studio = (page: Page) => page.locator('.replay-studio');
const button = (area: Locator, name: string) => area.getByRole('button', { name, exact: true });
const field = (area: Locator, label: string) => area.getByLabel(label, { exact: true });
const round = (editor: Locator, index: number) => editor.getByRole('group', { name: `${index}번째 기록` });

async function openJournal(page: Page) {
  await page.goto('/');
  await page.locator('.extra-navigation summary').click();
  await page.getByRole('button', { name: '전적과 복기', exact: true }).click();
  await expect(studio(page)).toBeVisible();
  return studio(page);
}

async function fillRound(area: Locator, name: string, action: string, hp = 80, gold = 30) {
  await field(area, '라운드').fill(name);
  await field(area, '체력').fill(String(hp));
  await field(area, '골드').fill(String(gold));
  await field(area, '레벨').fill('5');
  await field(area, '관측한 행동').fill(action);
}

async function newGame(view: Locator, deck: string, rank: number, patch = '19.1') {
  await button(view, '경기 기록').click();
  const form = view.getByRole('dialog');
  await field(form, '경기 날짜').fill('2025-04-04');
  await field(form, '패치').fill(patch);
  await field(form, '최종 덱').fill(deck);
  await field(form, '최종 순위').fill(String(rank));
  await form.getByText('라운드별 관측 (선택)',{exact:true}).click();
  return form;
}

async function save(form: Locator) {
  await button(form, '기록 저장').click();
  await expect(form).toHaveCount(0);
}

test('360px에서 라운드 순서·미래 정보 분리와 저장 후 검색, 수정, 삭제', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const view = await openJournal(page);
  await expect(view).toContainText('아직 기록한 경기가 없어요');
  const form = await newGame(view, '최종 전환 조합', 9);
  await fillRound(round(form, 1), '3-2', '후반 행동', 65, 48);
  await field(round(form, 1), '리롤 횟수').fill('4');
  await field(form, '경기 메모').fill('종료 후 반성');
  await button(form, '라운드 추가').click();
  await fillRound(round(form, 2), '3-2', '전열 보강');
  await field(round(form, 2), '리롤 횟수').fill('0');
  await field(round(form, 2), '장비').fill('방어 장비');
  await field(round(form, 2), '배치').fill('오른쪽 전열');
  await field(round(form, 2), '사후 해석').fill('나중에 든 생각');
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  await button(form, '기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('최종 순위');
  await field(form, '최종 순위').fill('3');
  await button(form, '기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('중복');
  await field(round(form, 2), '라운드').fill('2-1');
  await save(form);

  const analysis = view.getByRole('region', { name: '시점별 분석' });
  await expect(analysis).toContainText('2-1 시점 분석');
  await expect(analysis).toContainText('전열 보강');
  await expect(analysis).toContainText('방어 장비');
  await expect(analysis).toContainText('오른쪽 전열');
  await expect(analysis).toContainText('총 0회');
  await expect(view).not.toContainText(/후반 행동|나중에 든 생각|종료 후 반성|최종 전환 조합|3위|3-2/);
  await button(view, '이후 결과 보기').press('Enter');
  await expect(view).toContainText('최종 순위 3위');
  await expect(view).toContainText('후반 행동');
  await expect(view).toContainText('나중에 든 생각');
  await expect(view).toContainText('종료 후 반성');
  await button(view, '다음 라운드').click();
  await expect(analysis).toContainText('체력이 15 줄고 골드가 18 늘었어요');
  await expect(analysis).toContainText('총 4회');
  await expect(view).not.toContainText('최종 전환 조합');
  await button(view, '2-1').click();
  await expect(view).not.toContainText('후반 행동');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  await openJournal(page);
  const search = field(view, '기록 검색');
  await search.fill('다른 덱');
  await expect(view).toContainText('검색 결과가 없어요');
  await search.fill('방어 장비');
  await view.getByRole('button', { name: /최종 전환 조합/ }).click();
  await button(view, '다음 라운드').click();
  await button(view, '이후 결과 보기').click();
  await button(view, '수정').click();
  await field(form, '최종 덱').fill('수정한 조합');
  await button(form, '2번째 라운드 삭제').click();
  await save(form);
  await expect(analysis).toContainText('2-1 시점 분석');
  await expect(button(view, '다음 라운드')).toBeDisabled();
  await expect(view).not.toContainText('수정한 조합');
  await openJournal(page);
  await view.getByRole('button', { name: /수정한 조합/ }).click();
  await button(view, '삭제').click();
  await button(view.getByRole('dialog'), '기록 삭제').click();
  await expect(view.getByRole('status')).toContainText('기록을 삭제했어요.');
  await expect(view.getByRole('dialog')).toHaveCount(0);
  await expect(view).toContainText('아직 기록한 경기가 없어요');
  await openJournal(page);
  await expect(view).toContainText('아직 기록한 경기가 없어요');
});

test('두 창의 동시 기록은 모두 보존하고 같은 기록의 수정·삭제 충돌은 덮어쓰지 않는다', async ({ page, context }) => {
  const other = await context.newPage();
  const [left, right] = await Promise.all([openJournal(page), openJournal(other)]);
  const forms = await Promise.all([newGame(left, '첫 창', 1), newGame(right, '둘째 창', 3)]);
  // Hold the writer lock until both forms have submitted from the same empty snapshot.
  await page.evaluate(() => new Promise<void>(resolve => {
    void navigator.locks.request('tftgg.round-journal.v1', () => new Promise<void>(release => {
      window.addEventListener('release-journal', () => release(), { once:true });
      resolve();
    }));
  }));
  try {
    await Promise.all(forms.map(form => button(form, '기록 저장').click()));
    await expect.poll(()=>page.evaluate(async()=>(await navigator.locks.query()).pending
      ?.filter(lock=>lock.name==='tftgg.round-journal.v1').length)).toBe(2);
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('release-journal')));
  }
  for (const form of forms) await expect(form).toHaveCount(0);
  await Promise.all([openJournal(page), openJournal(other)]);
  for (const view of [left,right]) {
    await expect(view).toContainText('둘째 창');
    await view.getByRole('button',{name:/첫 창/}).click();
  }
  await button(left,'수정').click();
  await field(forms[0],'최종 덱').fill('새 이름');
  await button(right,'삭제').click();
  await save(forms[0]);
  await button(forms[1],'기록 삭제').click();
  await expect(forms[1].getByRole('alert')).toContainText('다른 창');
  await button(forms[1],'취소').click();
  await button(right,'수정').click();
  await expect(field(forms[1],'최종 덱')).toHaveValue('새 이름');
  await field(forms[1],'최종 덱').fill('옛 원본 수정');
  await button(left,'수정').click();
  await field(forms[0],'경기 메모').fill('다른 창에서 추가한 메모');
  await save(forms[0]);
  await button(forms[1],'기록 저장').click();
  await expect(forms[1].getByRole('alert')).toContainText('다른 창');
  await expect(field(forms[1],'최종 덱')).toHaveValue('옛 원본 수정');
  await openJournal(page);
  await expect(left).toContainText('새 이름');
  await expect(left).toContainText('둘째 창');
});

test('기기 날짜가 하루 전으로 바뀌어도 이전 기록을 읽고 새 미래 날짜 입력만 막는다',async({page})=>{
  const view = await openJournal(page);
  await page.clock.setFixedTime(new Date(2026,0,12,12,0));
  const form = await newGame(view,'날짜 변경 전',3);
  await field(form,'경기 날짜').fill('2026-01-12');
  await save(form);
  await page.clock.setFixedTime(new Date(2026,0,11,12,0));
  await openJournal(page);
  await expect(view).toContainText('날짜 변경 전');
  await newGame(view,'날짜 변경 후',2);
  await field(form,'경기 날짜').fill('2026-01-12');
  await button(form,'기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('오늘까지');
  await field(form,'경기 날짜').fill('2026-01-11');
  await save(form);
  await openJournal(page);
  for (const text of ['날짜 변경 전','날짜 변경 후']) await expect(view).toContainText(text);
});

test('패치와 시점이 맞는 유사 사례만 비교하고 개인 성장 통계는 패치별로 집계한다', async ({ page,context }) => {
  const view = await openJournal(page);
  for (const [deck, patch, rank, action, hp] of [
    ['선행 경기', '19.1', 2, '관측한 선행 선택', 82],
    ['다른 패치', '19.2', 1, '패치가 다른 선택', 80],
    ['체력 차이', '19.1', 8, '체력이 먼 선택', 40],
    ['복기 대상', '19.1', 4, '현재 선택', 80],
  ] as const) {
    const form = await newGame(view, deck, rank, patch);
    await field(form,'경기 시각 (선택)').fill({'선행 경기':'09:00','다른 패치':'10:00','체력 차이':'11:00','복기 대상':'15:00'}[deck]);
    await fillRound(round(form, 1), '2-5', action, hp);
    if (deck === '선행 경기') {
      await button(form, '라운드 추가').click();
      await fillRound(round(form, 2), '3-1', '선행 경기의 이후 행동');
    }
    await save(form);
    if (deck !== '복기 대상') await button(view, '목록으로').click();
  }
  const cases = view.getByRole('region', { name: '같은 패치 유사 사례' });
  await expect(cases).toContainText('관측한 선행 선택');
  await expect(cases).toContainText('현재 기록 대비 체력 +2 · 골드 0 · 레벨 0');
  await expect(cases).not.toContainText(/현재 선택|패치가 다른 선택|체력이 먼 선택|선행 경기|이후 행동/);
  await button(view, '목록으로').click();
  await button(view, '성장 통계').click();
  const growth = view.getByRole('region', { name: '개인 성장 통계' });
  await expect(growth).toContainText('3.75위');
  await expect(growth).toContainText('75%');
  await expect(growth).toContainText('최근 2판 평균 6.00위 · 이전 2판 평균 1.50위');
  await field(growth, '통계 패치').selectOption('19.1');
  await expect(growth).toContainText('4.67위');
  await expect(growth).toContainText('67%');
  await expect(growth).not.toContainText('다른 패치');
  await field(growth, '통계 라운드').selectOption('3-1');
  await expect(growth).toContainText('80.0 · 1판');
  await field(growth,'통계 패치').selectOption('19.2');
  const other=await openJournal(await context.newPage());
  await other.getByRole('button',{name:/다른 패치/}).click();
  await button(other,'삭제').click();
  await button(other.getByRole('dialog'),'기록 삭제').click();
  await expect(field(growth,'통계 패치')).toHaveValue('');
  await expect(growth).toContainText('4.67위');
});

test('영상 주소와 타임스탬프를 검증하고 권한·검수 전과 수정 후의 영상은 사례에서 제외한다', async ({ page,context }) => {
  const view = await openJournal(page);
  await button(view, '운영자 영상').click();
  await button(view, '영상 기록').click();
  const form = view.getByRole('dialog');
  const rights = field(form, '영상 사용 권한 확인');
  const reviewed = field(form, '출처와 관측 내용 검수 완료');
  await expect(reviewed).toBeDisabled();
  await field(form, '유튜브 URL').fill('https://www.youtube.com.invalid/watch?v=AbcdEfGhI_2');
  await field(form, '채널').fill('검수용 채널');
  await field(form, '플레이어').fill('테스트 플레이어');
  await field(form, '영상 날짜').fill('2025-04-01');
  await field(form, '패치').fill('19.1');
  await field(form, '최종 순위').fill('1');
  await fillRound(round(form, 1), '2-1', '영상에서 관측한 행동');
  await field(form, '사후 해석').fill('운영자의 사후 추론');
  await field(form, '타임스탬프').fill('02:62');
  await button(form, '기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('유튜브');
  await field(form, '유튜브 URL').fill('https://youtu.be/AbcdEfGhI_2?feature=shared');
  await button(form, '기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('타임스탬프');
  await field(form, '타임스탬프').fill('02:32');
  await field(form,'발언·해설 (선택)').fill('해설자 의견은 행동과 분리');
  await field(form,'화면에서 직접 확인한 행동').selectOption('리롤');
  await field(form,'리롤 횟수').fill('2');
  await field(form,'경기 구분').fill('검증 대회 결승 2경기');
  await form.getByText('선수 비교 근거 (선택)').click();
  await field(form,'근거 유형').selectOption('대회 출전');
  await field(form,'출전·순위 근거 주소').fill('https://example.org/test-finals/2?private=1');
  await button(form,'기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('쿼리와 인증 정보');
  await field(form,'출전·순위 근거 주소').fill('https://example.org/test-finals/2');
  await form.locator('.rj-board summary').click();
  await button(form,'대기석 추가').click();
  await form.locator('[data-cell="26"]').click();
  await save(form);
  await expect(view).toContainText('미검수 · 비공개');
  await expect(view.locator('.rj-position .occupied')).toHaveCount(1);
  await expect(button(view,'이 시점으로 상황 연습')).toHaveCount(0);
  await expect(view).not.toContainText('운영자의 사후 추론');
  await expect(view).not.toContainText('해설자 의견');
  await button(view,'이후 결과 보기').click();
  await expect(view).toContainText('발언·해설 · 해설자 의견');
  await button(view, '목록으로').click();
  await button(view, '내 경기').click();
  await expect(view).not.toContainText('검수용 채널');
  const game = await newGame(view, '내 조합', 7);
  await fillRound(round(game, 1), '2-1', '내 선택');
  await field(game,'리롤 횟수').fill('5');
  await save(game);
  const cases = view.getByRole('region', { name: '같은 패치 유사 사례' });
  await expect(cases).not.toContainText('검수용 채널');
  const other = await openJournal(await context.newPage());
  await other.getByRole('button',{name:/내 조합/}).click();
  const otherCases = other.getByRole('region',{name:'같은 패치 유사 사례'});
  const watch = await openJournal(await context.newPage());
  await button(watch,'운영자 영상').click();
  await watch.getByRole('button',{name:/검수용 채널/}).click();
  for (const approved of [true, false]) {
    await button(view, '목록으로').click();
    await button(view, '운영자 영상').click();
    await view.getByRole('button', { name: /검수용 채널/ }).click();
    await button(view, '수정').click();
    if (approved) {
      await rights.check();
      await reviewed.check();
    } else {
      await expect(reviewed).toBeChecked();
      await field(form, '관측한 행동').fill('수정한 행동');
      await expect(reviewed).not.toBeChecked();
    }
    await save(form);
    await expect(button(view,'이 시점으로 상황 연습')).toHaveCount(approved ? 1 : 0);
    if (approved) {
      await expect(otherCases).toContainText('검수용 채널');
      await button(watch,'이 시점으로 상황 연습').click();
      await expect(watch.getByRole('region',{name:'연습 전장'})).toBeVisible();
    } else {
      await expect(otherCases).not.toContainText('검수용 채널');
      await expect(watch.getByRole('region',{name:'연습 전장'})).toHaveCount(0);
      await expect(watch.locator('.rj-position')).toBeVisible();
      await expect(watch).toContainText('수정한 행동');
      await expect(button(watch,'이 시점으로 상황 연습')).toHaveCount(0);
    }
    await openJournal(page);
    await view.getByRole('button', { name: /내 조합/ }).click();
    if (approved) {
      await expect(cases).toContainText('영상에서 관측한 행동');
      await expect(cases).toContainText('https://www.youtube.com/watch?v=AbcdEfGhI_2 · 02:32');
      await expect(cases).not.toContainText('운영자의 사후 추론');
      await expect(cases).not.toContainText('해설자 의견');
      await expect(cases).toContainText('판단 비교 · 대회 출전 근거 수동 검수');
      await expect(cases).toContainText('나 · 내 선택');
      await expect(cases).toContainText('선수 대비 +3회');
      await expect(cases).toContainText('검증 대회 결승 2경기 · https://example.org/test-finals/2');
    } else {
      await expect(cases).not.toContainText('검수용 채널');
    }
  }
  await button(view, '목록으로').click();
  await button(view, '성장 통계').click();
  await expect(view).toContainText('7.00위');
  await expect(view).not.toContainText('검수용 채널');
  await button(view,'운영자 영상').click();
  await view.getByRole('button',{name:/검수용 채널/}).click();
  await button(view,'삭제').click();
  await button(form,'기록 삭제').click();
  await expect(watch).toContainText('저장한 영상이 없어요');
});

test('저장 실패 시 입력을 유지하며 손상된 저장소는 덮어쓰지 않는다', async ({ page }) => {
  const view = await openJournal(page);
  const form = await newGame(view, '보존할 입력', 5);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'tftgg.round-journal.v1') write.call(this, key, value);
    };
  });
  await button(form, '기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('저장하지 못했어요');
  await expect(field(form, '최종 덱')).toHaveValue('보존할 입력');
  await page.reload();
  await page.evaluate(() => localStorage.setItem('tftgg.round-journal.v1', '{"version":1,"entries":[{}]}'));
  await openJournal(page);
  await expect(view.getByRole('alert')).toContainText('덮어쓰기를 막았어요');
  await expect(button(view, '경기 기록')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('tftgg.round-journal.v1'))).toBe('{"version":1,"entries":[{}]}');
});

test('동일 날짜 순서가 불명확하거나 이후 시각인 경기는 관측 당시 사례로 쓰지 않는다',async({page})=>{
  await page.goto('/');
  const cases=await page.evaluate(async()=>{
    const {similarCases,blankEntry,blankRound}=await import('/src/round-journal.ts');
    const at={...blankRound(),round:'3-2',hp:45,gold:40,level:6};
    const source={...blankEntry(false),patch:'19.1',rounds:[at],time:'10:00'};
    const peers=['','10:00','11:30','09:40'].map(time=>({...source,time,id:'peer-'+time}));
    return similarCases(peers,source,at).map(c=>c.id);
  });
  expect(cases).toEqual(['peer-09:40']);
});

test('대기석과 증강은 당시 관측에, 전투 결과는 사후에만 표시하며 공동 선택은 계산하지 않는다',async({page})=>{
  const view=await openJournal(page);
  const form=await newGame(view,'결과 구분 연습',5);
  const first=round(form,1);
  await fillRound(first,'2-3','상점 확인');
  await first.locator('.rj-past summary').click();
  await field(first,'대기석').fill('올라프 두 장');
  await field(first,'증강').fill('직접 적은 증강');
  await field(first,'전투 결과').fill('패배, 체력 7 감소');
  await button(form,'라운드 추가').click();
  await fillRound(round(form,2),'2-4','공동 선택 확인');
  await save(form);
  const analysis=view.getByRole('region',{name:'시점별 분석'});
  await expect(analysis).toContainText('올라프 두 장');
  await expect(analysis).toContainText('직접 적은 증강');
  await expect(view).not.toContainText('체력 7 감소');
  await analysis.getByText('이때의 30골드로 선택 비교').click();
  await expect(analysis).toContainText('잔액 30 · 이자 3');
  await expect(analysis).toContainText('잔액 28 · 이자 2');
  await expect(analysis).toContainText('잔액 26 · 이자 2');
  await button(view,'이후 결과 보기').click();
  await expect(view).toContainText('패배, 체력 7 감소');
  await button(view,'다음 라운드').click();
  await expect(analysis).not.toContainText('골드로 선택 비교');
});

test('게임 감지 후 다른 화면을 보더라도 진행 중인 경기와 영상의 미저장 라운드를 복원한다',async({page})=>{
  await page.addInitScript(()=>{
    window.tftgg={getPracticeStatus:async()=>({state:sessionStorage.getItem('test-access')||'not_detected'})} as any;
  });
  const status=(value:string)=>page.evaluate(state=>{
    sessionStorage.setItem('test-access',state);
    window.dispatchEvent(new Event('focus'));
  },value);
  const view=await openJournal(page);
  for(const type of ['경기','영상']){
    if(type==='영상') await button(view,'운영자 영상').click();
    await button(view,`${type} 기록`).click();
    const form=view.getByRole('dialog');
    if(type==='경기') await form.locator('.rj-intro summary').first().click();
    await fillRound(round(form,1),'2-1',`${type} 첫 라운드`);
    await button(form,'라운드 추가').click();
    await fillRound(round(form,2),'3-2',`${type} 두 번째 라운드`);
    await status('game_running');
    await expect(form).toBeHidden();
    await page.getByRole('button',{name:'메타 덱',exact:true}).click();
    await status('not_detected');
    await expect(form).toBeHidden();
    await page.locator('.extra-navigation summary').click();
    await page.getByRole('button',{name:'전적과 복기',exact:true}).click();
    await expect(form).toBeVisible();
    await expect(field(round(form,1),'관측한 행동')).toHaveValue(`${type} 첫 라운드`);
    await expect(field(round(form,2),'관측한 행동')).toHaveValue(`${type} 두 번째 라운드`);
    await button(form,'취소').click();
  }
});

test('라운드 전장·성급·장비를 직접 저장한 뒤 그 시점만 복사해 연습한다',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  const view=await openJournal(page);
  const form=await newGame(view,'후반에 바꾼 목표',2);
  const first=round(form,1);
  await fillRound(first,'3-1','앞줄 확인',47,31);
  await first.locator('.rj-board summary').click();
  const board=first.getByRole('region',{name:'당시 전장'});
  await button(board,'대기석 추가').click();
  await field(board,'기물 성급').selectOption('2');
  await field(board,'추가할 장비').selectOption('DA_Deathblade');
  await button(board,'보관함 추가').click();
  await button(board,'죽음의 검 장착').click();
  await board.locator('[data-cell="21"]').click();
  await field(board,'추가할 기물').selectOption('DA_Olaf19');
  await button(board,'대기석 추가').click();
  await field(board,'추가할 장비').selectOption('DA_Component_BFSword');
  await button(board,'보관함 추가').click();
  expect(await form.locator('.modal-scroll-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  await button(form,'라운드 추가').click();
  await fillRound(round(form,2),'3-5','이후 전환',19,4);
  await save(form);
  await openJournal(page);
  await field(view,'기록 검색').fill('죽음의 검');
  await view.getByRole('button',{name:/후반에 바꾼 목표/}).click();
  const wearer=/4행 1열, 나르, 2성, 장비 죽음의 검/;
  await expect(view.locator('.rj-position').getByRole('button',{name:wearer})).toBeVisible();
  await view.locator('.rj-position').getByRole('button',{name:wearer}).click();
  await expect(view.locator('.rj-position')).toContainText('나르 · 2성 · 죽음의 검');
  await expect(view.locator('.rj-position')).toContainText('보관함 · B.F. 대검');
  await button(view,'이 시점으로 상황 연습').click();
  await expect(view).not.toContainText(/후반에 바꾼 목표|이후 전환/);
  await expect(view.locator('.lab-board').getByRole('button',{name:wearer})).toBeVisible();
  await expect(button(view.locator('.lab-bench'),'올라프 1성')).toBeVisible();
  await expect(view.locator('.lab-switch article')).toHaveCount(3);
  await view.locator('.lab-settings summary').click();
  await expect(field(view,'보유 골드')).toHaveValue('31');
  await expect(field(view,'남은 체력')).toHaveValue('47');
  await expect(field(view,'스테이지')).toHaveValue('3-1');
  await button(view,'비우기').click();
  await expect(view.locator('.lab-board .occupied')).toHaveCount(0);
  await button(view,'기록한 상황으로 초기화').click();
  await expect(view.locator('.lab-board').getByRole('button',{name:wearer})).toBeVisible();
  await expect(button(view,'B.F. 대검 장착')).toBeVisible();
  await button(view,'비우기').click();
  await button(view,'복기로 돌아가기 · 3-1').click();
  await expect(view.locator('.rj-position').getByRole('button',{name:wearer})).toBeVisible();
  await button(view,'다음 라운드').click();
  await expect(view.locator('.rj-position')).toHaveCount(0);
  await expect(view).toContainText('이후 전환');
});

test('레벨을 낮추거나 패치를 바꿔도 잘못된 전장을 저장하지 않고 수정 후 다시 연습한다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const view=await openJournal(page);
  const form=await newGame(view,'패치 확인',3,'19.2');
  const first=round(form,1);
  await fillRound(first,'2-3','직접 확인',60,0);
  await first.locator('.rj-board summary').click();
  const board=first.getByRole('region',{name:'당시 전장'});
  for(const cell of [21,26]){
    await button(board,'대기석 추가').click();
    await board.locator(`[data-cell="${cell}"]`).click();
  }
  await field(first,'레벨').fill('1');
  await button(form,'기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('전장 인원');
  await field(first,'레벨').fill('3');
  await field(form,'패치').fill('18.1');
  await button(form,'기록 저장').click();
  await expect(form.getByRole('alert')).toContainText('19.1·19.2');
  await expect(board.locator('.occupied')).toHaveCount(2);
  await field(form,'패치').fill('19.2');
  await button(form,'라운드 추가').click();
  const earlier=round(form,2);
  await fillRound(earlier,'2-1','증강 선택');
  await earlier.locator('.rj-past summary').click();
  await field(earlier,'증강').fill('상점 규칙 변경');
  await save(form);
  await button(view,'다음 라운드').click();
  await button(view,'이 시점으로 상황 연습').click();
  await expect(view.locator('.lab-board .occupied')).toHaveCount(2);
  await expect(view.locator('.lab-choices')).toContainText('계산하지 않아요');
  await expect(view.locator('.shop-simulator')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});
