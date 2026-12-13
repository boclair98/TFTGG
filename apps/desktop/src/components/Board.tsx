import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import type { CatalogEntry, Champion, DeckUnit } from '../types';
import { Portrait } from './Portrait';

export function Board({ units, champions, items, selectedId, pendingName, onCell, onMove, onEquipment, readonly = false, beginner = false }:
  { units: DeckUnit[]; champions: Map<string, Champion>; items: Map<string, CatalogEntry>; selectedId?: string | null; pendingName?: string;
    onEquipment?: (unit:DeckUnit, item:string)=>void;
    onCell?: (cell: number) => void; onMove?: (instanceId: string, cell: number) => void; readonly?: boolean; beginner?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null); const [hasOverflow, setHasOverflow] = useState(false);
  // Keep the real buttons and equipment together. Compare cells, not screen positions,
  // so scrolling, responsive layout and a changed recipe don't look like board moves.
  const lastCells = useRef(new Map<string,number>());
  const activeMotion = useRef<Animation[]>([]);
  useLayoutEffect(()=>{
    if (!beginner || !scrollRef.current) return;
    const previous=lastCells.current;
    const placed=units.filter(u=>u.cell!==null);
    const cells=new Map(placed.map(u=>[u.instanceId,u.cell!]));
    lastCells.current=cells;
    if (!previous.size || (previous.size===cells.size && placed.every(u=>previous.get(u.instanceId)===u.cell))) return;
    activeMotion.current.forEach(animation=>animation.cancel());
    activeMotion.current=[];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tiles=scrollRef.current.querySelectorAll<HTMLElement>('[data-cell]');
    const rects=Array.from(tiles,t=>t.getBoundingClientRect());
    for(const unit of placed){
      const before=previous.get(unit.instanceId), after=unit.cell!;
      if (before===after || !tiles[after]) continue;
      const piece=tiles[after].closest<HTMLElement>('.equipped-slot') ?? tiles[after];
      const from=before!==undefined && rects[before];
      const frames=from ? [
        {transform:'translate('+(from.left-rects[after].left)+'px,'+(from.top-rects[after].top)+'px)'},
        {transform:'translate(0,0)'}
      ] : [
        {transform:'translateY(-12px) scale(.73)',opacity:.25},
        {transform:'scale(1.07)',filter:'brightness(1.55)',offset:.65},
        {transform:'none',opacity:1,filter:'brightness(1)'}
      ];
      activeMotion.current.push(piece.animate(frames,{duration:from?300:380,easing:'cubic-bezier(.22,.72,.22,1)'}));
    }
  },[beginner,units]);
  const [dropCell, setDropCell] = useState<number | null>(null);
  useEffect(() => {
    const element = scrollRef.current; if (!element) return;
    const update = () => setHasOverflow(element.scrollWidth > element.clientWidth + 1);
    update(); const observer = new ResizeObserver(update); observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div className="battlefield-container">
    {hasOverflow && <p className="board-scroll-hint"><span aria-hidden="true">↔</span>좌우로 스크롤해 전체 보드를 보세요.</p>}
    <div ref={scrollRef} className="battlefield-scroll" tabIndex={hasOverflow ? 0 : -1} aria-label="7열 4행 배치 보드">
    <div className={`battlefield${pendingName || (selectedId && !readonly) ? ' placing' : ''}`}>
      <div className="board-axis">{beginner ? '앞줄' : '전열'}</div>
      {Array.from({ length: 4 }, (_, row) => <div className={`hex-row ${row % 2 ? 'offset' : ''}`} key={row}>
        {Array.from({ length: 7 }, (_, col) => {
          const cell = row * 7 + col; const unit = units.find(value => value.cell === cell);
          const champion = unit ? champions.get(unit.characterId) : undefined;
          const unitName = champion?.name || unit?.characterId;
          const equipment = unit?.itemIds.map(id => items.get(id)?.name || id) || [];
          const label = `${row + 1}행 ${col + 1}열${unit ? `, ${unitName}, ${unit.starLevel}성` : ', 빈칸'}${equipment.length ? `, 장비 ${equipment.join(', ')}` : ''}${pendingName && !unit ? `, ${pendingName} 놓기` : ''}`;
          const tile = <button key={cell} data-cell={cell} data-cost={champion?.cost ?? undefined} className={`hex-cell ${unit ? 'occupied' : ''} ${selectedId && selectedId === unit?.instanceId ? 'selected' : ''} ${dropCell === cell ? 'drop-target' : ''}`}
            type="button" aria-label={label} aria-pressed={Boolean(selectedId && selectedId === unit?.instanceId)} title={unitName} onClick={() => onCell?.(cell)} disabled={readonly && (!unit || !onCell)}
            draggable={!readonly && Boolean(unit) && Boolean(onMove)} onDragStart={event => { if (unit && !readonly) { event.dataTransfer.setData('application/x-tftgg-unit', unit.instanceId); event.dataTransfer.effectAllowed = 'move'; } }}
            onDragOver={event => { if (!readonly && onMove && event.dataTransfer.types.includes('application/x-tftgg-unit')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropCell(cell); } }}
            onDragLeave={() => setDropCell(null)} onDragEnd={() => setDropCell(null)}
            onDrop={event => { setDropCell(null); if (!readonly && onMove && event.dataTransfer.types.includes('application/x-tftgg-unit')) { event.preventDefault(); const id = event.dataTransfer.getData('application/x-tftgg-unit'); if (units.some(unit => unit.instanceId === id)) onMove(id, cell); } }}>
            <span className="hex-face">
              {unit ? <><Portrait entry={champion} hideFallback eager />
                {!beginner && <span className="cell-stars" aria-hidden="true">{'★'.repeat(unit.starLevel)}</span>}
                <span className="cell-name">{unitName}</span>
                {!beginner && unit.itemIds.length > 0 && <span className="cell-items" aria-hidden="true">
                  {unit.itemIds.slice(0, unit.itemIds.length > 3 ? 2 : 3).map((id, index) => <Portrait key={`${id}-${index}`} entry={items.get(id)} />)}
                  {unit.itemIds.length > 3 && <span className="cell-item-extra">+{unit.itemIds.length - 2}</span>}
                </span>}</>
                : !readonly && <span className="cell-mark" aria-hidden="true">+</span>}
            </span>
          </button>;
          if (!beginner || !unit?.itemIds.length) return tile;
          return <div key={cell} className="equipped-slot">
            <div className="slot-equipment">
              {unit.itemIds.slice(0,3).map((id,index)=>
                <button key={index} type="button" title={unitName+' · '+equipment[index]}
                  aria-label={unitName+' '+equipment[index]+' 장비 보기'}
                  onClick={()=>onEquipment ? onEquipment(unit,id) : onCell?.(cell)}>
                  <Portrait entry={items.get(id)} eager hideFallback/>
                </button>)}
            </div>
            {tile}
          </div>;
        })}
      </div>)}
      <div className="board-axis bottom">{beginner ? '뒷줄' : '후열'}</div>
    </div>
  </div></div>;
}
