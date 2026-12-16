# TFTGG 0.10.4 심사 시연 안내

2026년 12월 16일 재확인. 로컬 검토용이며 Riot과 Overwolf에 아직 제출하지 않았다.

## 1분 시연

1. `dist-windows/0.10.4/TFTGG-Review-0.10.4.html`을 브라우저에서 연다. Windows 앱에서는 **더보기 → 복기**를 선택한다. 직접 기록하는 **전적과 복기**는 별도 화면이다. 일반 설치본에서 Overwolf 미연결은 정상이다.
2. **예시 재생**을 누른다. 5.5초마다 전장과 대기석, 보관함이 바뀐다. 시작 시 곡궁과 지팡이로 구인수의 격노검이 나오고, 중반에는 대검과 장갑으로 무한의 대검이 나온다. 후반에는 징크스의 장착 아이템과 별도로 조끼와 망토가 표시된다.
3. 후보를 바꾸거나 보드 위 기물을 누르면 재생이 멈춘다. 더 필요한 기물, 배치 예시, 선택한 기물의 장비 기록을 비교한다. **종료**에서 빈 보관함을 확인한다. 4단계는 서로 다른 입력 상황을 보여 주는 가상 예시다.
4. 설치본에는 실시간 추천, 상대 탐색, 상점 추적, 자동 구매·배치·장착이 없다. 기존 자동 공략은 게임을 감지해 미리 만들어진 내용을 연다.

## Review brief for Riot and Overwolf

TFTGG is a Korean learning tool for new TFT players. The enclosed offline demonstration replays four fixed synthetic inventories and compares them with public, aggregated compositions from completed matches. No client, account or credentials are required to review this flow. The examples cannot be edited or connected to a running match.

We request review of a separate, opt-in post-game analysis concept. In an authorized OW Electron development build, the main process would keep only the latest local board, bench and items in volatile memory. A temporary local identity is used to discard other players' inventory rows. No raw event is sent to the renderer or our server. The player can open the comparison only after match end, game exit and a local process check. No live game-state advice, scouting, gameplay automation or external bridge is proposed. The existing in-game guide uses static pre-game content. Please confirm the permitted event fields and RSO requirements before testing with real players.

Proposed monetization for review is Overwolf ads outside gameplay, subject to approval. This prototype has no ads or payment integration.

## 데이터와 판단 근거

- 세트 19 한국 랭크 25경기, 최종 보드 200개에서 모은 156개 조합을 전부 검사한다. 2026년 12월 10일 한국 시간 기준 묶음이다. 단 한 번 관측된 사례도 있어 승률, 티어, 최적 행동을 주장하지 않는다. 새 데이터가 필요하면 기존 공략 묶음을 갱신하고 다시 빌드한다.
- 전장과 대기석을 합쳐 중복 기물 수량을 차감한다. 겹친 기물 수, 겹친 완성 장비 종류 수, 실제 보관함 재료로 관측 장비를 하나라도 제작할 수 있는지, 부족한 기물이 적은 순, 표본이 많은 순, 조합 ID 순으로 정렬한다. 장비는 장착 가능한지와 무관한 종류 비교다. 재료를 동시에 여러 번 쓰는 계획을 만들지 않는다. 겹치는 근거가 없는 후보는 숨기고 최대 세 개를 노출한다. 배치는 학습용 추정이다.
- 입력이 없는 경우와 빈 배열을 구분한다. 미확인 항목은 근거에서 제외한다. 경기 중 상대 정보, 실명, Riot ID, 원본 이벤트는 화면으로 보내지 않는다. 수신 모듈에서 본인 이름과 태그가 유일하게 일치하는 행만 추린다. 소환사 이름과 태그는 대조 중 메모리에 머물며 경기 종료 또는 초기화 때 폐기한다.

## 개발 및 승인 절차

- [Riot 일반 정책](https://developer.riotgames.com/policies/general)과 [12월 DevRel 공지](https://developer.riotgames.com/devrel-update-december-2026.html)를 확인했다. 문서 정비와 심사 지연 공지가 개별 기능 승인을 대신하지 않는다. 앱 설정과 두 HTML에 비보증·상표 고지를 넣었다. 공개 전 제품 등록, 이용 약관과 개인정보 처리방침, 승인 범위를 재확인한다.
- [Overwolf 게임 준수 지침](https://dev.overwolf.com/ow-electron/guides/game-compliance/overview)에 따라 지속 표시 인게임 오버레이를 심사안으로 제안하지 않는다. Windows의 독립 공략 창과 OW 심사용 수신 경로를 구분한다. 정식 게임 ID `28164`만 사용하고 PBE `28162`와 증강 이벤트는 제외한다. `match_state=false`만으로 종료를 판단하지 않는다.

1. [Riot TFT 정책](https://developer.riotgames.com/docs/tft#game-policy)에 따라 모의 입력과 경기 종료 후 학습 범위를 분명히 설명한다. 경기 중 현재 상태에 따라 선택지를 바꾸는 기능은 미승인 사례다. 개인 기록이나 정적 오버레이에 필요한 RSO와 Production Key 및 심사 범위를 확인한다. 별도 승인 전 실제 수신을 활성화하지 않는다.
2. [Overwolf 심사 요건](https://dev.overwolf.com/ow-electron/getting-started/guidelines-and-requirements/)에 따라 Riot 승인 증빙과 전체 OW Electron 앱을 준비한다. 아이디어와 완성 앱은 별도 심사다. 새 배포에는 Overwolf 광고 또는 구독이 필요하다. [개발자 약관](https://legal.overwolf.com/docs/overwolf/developers/developer-terms/)상 신규 개발자 계정은 첫 아이디어 제출 후 심사 전에 세금 별도 20달러를 한 번 결제한다. 거절만으로 환불되지 않으며 첫 수익 지급 요건을 충족하면 함께 돌려받는다. 로컬 시연에는 등록이나 결제가 필요 없다.
3. 저장소에서 `npm run review:html`로 독립 파일을 만든다. `npm run review:stage`는 .local/ow-review 아래 새 폴더에 데스크톱 전체 앱과 GEP 전용 개발 manifest를 만든다. 이 단계에서는 SDK를 설치하거나 Overwolf에 접속하지 않는다. 일반 설치본을 별도 프로세스로 연결하지 않는다.
4. 양사 승인과 개발 계정 권한 확보 후에만 생성 폴더에서 `npm install`을 수행하고 [Overwolf 개발 모드](https://dev.overwolf.com/ow-electron/guides/dev-tools/dev-mode/)의 OW_CLI_EMAIL과 OW_CLI_API_KEY를 해당 개발 프로세스 환경에만 설정해 `npm start`로 실행한다. 배포물이나 코드에 키를 넣지 않는다. 승인받은 앱 이름·작성자와 일치시키고, 실제 테스트 전 이용자 동의와 개인정보 안내를 마련한다.
5. [TFT GEP 명세](https://dev.overwolf.com/ow-electron/live-game-data-gep/supported-games/teamfight-tactics/)의 게임 28164에서 summoner_info, match_info, board, bench만 구독한다. match_start 이후 board_pieces, bench_pieces, item_bench와 player_info를 점검한다. match_end와 game-exit 이후 **지난 경기 보기**가 열리는지 확인한다. 도중 접속, 종료 누락, 프로그램 오류, 다른 판 시작 시 이전 값이 표시되지 않아야 한다. 수신 오류 시 다음 게임 감지 또는 앱 재실행으로 다시 시도한다.
6. 실제 개발 계정 인증, 현재 패치의 실기 이벤트와 ID 대조, RSO·동의·수익화, OW 서명·배포 심사와 깨끗한 PC 설치 검증이 남았다. 일반 설치본은 서명하지 않은 로컬 테스트용이다. 외부 검토에는 공유 권한과 Riot 표시 요건을 확인한 뒤 정제한 시연 자료만 제공한다.

검증 명령은 `npm test`, `npm run test:ui`, `npm run build --workspace @tftgg/desktop`, `node scripts/verify-desktop-package.mjs`이다. 전체 UI 테스트에는 로컬 API와 수집된 DB가 필요하다. 수신기는 가짜 이벤트 발행기로, 종료 기록 화면은 별도 테스트 IPC로 검증한다.
