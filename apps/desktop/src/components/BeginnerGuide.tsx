import { GuidePivot, type PivotCompare, type PivotDraft } from './GuidePivot';
import { useRef, useState } from 'react';
import starter from '../../electron/starter-guide.json';
import { practiceRecipes } from '../practice-recipes';
import { starterRoles, starterStages as stages } from '../match-plan';
import { Board } from './Board';
import { Icon } from './Icon';
import { Portrait } from './Portrait';
import { TeamCode } from './TeamCode';
import { LevelGuide } from './LevelGuide';
import './beginner-guide.css';

const { deck, catalog } = starter;
export const starterSet = catalog.setNumber;
const champions = new Map(catalog.champions.map(champion => [champion.id, champion]));
const items = new Map(catalog.items.map(item => [item.id, item]));
const recipes = practiceRecipes(catalog, []);

const builds = deck.units.flatMap(unit => unit.itemIds.map(itemId => {
  const recipe = recipes.find(value => value.itemId === itemId)!;
  return { unit, result: items.get(itemId)!, parts: recipe.components.map(id => items.get(id)!) };
}));

type GuideProps = {
  onBack?: () => void;
  initialLevel?: number;
  onStage?: (level:number)=>void;
  compare?: PivotCompare;
  pivotDraft?: PivotDraft;
  onPopout?: (level: number) => void;
  onPractice?: () => void;
  onPracticeLevel?: (lesson:import('../coach').Lesson)=>void;
  onPlay?: (stage:number) => void;
  playing?: boolean;
};

export function BeginnerGuide({ initialLevel, onPopout, onPractice, onPracticeLevel, onBack, onStage, compare, pivotDraft, onPlay, playing }: GuideProps) {
  const fieldRef = useRef<HTMLElement>(null);
  const [stage, setStage] = useState(() => stages.find(value => value.level === initialLevel) ?? stages[2]);
  const [selectedId, setSelectedId] = useState('DA_Gnar19');
  const activeIds = stages.filter(value => value.level <= stage.level).flatMap(value => value.ids);
  const lineup = deck.units.filter(unit => activeIds.includes(unit.characterId));
  const selected = lineup.find(unit => unit.characterId === selectedId)!;
  const champion = champions.get(selectedId)!;
  const front = selected.cell < 14;
  const compact = !onPopout;
  const [levels,showLevels]=useState(false);

  function previewStage(next: typeof stage) {
    setStage(next);
    onStage?.(next.level);
    setSelectedId(next.ids[0]);
  }

  function showWearer(id: string) {
    if (!activeIds.includes(id)) {
      const firstStage = stages.find(value => value.ids.includes(id));
      if (!firstStage) return;
      setStage(firstStage);
      onStage?.(firstStage.level);
    }
    setSelectedId(id);
    const field = fieldRef.current;
    if (field && field.getBoundingClientRect().top < 0) field.scrollIntoView({ block: 'center' });
  }

  return <main className={`beginner${compact ? ' beginner-compact' : ''}`}>
    <header className="first-heading">
      <button className="button" onClick={onBack}>전체 덱</button>
      <div>
        <h1>{deck.name}</h1>
        <p>나르와 올라프는 각각 1골드예요. 완성까지 별도 해금이 없어요.</p>
      </div>
      {onPopout && <div className="first-actions">
        {onPractice && <button className="button" onClick={onPractice}><Icon name="search" size={16} />내 기물로 덱 연습</button>}
        {onPlay && <button className="button play-guide" onClick={()=>onPlay(stages.indexOf(stage))}>
          {playing ? '한 판 이어하기' : '이 덱으로 한 판'}<Icon name="arrow" size={16}/>
        </button>}
        <button className="button" onClick={() => onPopout(stage.level)}><Icon name="external" size={16} />작은 창으로 보기</button>
      </div>}
      {!onPopout && <TeamCode deck={{unitIds:deck.units.map(u=>u.characterId)}}/>}
    </header>

    {onPopout && compare && <GuidePivot current="starter" roster={activeIds} compare={compare} draft={pivotDraft}/>}
    <div className="first-layout">
      <section className="first-stages" aria-label="레벨별 예시">
        <div className="first-section-title"><h2>단계별 배치</h2><span>내 레벨에 맞춰 보세요</span></div>
        <div className="first-steps">
          {stages.map(value => <button key={value.level} type="button"
            aria-pressed={stage === value} aria-label={`${value.label} ${value.level}레벨 배치`}
            onClick={() => previewStage(value)}>
            <span className="step-level"><b>{value.label}</b><span>{value.level}레벨</span></span>
            <span className="step-portraits">{value.ids.map(id => <Portrait key={id} entry={champions.get(id)} eager />)}</span>
            <span className="step-names">{value.ids.map(id => champions.get(id)!.name).join(' · ')}{value.level === 2 ? ' 찾기' : ' 추가'}</span>
            <Icon name={value === stage ? 'check' : 'arrow'} size={18} />
          </button>)}
        </div>
        <p className="step-tip" aria-live="polite">{stage.tip}</p>
        {levels && <LevelGuide id="starter" initialLevel={stage.level} readOnly={!onPracticeLevel}
          onClose={()=>showLevels(false)} onPractice={onPracticeLevel}/>}
      </section>

      <section ref={fieldRef} className="first-field" aria-label="기물 배치">
        <div className="first-section-title"><h2>{stage.level}레벨 배치 예시</h2><span>기물을 눌러 역할 보기</span></div>
        <Board units={lineup} champions={champions} items={items} selectedId={selected.instanceId}
          readonly beginner onCell={cell => {
            const unit = lineup.find(entry => entry.cell === cell);
            if (unit) setSelectedId(unit.characterId);
          }} />
        <div className="first-unit" aria-live="polite" aria-atomic="true">
          <Portrait entry={champion} variant="splash" eager />
          <div><h3>{champion.name} <span>{champion.cost}골드</span><small>{front ? '앞줄' : '뒷줄'} · 왼쪽에서 {selected.cell % 7 + 1}번째</small></h3>
          <p>{starterRoles[selectedId]}</p></div>
        </div>
      </section>

      <section className="first-builds" aria-label="아이템 조합과 장착">
        <div className="first-section-title"><h2>핵심 아이템</h2><span>두 재료를 같은 기물에 장착</span></div>
        {builds.map(({ unit, result, parts }) => {
          const wearer = champions.get(unit.characterId)!;
          return <button type="button" className="first-recipe" key={result.id}
            aria-pressed={selectedId === wearer.id}
            onClick={() => showWearer(wearer.id)}>
            <span className="first-wearer"><Portrait entry={wearer} eager /><strong>{wearer.name}</strong></span>
            <span>
              <strong className="first-result"><Portrait entry={result} eager />{result.name}</strong>
              <span className="first-parts">
                <span><Portrait entry={parts[0]} eager />{parts[0].name}</span>
                <b>+</b>
                <span><Portrait entry={parts[1]} eager />{parts[1].name}</span>
              </span>
            </span>
            <Icon name={selectedId === wearer.id ? 'check' : 'board'} size={17} />
          </button>;
        })}
      </section>
    </div>
    <div className="starter-basics">
      <button className="button level-entry" onClick={()=>showLevels(true)}>레벨별 빌드업<Icon name="arrow" size={16}/></button>
      <div><strong>골드를 모으는 이유</strong><p>기본 이자는 10골드마다 1골드씩, 50골드에서 최대 5골드예요. 체력이 빠르게 줄면 이자보다 전장 강화가 먼저예요.</p></div>
      <div><strong>새로고침과 레벨업</strong><p>새로고침은 상점 후보를 바꿔요. 레벨이 오르면 한 명 더 배치할 수 있고 비싼 챔피언을 찾기 쉬워져요.</p></div>
      {onPopout && <TeamCode deck={{unitIds:deck.units.map(u=>u.characterId)}}/>}
    </div>
  </main>;
}
