import { items, partIds, recipes } from '../guide-index';
import { Portrait } from './Portrait';
import { Icon } from './Icon';

type Props = {
  part: string;
  result: string;
  onChange: (part:string,result:string)=>void;
  easy: boolean;
};

export function RecipePicker({part, result, onChange, easy}:Props) {
  return <>
    <div className="recipe-filters">
      <strong>재료로 찾기</strong>
      <div role="group" aria-label="장비 재료">
        {partIds.map(id=><button key={id} type="button" title={items.get(id)!.name} aria-label={items.get(id)!.name}
          aria-pressed={part === id} onClick={()=>onChange(part === id ? '' : id,'')}>
          <Portrait entry={items.get(id)} eager/>
        </button>)}
      </div>
      {part ? <button className="reset-component" onClick={()=>onChange('','')}>재료 지우기<Icon name="close" size={15}/></button> :
        <p>{easy ? '첫 4명은 해금이 필요 없는 1·2골드예요' : '장비를 누르면 조합법이 열려요'}</p>}
    </div>
    {part && <section className="recipe-options" aria-label="완성 아이템">
      <h2><Portrait entry={items.get(part)} eager/>{items.get(part)!.name}에 뭘 더할까요?</h2>
      <div>{partIds.map(id=>{
        const recipe = [...recipes].find(([, [a,b]])=> (part === a && id === b) || (part === b && id === a));
        if (!recipe) return null;
        const [item] = recipe;
        const extra = items.get(id)!;
        const output = items.get(item)!;
        return <button key={item} aria-pressed={result === item} onClick={()=>onChange(part,result === item ? '' : item)}>
          <span><Icon name="plus" size={13}/><Portrait entry={extra} eager/>{extra.name}</span>
          <b><Portrait entry={output} eager/>{output.name}</b>
          {result === item && <Icon name="check" size={16}/>}
        </button>;
      })}</div>
    </section>}
  </>;
}
