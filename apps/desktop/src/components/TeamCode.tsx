import { useState } from 'react';
import { copyText } from '../api';
import { Icon } from './Icon';
import library from '../guide-library.json';
import codes from '../planner-codes.json';

const mapping = new Map<string,string>(Object.entries(codes));

export function teamCode(ids:string[]) {
  const members = [...new Set(ids)];
  const slots = members.map(id=>mapping.get(id));
  if (library.catalog.releaseId !== 'tft-set-19-16.24.1-ko_KR' || !slots.length || slots.length > 10 ||
    slots.some(id => !id || !/^[0-9a-f]{3}$/i.test(id) || id === '000')) return null;
  return '02' + slots.join('').padEnd(30,'0') + 'TFTSet19';
}

export function TeamCode({deck,start,onCopied}:{deck:{unitIds:string[]};start?:()=>void;onCopied?:()=>void}) {
  const code = teamCode(deck.unitIds);
  const [message, setMessage] = useState('');
  if (!code) return null;
  return <>
    <button className="button primary" onClick={()=>{
      void copyText(code)
        .then(()=>{
          setMessage('팀 코드를 복사했어요. 게임 내 팀 구성에 붙여넣으세요.');
          onCopied?.();
        })
        .catch(()=>setMessage('복사하지 못했어요. 직접 선택해 복사해 주세요.'));
      start?.();
    }}>
      <Icon name="copy" size={16}/>{start ? '팀 코드 복사하고 시작' : '팀 코드 복사'}
    </button>
    {message && <div className="team-code-feedback" role="status">{message} 중복을 뺀 완성 덱 기물만 포함해요.
      <input value={code} readOnly aria-label="팀 구성 코드" onFocus={e=>e.currentTarget.select()}/>
      <button aria-label="코드 안내 닫기" onClick={()=>setMessage('')}><Icon name="close"/></button>
    </div>}
  </>;
}
