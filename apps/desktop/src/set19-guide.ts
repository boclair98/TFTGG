// Static facts for Prismatic Tour (19.1), reviewed 2026-12-13. Sources and
// disagreements are recorded in docs/game-preparation.md. No live board state.
export const guideRelease = 'tft-set-19-16.24.1-ko_KR';
const key = (slug:string)=>slug === 'Seraphine' ? 'DA_Seraphine19_Indie' :
  slug === 'Ahri' ? 'DA_19_Ahri' : 'DA_'+slug+'19';

type Deployment = {traits:string[]; count:number};
export type Gate = { id:string; hint:string; level?:number; disputed?:boolean; deployment?:Deployment };
const conditions: [string,string|Deployment,number?,boolean?][] = [
  ['Seraphine','스테이지 2 공동 선택 전에 상점을 4번 새로고침해요.'],
  ['Kobuko','직스를 2성으로 만들고 아이템 1개를 주세요.'],
  ['Lulu','하이퍼팝이 켜진 동안 하이퍼팝 기물이 스킬을 총 10번 써야 해요.'],
  ['Tristana','하이퍼팝을 켠 채로 적 5명을 처치해요.'],
  ['Ashe','비치 팝 챔피언 한 명에게 아이템 2개를 주세요.'],
  ['Samira','클래식·무법자·재주꾼 중 하나에 속한 한 명에게 아이템 2개를 주세요.'],
  ['Tibbers','아이템을 하나 준 2성 애니를 배치해요.'],
  ['Evelynn',{traits:['K/DA','무법자'],count:3}],
  ['Thresh','클래식의 매료 시간을 합쳐 275초를 채워요.'],
  ['Wukong','자야가 전장에 있을 때 아군의 누적 피해량이 25,000에 도달해야 해요.'],
  ['Vayne','락·재주꾼에 속한 서로 다른 챔피언의 별을 합쳐 5개를 채워요.',7],
  ['Alune',{traits:['HEARTSTEEL','신동'],count:4},7],
  ['Alistar','마법사나 원거리 딜러에게 쇠사슬 조끼를 주세요.',7],
  ['Yasuo','True Damage·학살자에 속한 서로 다른 챔피언의 별을 합쳐 6개를 채워요.',7],
  ['Zac',{traits:['비치 팝','전쟁기계'],count:5},7],
  ['Jinx','Ionic Spark 또는 스타 제조기 한 명에게 아이템 3개를 주세요.',7],
  ['Kayle',{traits:['펜타킬','신속타격대'],count:4},7],
  ['Gwen','Ionic Spark 팬의 응원을 250번 모아요.'],
  ['LeeSin','자야가 전장에 있을 때 상대 플레이어에게 총 40 피해를 줘요.'],
  ['Mordekaiser','서로 다른 펜타킬의 별 합계 · 해금 자료 9개, 세트 소개 10개. 게임 내 표시를 확인하세요.'],
  ['AkaliKDA','서로 다른 K/DA 기물의 별을 합쳐 12개를 채워요. 다른 아칼리와 동시에 해금할 수 없어요.'],
  ['Akali_TrueDamage','True Damage 블링을 320개 모아요. 다른 아칼리와 동시에 해금할 수 없어요.'],
  ['Aphelios','알룬이나 요네를 2성으로 만들어요.'],
  ['Janna','자야가 전장에 있을 때 이자로 총 25골드를 벌어요.'],
  ['Taliyah','전투가 시작될 때 비용별로 한 명씩 비치 팝 칸에 둬요.'],
  ['Teemo','하이퍼팝 열광을 총 900 모아요.'],
  ['Pyke','전투가 끝나는 순간 85골드 이상을 보유해요.',7],
  ['Vladimir','앞쪽 두 줄을 통틀어 한 명만 배치해요.',8],
  ['BaronNashor','앙상블 멤버 5명을 모으고 가장 강한 말자하로 피해 60,000을 달성해요.'],
  ['Rakan','8레벨 이상에서 4연승·3연패 기록. 두 조건의 결합 방식은 게임 내 해금 표시를 확인해요.',8],
  ['Smeech','고유 특성을 빼고 동시에 특성 9개를 켜요.',9],
  ['Sona','플레이어 상대 전투에서 콜라보 챔피언이 영감을 20번 받아야 해요.',10],
  // Korean launch tables and secondary data disagree. Never count as free picks.
  ['Nasus','클래식 한 명에게 아이템 2개',undefined,true],
  ['RenataGlasc','클래식 또는 안무가 한 명에게 아이템 2개',undefined,true],
  ['Syndra','서로 다른 비치 팝·안무가 챔피언의 별 합계 5개',undefined,true],
  ['Galio','경호대·전쟁기계·프론트맨 중 특성 2개 활성화',7,true],
];
const gates = new Map(conditions.map(([slug,rule,level,disputed])=>{
  const id = key(slug);
  const hint = typeof rule==='string' ? rule : `${rule.traits.join('·')}에 속한 서로 다른 ${rule.count}명을 배치해요.`;
  return [id,{id,hint,level,disputed,deployment:typeof rule==='string'?undefined:rule}] as const;
}));
export const gateFor = (id:string):Gate|undefined => gates.get(id);
export const teamSlots = (id:string)=>id==='DA_BaronNashor19'?2:1;
export const fieldSlots = (units:{characterId:string;cell:number|null}[]) =>
  units.reduce((n,u)=>n+(u.cell===null?0:teamSlots(u.characterId)),0);
const akaliForms=['DA_AkaliKDA19','DA_Akali_TrueDamage19'];
export function conflictsWith(id:string, owned:string[]) {
  return akaliForms.includes(id) && akaliForms.some(other=>other!==id && owned.includes(other));
}
export function shopRestriction(id:string,level:number,owned:string[],assumeDisputed=false) {
  const gate=gateFor(id);
  if (conflictsWith(id,owned)) return '다른 아칼리와 동시 해금 불가';
  if (gate?.disputed && !assumeDisputed) return '해금 자료 불일치';
  if (gate?.level && level<gate.level) return `${gate.level}레벨부터 해금 가능`;
  if (gate && !gate.disputed && !owned.includes(id)) return '해금 충족 여부 미확인';
}

// Only shared groups are counted. A roster count is not an active trait tier.
const groups: Record<string,string> = {
  '비치 팝':'Taric Zoe Ashe Renekton Syndra Graves Zac Taliyah',
  '클래식':'Katarina Nasus RenataGlasc Samira Jhin Thresh Vladimir',
  EDM:'Jax Vi', '고풍':'Wukong Xayah Janna LeeSin',
  HEARTSTEEL:'Kayn Sett Ezreal KSante Alune Yone Aphelios',
  '하이퍼팝':'Kobuko Ziggs Lulu Tristana Teemo',
  '일류 비트':'Illaoi Braum Draven Yuumi',
  'Ionic Spark':'Elise Yunara Annie Lux Briar Tibbers Aurora Jinx Shyvana Gwen',
  '재즈':'Lucian Bard Galio Smeech',
  'K/DA':'Lillia Neeko Gragas Evelynn Kaisa Ahri Leona AkaliKDA',
  '펜타킬':'Gnar Olaf Karthus Viego Kayle Yorick Mordekaiser',
  'R&B':'Mel Rell', '락':'Olaf Varus Camille Swain Locke Vayne Pyke',
  'True Damage':'Kennen Qiyana Ekko Senna Yasuo Akali_TrueDamage',
  '경호대':'Kennen Lillia Jax Nasus KSante Tibbers Leona',
  '전쟁기계':'Olaf Taric Annie Gragas Braum Ekko Yorick Zac Vi',
  '프론트맨':'Elise Kobuko Sett Illaoi Renekton Galio Swain Shyvana Thresh Nunu',
  '재주꾼':'Gnar Samira Draven Kaisa Vayne TwistedFate',
  '무법자':'Qiyana Samira Evelynn Aurora Graves Pyke',
  '신동':'Neeko Lux Ekko Malzahar Alune Janna',
  '학살자':'Katarina Kayn Camille Briar Viego Yasuo Yone',
  '신속타격대':'Yunara Ziggs Ashe Bard Kayle Locke Zeri',
  '안무가':'Lulu RenataGlasc Syndra Viego Ahri Garen Nidalee Rakan',
  '스타 제조기':'Lucian Tristana Senna Jinx Xayah MissFortune',
  '비전 마법사':'Ziggs Zoe Annie Karthus Swain Mel Vladimir',
  '앙코르':'Neeko Varus Ezreal Lucian Jhin Yuumi Taliyah',
  '매니저':'Alune Leona DrMundo',
};
const members = Object.entries(groups).map(([label,slugs])=>({label,ids:new Set(slugs.split(' ').map(key))}));
export const memberships = (id:string) => members.filter(group=>group.ids.has(id)).map(group=>group.label);
export function rosterGroups(ids:string[]) {
  const unique = [...new Set(ids)];
  return members.map(group=>({label:group.label,count:unique.filter(id=>group.ids.has(id)).length}))
    .filter(g=>g.count>=2).sort((a,b)=>b.count-a.count);
}
export function rosterGates(ids:string[]) {
  const unique = new Set(ids);
  return [...gates.values()].filter(g=>unique.has(g.id)).sort((a,b)=>
    Number(!!a.disputed)-Number(!!b.disputed) || (a.level ?? 0)-(b.level ?? 0));
}
