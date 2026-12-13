# TFTGG UI 참고·검증 기록

2026-12-09 · frontend 담당의 직접 관찰. 공통 AGENTS.md, project-ui-quality 스킬과 project-fit-workflow/live-product-library/catalog index/selected의 Linear 항목/global-design-atlas/product-archetype-playbook의 게임·Lichess, product-engineering 스킬/master-prompt를 이번 작업에서 다시 읽었다.

| 참고 | 이번 직접 확인 | 적용 | 미확인·제외 |
| --- | --- | --- | --- |
| 주 참고 OP.GG Desktop `https://op.gg/desktop/ko`, `/desktop/en/overlays/tft` → `/desktop/en/games/tft` | web 원문과 공식 게시 UI 3개를 격리 Chromium으로 렌더한 책임 에이전트 제공 1440×1000 캡처를 이번 담당이 view_image로 직접 확인(S). `.local/references/opgg-published-home.png`, `opgg-published-builder.png`, `opgg-published-guide.png` | TFT 전용 탐색, 검색→구성 선택→편집→목표 덱 공략. 가까이 놓인 기물 줄/지표, 보드와 라이브러리 경계, 선택한 덱 안내 | 현재 설치 앱 전체·모바일·게임 오버레이 조작을 확인한 것이 아님. 앱 게시 이미지 연도/세트는 현재 데이터와 구분. 광고·아트·브랜드·티어 미채택 |
| 보조 OP.GG `https://op.gg/tft/meta-trends/comps` → `/ko/tft/meta-trends/comps` | Chrome CUA 접근성 트리와 실제 약1430×894 픽셀 캡처. 탐색/패치/필터, 목록의 기물·지표 구조 | 필터와 표본/범위를 가까이 놓기, 어두운 계층 표면, 비교 목록의 정보 우선순위 | 모바일·확장 조작 미확인. 홍보 히어로·브랜드·등급·실적은 미채택 |
| Lichess `https://lichess.org/analysis` | Edge CUA 현행 페이지 접근성 트리. 보드/설정/분석과 FEN·PGN 경계 | 보드 우선 작업 영역과 별도 편집 도구라는 행동 구조 | screenshot이 timeout으로 미완료, PC 픽셀/모바일·실제 수 조작은 미확인 |
| Linear 공식 UI 개편 게시글 | 선별 참고의 해당 관찰·적용·제외 범위 직접 읽음 | 현재 직접 게시 이미지를 보지 못해 신규 시각 채택하지 않음 | 본문/게시 이미지 직접 관찰 미완료 |
| 세계 디자이너·스튜디오 확장 | 채택·보조·미채택/보류 설명과 포트폴리오 후보 범위 읽음 | 이번 제품 행동과 달라 미채택 | 작품 포트폴리오를 게임 편집기 근거로 옮기지 않음 |

CUA 첫 OP.GG screenshot 이후 CDP 및 window 연결 timeout이 반복됐다. 캡처를 합성하거나 접근성 관찰을 픽셀 관찰로 보고하지 않는다. 구현 스크린샷 검증은 앱 준비 후 별도 기록한다.

## 구현 검증

직접 실행: `npm.cmd run build --workspace @tftgg/desktop` TypeScript/Vite production build 통과. `node --test apps/desktop/src/tests/model.test.mjs` 6검사 통과: 중복 기물·준비 영역·별4·장비16 roundtrip, 이전 release 구조 파싱, 서버 최대128기물/160자 ID/10,000자 메모 전체 export→import, 잘못된 셀/ID/필드 거부, 관측 구성의 위치/장비 미창작, 서버 설정 변경 중 다른 origin으로 인증 정보가 전송되지 않음. 테스트 입력은 합성 경계 검증이며 앱 표본으로 사용하지 않는다.

책임 에이전트가 실제 PostgreSQL/API를 연결한 격리 headless Chromium 자동 검사·캡처를 제공했다. 이번 담당이 `.local/ui-checks/explore-1440.png`, `builder-1440.png`, `explore-390.png`, `builder-390.png`, `builder-768.png`, `saved-board.png`를 view_image로 직접 보고 공식 게시 UI와 비교했다. 첫 캡처에서 코스트 '전체'의 한 글자 줄바꿈/마지막 필터 늘어남, 모바일 보드 작은 글자, 기물 선택까지 긴 왕복을 확인해 수정했다. 모달의 Tab/Shift+Tab 첫·끝 순환도 보강했다. 이 수정의 최종 실제 화면 재검증은 진행 중이며, 직접 수동 Windows 앱·실기기 모바일 확인으로 바꾸어 보고하지 않는다.

기존 다크 전용 범위만 지원한다. CUA 반복 timeout으로 직접 네이티브 조작 검증은 완료하지 못했다. 공개 배포·실게임 자동 연동·인게임 오버레이·사용자 선호 검증은 이번 증거에 포함하지 않는다.

## Gemini·Stitch 시안 반영 · 2026-12-09

책임 담당이 실제 생성·저장한 `.stitch/designs/team-builder.png`, `team-builder-mobile.png`, `team-builder-refined.png`, `deck-explore.png`를 이번 frontend 담당이 view_image로 직접 열고 HTML도 읽었다. 이 파일은 생성 초안이며 운영 제품의 실제 화면이 아니다. 별도 Gemini CLI 결과는 없고, Stitch 생성에 지정된 Gemini 모델 결과를 사용했다는 책임 담당의 실행 범위를 구분한다. OP.GG 공식 게시 홈·빌더·공략 캡처도 다시 직접 비교했다.

72px 탐색 레일/64px 헤더, 큰 보드와 인접280px 편집기, 바로 아래 실제 portrait 선택, 메모 접기와 차콜/보라 의미 색을 적용했다. 자체 호스팅 Pretendard Variable v1.3.9와 OFL을 사용하고 fallback을 유지한다. 모바일은 한 번의 3탭, 펼칠 수 있는 덱 도구, 명시된 내부 보드 스크롤과 기물 선택 왕복을 쓴다. 보드 라벨은12px, 목록 기물명13px, 조작14px, 수치17px로 유지한다. 생성 아트·역할/추천 아이템·제한된 장비/벤치 수·가상 이름/통계·'로컬 저장됨' 문구와 겹치는 CTA는 옮기지 않았다.

직접 `tsc --noEmit -p apps/desktop/tsconfig.json` 통과, 모델/인증 경계6검사를 재실행해 모두 통과했다. 기존 상태·API·저장/공유 회수·JSON·요청 세대를 보존했다. 이 단계에서는 build/dist를 실행하지 않았다. 새 구현의 실제 PC/모바일·200%·저장/공유/오류·키보드와 네이티브 캡처 검증은 책임 담당의 단독 빌드 후 진행하며, 아직 새 UI 전체 완료라고 표시하지 않는다.

## 관측 근거·편집·복구 확장 · 2026-12-10

이번 요청에서도 공통 지침, UI/제품 스킬과 workflow, 선별/세계 풀·게임/Lichess·폰트/대비/간격 및 모션 참고를 필요한 범위에서 다시 읽었다. 현행390 탐색/1440 빌더와 OP.GG 공식 게시 홈·빌더를 직접 다시 보고, 공식 Desktop 원문 재접속 오류와 Riot TFT 정책의 실제 web 재열람을 구분했다. 새 Stitch desktop/mobile/refined 상세 이미지 3개를 view_image로 직접 확인해 실제 순위 분포와 기물별 관측 칩에 적용했다. 생성 제목·지표·고정 갱신 시각과 반복 탐색은 적용하지 않는다.

구현된 연결은 서버 정렬·최소표본/관측 상세, 내 덱 검색·전체 payload 복제, 전체 기물/장비/증강/특성 검색 도감, 방향키·내부 drag/drop 이동과 점유 칸 교환, 준비 영역 복제·좌우 반전, origin별 opt-in 초안 복구·손상 시 쓰기 중단, 클라이언트 실행 확인 설정이다. 상세의 numeric 장비 ID를 추정 매핑하지 않고, 비율의 null/분모와 상세 누락·원본 버전·관측기간을 표시한다. 게임 준비/수동 팀코드 컴포넌트는 책임 담당 소유 구현을 App과 guide에서 연결했다.

직접 실행한 `tsc --noEmit`과 모델/어댑터11검사가 통과했다. 새 검사에는 이동·교환의 별/장비/준비 영역 보존, 반전 두 번의 원복,4성/16장비 복제·128상한, 이름 없는 초안과 서버 검증의 구분, origin 간 초안 격리·손상 오류·쓰기 후 정리 순서가 포함된다. fixture는 합성 경계 검증이며 앱의 관측 표본이 아니다. 이 단계에서 production build/dist/설치 생성은 실행하지 않았다. 확장 UI의 실제 viewport·실제 API·native/오류/복구 검증은 책임 담당의 다음 단독 빌드와 캡처 이후 기록한다.

추가 검증: '빈칸에 배치'의 기존 칸/128인스턴스/4성·16장비 보존과 28칸/100준비 기물 경계, expectedApiBaseUrl이 다른 브라우저 요청이 인증·HTTP 전에 거절되는 검사를 더해 모델/어댑터13검사 모두 통과했다. 게임 준비 컴포넌트와 guide 코드 표시는 책임 담당 소유 파일을 import해 연결했다. 전체 source tsc는 이 연결 뒤 한 번 통과했으나, 책임 담당 파일을 동시 수정하는 과정에서 GamePreparation.tsx의 scope 변수 오류가 나와 재확인 대상으로 전달했다. 이 오류를 해결·검증했다고 미리 표시하지 않는다.

## 0.1.0 구현 확인

위 기록 이후 production/NSIS 빌드를 단독 실행하고 실제 새 화면을 확인했다. 360/390/768/1440 브라우저7여정, 실제 Windows Electron의 저장·공략·200%·재실행1여정이 통과했다. 초기 스크린샷의 하단 빈 portrait는 lazy 로드 전의 전체 페이지 캡처였다. 목록을 실제로 스크롤한 뒤 visible 이미지 로드·실패 응답0과94개 목록 끝 접근을1440/390에서 확인했다. 실제 Pretendard 로드도 확인했다.

`.local/ui-checks/populated-builder-1440.png`, `unit-editor-390.png`, `picker-390.png`, `shared-readonly-1440.png`, `save-error-1440.png`, `settings-390.png`, `electron-200-percent.png`를 직접 열어 빈 보드 외의 기물·장비·저장·읽기 전용·오류·설정도 비교했다. 200%는 실제 compositor 캡처이며 CDP fullPage의 확대 중복을 화면 결함으로 보고하지 않았다. 본문/주 행동 흰글자 대비는 기본4.57:1·hover5.45:1이며 선택/상태를 문자·아이콘으로 보완했다. 기존 다크 전용 범위만 적용했다.

별도 내부 검토자가 새 PC/모바일/태블릿5캡처를 직접 보고 큰 구도 결함이 없다는 범위의 의견을 남겼다. 사람 디자이너나 Riot의 승인, 실제 모바일 기기·TFT 전체화면·사용자 선호 검증으로 확대하지 않는다. 설치한 packaged 실행 파일에서도 동일 폰트·실제 API·DB 저장·공략 창을 확인했다. 상세 결과·남은 출시 항목은 verification.md를 따른다.

## 0.2.0 관측 상세와 게임 준비

Stitch에서 Gemini 모델로 데스크톱 관측 상세, 모바일 상세 두 초안, 게임 준비를 만들었습니다. 데스크톱의 순위 막대와 기물별 관측 내역, 모바일의 고정 하단 행동, 게임 준비의 두 덱 요약과 단일 팀 코드 입력을 적용했습니다. 게임 준비는 실제 저장·다시 읽기·해제를 사용하고, 관측 상세는 PostgreSQL 집계의 표본과 누락을 보여 줍니다.

실제 360·390·768·1440px 캡처에서 상세창의 본문 스크롤과 하단 버튼을 검증했습니다. 390px에서 브라우저 기본 모달 너비 때문에 생긴 빈띠와 순위 비율의 줄바꿈을 수정했습니다. 기물 이미지에는 이름을 먼저 표시하고 원본이 로드되면 바꿉니다. 실제 기물·장비를 채우고 이미지 로드를 기다린 뒤 팀 빌더를 다시 캡처했습니다. [PC 팀 빌더](images/desktop-builder.png) · [모바일 덱 탐색](images/mobile-explore.png) · [모바일 상세](images/mobile-insights.png)

최종 화면 캡처는 별도의 내부 검토자도 360·390·1440px에서 확인했습니다. 키보드로 상세 열기·닫기와 포커스 복귀, 실제 DB 흐름과 오류 복구는 자동화 검사로 확인했습니다. [검증 기록](verification.md)

## 0.2.1 Linear 디자인 기준 적용 · 2026-12-12

컬렉션의 Linear 디자인 분석에서 명도별 어두운 표면, 소수의 강조 색, 가는 목록 구분선과 짧은 조작 간격을 사용했습니다. 이번에 1440×900·390×844 Chromium으로 공식 홈의 공개 작업공간 예시를 보고 2024년 개편 글의 게시 UI도 직접 열었습니다. 이 관찰은 홈과 게시 자료의 시각 구성에 한정합니다. [Linear 디자인 분석](https://getdesign.md/linear.app/design-md) · [공식 홈](https://linear.app/) · [공식 개편 기록](https://linear.app/now/how-we-redesigned-the-linear-ui)

기물과 수치가 있는 덱 탐색에서 표본 숫자와 안내를 한 구역에 두고 행을 같은 패널 안에 정렬했습니다. 첫 캡처에서 360px 검색 안내와 첫 가져오기 버튼이 창 끝에 닿아 안내를 짧게 바꾸고 간격을 좁혔습니다. 별도 공략의 7열은 기본 창의 읽을 수 있는 폭에 맞추고, 더 좁은 창은 보드 안에서 스크롤합니다. [PC](images/desktop-explore.png) · [모바일](images/mobile-explore.png) · [관측 상세](images/mobile-insights.png)
