import { champions, name, type GuideInfo } from '../guide-index';
import type { Gate } from '../set19-guide';
import { Icon } from './Icon';
import { Portrait } from './Portrait';

function Requirement({gate}:{gate:Gate}) {
  return <div className="gate-row" data-gate={gate.id}>
    <Portrait entry={champions.get(gate.id)} eager/>
    <div>
      <strong>{name(gate.id)}</strong>
      {gate.level && <b>{gate.level}레벨 이상</b>}
      {gate.disputed && <b>게임에서 확인</b>}
      <p>{gate.disputed ? gate.hint+' · 자료가 달라 게임 안에서 확인해 주세요.' : gate.hint}</p>
    </div>
  </div>;
}

export function ShopPlan({guide,selected,next,opening}:{guide:GuideInfo;selected:string;next?:string;opening:boolean}) {
  const {gates,supported} = guide;
  if (!supported || gates.length===0) return null;
  if (opening && !gates.some(g=>g.id==='DA_Seraphine19_Indie')) {
    return <details className="shop-plan future-gates">
      <summary><strong>나중에 확인할 상점 조건</strong>
        <span>{gates.slice(0,2).map(g=>name(g.id)).join(' · ')}{gates.length>2 && ' 외 '+(gates.length-2)+'명'}</span>
        <Icon name="chevron" size={16}/>
      </summary>
      {gates.map(g=><Requirement key={g.id} gate={g}/>)}
    </details>;
  }
  const focus = gates.find(g=>g.id===selected) ?? gates.find(g=>g.id===next);
  const first = focus ?? gates[0];
  const rest = gates.filter(g=>g!==first);
  const reminder = rest.some(g=>g.id==='DA_Seraphine19_Indie');
  return <section className="shop-plan" aria-label="상점 해금">
    <div className="shop-title">
      <strong>{first.disputed ? '상점 조건 확인' : '상점 해금 조건'}</strong>
      <span>{first.disputed ? '조건표 차이 있음' : '해금 후 다음 상점에 등장'}</span>
    </div>
    <Requirement gate={first}/>
    {rest.length>0 && <details>
      <summary>{reminder ? '세라핀 기한 확인 · ' : ''}다른 조건 {rest.length}개<Icon name="chevron" size={16}/></summary>
      {rest.map(g=><Requirement key={g.id} gate={g}/>)}
    </details>}
  </section>;
}
