import { Activity, useLayoutEffect, useState, type ReactNode } from 'react';
import { watchAccess, type Access } from '../practice-access';

export function useStudyAccess(enabled=true,screen?:string) {
  const [access,setAccess]=useState<Access>(window.tftgg?'checking':'ready');
  useLayoutEffect(()=>enabled ? watchAccess(setAccess) : undefined,[enabled,screen]);
  return enabled ? access : 'unknown';
}

// Preserve unfinished notes while suspending the interactive study UI.
export function StudyContent({children,access}:{children:ReactNode;access:Access}) {
  return <>
    {access!=='ready' && <section className="page-content" role="status">
      <h2>{access==='checking'?'게임 실행 여부를 확인하는 중…':access==='unknown'?'게임 상태를 확인할 수 없어요.':'게임을 종료하면 열려요.'}</h2>
      <p>경기 중에는 미리 만든 덱 공략만 볼 수 있어요. 상태가 확인되면 다시 열립니다.</p>
    </section>}
    <Activity mode={access==='ready'?'visible':'hidden'}>{children}</Activity>
  </>;
}
