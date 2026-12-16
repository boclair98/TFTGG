import { expect, test } from '@playwright/test';

// Synthetic pools and tier rates for closed-form checks, not patch data.
const scenario = {
  gold: 4, level: 6, target: 'DA_Gnar19', stars: 2, owned: 1,
  tierPool: 10, targetPool: 2, tierPercent: 100,
};

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('한 상점에서 중복 기물을 뽑고 다음 상점에서는 구매분만 뺀다', async ({ page }) => {
  const result = await page.evaluate(async input => {
    const { simulateShop } = await import('/src/shop-model.ts');
    return {
      once: simulateShop(input),
      twice: simulateShop({ ...input, gold: 6 }),
      small: simulateShop({ ...input, tierPool: 6, gold: 6 }),
      lastCopy: simulateShop({ ...input, owned: 2, tierPool: 1, targetPool: 1, tierPercent: 50 }),
    };
  }, scenario);
  // Two of ten copies in five slots: P(both) = (5/10)(4/9).
  expect(result.once).toMatchObject({ needed: 2, purchaseCost: 2, rerolls: 1 });
  expect(result.once.probability).toBeCloseTo(2 / 9, 12);
  // After exactly one purchase the last target occupies one of nine positions.
  expect(result.twice.probability).toBeCloseTo(2 / 9 + (5 / 9) * (5 / 9) + (2 / 9) ** 2, 12);
  expect(result.small).toMatchObject({ probability: 1, certain: true });
  expect(result.lastCopy.probability).toBeCloseTo(31 / 32, 12);
});

test('구매비와 레벨업비를 먼저 확보하고 유료 상점만 비교한다', async ({ page }) => {
  const result = await page.evaluate(async input => {
    const { simulateShop } = await import('/src/shop-model.ts');
    const base = { ...input, target: 'DA_Kaisa19', owned: 2, targetPool: 1, gold: 8, tierPercent: 50 };
    return {
      current: simulateShop(base),
      next: simulateShop({ ...base, levelUpCost: 2, tierPercent: 100 }),
      noPurchase: simulateShop({ ...base, gold: 2 }),
      noRefresh: simulateShop({ ...base, levelUpCost: 4 }),
      noLevel: simulateShop({ ...base, levelUpCost: 9 }),
    };
  }, scenario);
  expect(result.current).toMatchObject({ needed: 1, purchaseCost: 3, rerolls: 2 });
  // A single remaining target: each shop sees it with probability E[tier slots] / 10.
  expect(result.current.probability).toBeCloseTo(1 - (1 - 2.5 / 10) ** 2, 12);
  expect(result.next).toMatchObject({ rerolls: 1, probability: 0.5 });
  for (const blocked of [result.noPurchase, result.noRefresh, result.noLevel]) {
    expect(blocked).toMatchObject({ probability: 0, rerolls: 0 });
  }
});

test('성급별 필요 장수, 풀 고갈, 등장률 양끝과 상점 칸 한계를 구분한다', async ({ page }) => {
  const result = await page.evaluate(async input => {
    const { simulateShop } = await import('/src/shop-model.ts');
    const three = { ...input, stars: 3, owned: 0, tierPool: 9, targetPool: 9, gold: 13 };
    return {
      full: simulateShop(three),
      slots: simulateShop({ ...three, gold: 11 }),
      short: simulateShop({ ...three, targetPool: 8 }),
      empty: simulateShop({ ...three, tierPool: 0, targetPool: 0 }),
      zero: simulateShop({ ...three, tierPercent: 0 }),
      done: simulateShop({ ...three, owned: 9, gold: 0, tierPool: 0, targetPool: 0, tierPercent: 0 }),
      rare: simulateShop({ ...input, stars: 1, owned: 0, tierPool: 1_000_000, targetPool: 1, tierPercent: 0.01 }),
      nearOne: simulateShop({ ...input, stars: 1, owned: 0, targetPool: 1, gold: 10_000 }),
    };
  }, scenario);
  expect(result.full).toMatchObject({ needed: 9, rerolls: 2, probability: 1, certain: true });
  for (const blocked of [result.slots, result.short, result.empty, result.zero]) {
    expect(blocked.probability).toBe(0);
  }
  expect(result.done).toMatchObject({ needed: 0, purchaseCost: 0, rerolls: 0, probability: 1 });
  expect(result.rare.probability).toBeCloseTo(5e-10, 18);
  expect(result.nearOne.probability).toBeCloseTo(1, 12);
  expect(result.nearOne.certain).toBe(false);
});

test('해금 확인과 최소 레벨을 모두 요구하고 특수 비용과 잘못된 입력은 계산에서 제외한다', async ({ page }) => {
  const result = await page.evaluate(async input => {
    const { simulateShop } = await import('/src/shop-model.ts');
    const gated = { ...input, target: 'DA_Vayne19', stars: 1, owned: 0, gold: 6, tierPool: 1, targetPool: 1 };
    const excluded = [
      { ...gated, level: 7 }, { ...gated, unlocked: true },
      { target: 'DA_BaronNashor19', unlocked: true }, { target: 'DA_Unknown' },
      { level: 0 }, { level: 10, levelUpCost: 0 }, { level: Infinity },
      { gold: Infinity }, { gold: Number.MAX_SAFE_INTEGER }, { gold: -1 }, { gold: 4.5 },
      { levelUpCost: NaN }, { levelUpCost: -1 }, { levelUpCost: Infinity },
      { stars: 0 }, { stars: 4 }, { owned: -1 }, { owned: 1.5 }, { owned: Infinity },
      { tierPercent: NaN }, { tierPercent: -1 }, { tierPercent: 101 }, { tierPercent: Number.MIN_VALUE },
      { tierPool: 1 }, { tierPool: 10.5 }, { tierPool: Number.MAX_VALUE }, { targetPool: -1 }, { targetPool: NaN },
    ];
    return {
      eligible: simulateShop({ ...gated, unlocked: true, levelUpCost: 0 }),
      unexpected: excluded.filter(change => simulateShop({ ...input, ...change }).probability !== null),
    };
  }, scenario);
  expect(result.eligible).toMatchObject({ probability: 1, purchaseCost: 4, rerolls: 1 });
  expect(result.unexpected).toEqual([]);
});

test('단일 해금의 첫 보장 칸은 한 번만 차감하고 7레벨 확률 충돌은 양쪽으로 비교한다',async({page})=>{
  const result=await page.evaluate(async()=>{
    const {simulateShop,rateScenarios}=await import('/src/shop-model.ts');
    const base={target:'DA_Vayne19',level:7,gold:14,tierPool:9,targetPool:3,stars:2,owned:0,
      tierPercent:100,guaranteedFirst:true,unlocked:true};
    return {
      one:simulateShop(base),two:simulateShop({...base,gold:16}),
      guaranteed:simulateShop({...base,stars:1,tierPercent:0}),
      empty:simulateShop({...base,targetPool:0}),
      noGate:simulateShop({...base,target:'DA_Gnar19'}),
      atSix:rateScenarios(6,3),atSeven:rateScenarios(7,1),atEight:rateScenarios(8,4),
    };
  });
  // First shop: guaranteed copy plus 4 of 8 slots. A second shop draws 5 of 8 or 5 of 7.
  expect(result.one.probability).toBeCloseTo(3/14,12);
  expect(result.two.probability).toBeCloseTo(3/14+(4/7)*(5/7)+(3/14)*(5/14),12);
  expect(result.guaranteed).toMatchObject({probability:1,certain:true});
  expect(result.empty.probability).toBeNull();
  expect(result.noGate.probability).toBeNull();
  expect(result.atSix).toEqual([{current:25,next:40},{current:25,next:43}]);
  expect(result.atSeven).toEqual([{current:19,next:15},{current:16,next:15}]);
  expect(result.atEight).toEqual([{current:30,next:33}]);
});
