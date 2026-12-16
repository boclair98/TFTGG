export function Brand() {
  return <span className="brand">
    <svg viewBox="0 0 32 34" width="28" height="30" aria-hidden="true">
      <path d="m16 2 13 7.5v15L16 32 3 24.5v-15Z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M9 11h14v3h-5.5v10h-3V14H9Z" fill="currentColor" />
    </svg>
    <span>TFT<span className="brand-accent">GG</span></span>
  </span>;
}

export function RiotNotice() {
  return <div className="riot-notice">
    TFTGG는 Riot Games의 보증을 받지 않으며, Riot Games 또는 관련 상품의 제작·관리에 공식적으로 참여하는 이들의 견해를 대변하지 않습니다. Riot Games와 관련된 모든 자산은 Riot Games, Inc.의 상표 또는 등록상표입니다.
    <div lang="en">TFTGG isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</div>
  </div>;
}
