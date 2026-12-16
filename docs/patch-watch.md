# TFT 패치 감시

Node.js 22 이상에서 저장소 루트 기준으로 한 번씩 실행한다. 키·환경 파일·API 서버·DB가 필요 없다.

```powershell
node scripts/patch-watch.mjs
node scripts/patch-watch.mjs --dry-run
node --test tests/patch-watch.test.mjs
```

첫 명령은 검증한 **관측본**을 로컬에 기록한다. `--dry-run`은 기존 기록과 비교하되 저장·격리·복구·잠금 파일 생성을 모두 생략한다. 테스트는 모의 응답과 실행 후 삭제하는 임시 폴더를 사용한다.

## 확인하는 자료

[공식 버전 목록](https://ddragon.leagueoflegends.com/api/versions.json)의 첫 숫자 버전으로 `https://ddragon.leagueoflegends.com/cdn/{version}/data/ko_KR/`에서 아래 여섯 파일을 매번 읽는다. 첫 항목이 숫자 3단 버전이어야 하며, 과거 `lolpatch_*` 별칭은 URL에 쓰지 않는다. 중복·잘못된 목록이나 내장판/직전 정상본보다 낮은 버전은 실패로 처리한다. 요청은 공개 HTTPS GET만 허용하며 리디렉션을 차단한다. 요청별 제한은 15초, 응답 본문은 각각 2 MiB다.

| 파일 | 검사 범위 |
| --- | --- |
| `tft-champion.json` | 모든 키와 ID 일치, 이름, 비용·티어, 아이콘·전신 그림 |
| `tft-item.json`, `tft-trait.json` | 각 항목의 ID·이름·그림 |
| `tft-augments.json` | ID·이름·설명·그림. 응답 `type`은 단수 `tft-augment` |
| `tft-stage-round-data.json` | 표준 모드 존재, 모든 모드의 연속된 스테이지·라운드, 같은 모드의 아이콘 참조와 6개 상태별 그림 |
| `tft-unlockable.json` | 같은 번들의 챔피언 ID 참조, 필요 레벨, 전투 관련 두 플래그, 모든 조건의 이름·설명·요구량과 조건명 중복 |

모든 응답의 `type`, `version`, 비어 있지 않은 `data`, 중첩 필드와 그림 그룹·파일명 형식을 검사한다. 미지원 구조나 깨진 내부 참조가 하나라도 있으면 여섯 파일 전체를 보류한다. 그림은 파일명과 내장 매핑을 대조하며 PNG 자체를 요청하지 않는다. 원문 설명의 태그나 조건명에서 별도의 기물·특성 관계를 추정하지 않는다.

## JSON 결과 읽기

- `status`: `first-observation`(기존 관측본 없음), `new-version`(최신 버전 변경), `same-version-change`(동일 버전 본문 수정), `version-list-change`(공식 목록만 수정), `unchanged`(직전 관측본과 동일), `failed`(이번 확인 실패). 정상 검사와 검수 대기 모두 종료 코드 0, 실패·잠금 정리 오류는 1, 인자 오류는 2다.
- `latestVersion`은 이번 공식 목록의 후보, `previous`는 검사 직전 정상본, `lastGood`은 저장된 정상본이다. 실패 시 `lastGood`이 있어도 최신 확인 성공으로 해석하지 않는다. `counts`는 원본 항목 수로, 상점에서 살 수 있는 챔피언 수를 뜻하지 않는다.
- `versionListChanges`는 공식 목록의 변경 여부와 추가·삭제된 버전이다. `changes`는 **직전 정상 관측본** 대비 종류별 `added`·`removed`·`changed` 목록이다. 최초에는 둘 다 `null`이다. 객체 키 순서를 무시하고 조건 배열과 중첩 필드를 비교한다. 스테이지 키는 예를 들어 `Standard19/2-1`, `Standard19/icons/DA_Round_Augment`다.
- `embedded`는 **현재 내장판**과의 별도 비교다. `guide-library.json`에서 챔피언·아이템 ID, 이름, 비용과 각 조합의 기물·별·장비 참조를 검사한다. 후보에서 빠진 기물·아이템을 쓰는 조합 수가 `affectedDecks`다. `artwork`는 `tft-art.generated.ts`에 등록된 그림과의 차이다. 최초 실행에도 확인할 수 있고, `unchanged`여도 차이가 남을 수 있다. 내장판에 원문이 없는 특성·증강 설명, 스테이지·해금의 과거 변경 내역은 최초 관측 시 확정할 수 없다.
- `embedded.versionChanged`와 `hasPinnedStandard`는 번들 버전 차이와 `Standard19` 존재 여부다. `livePatchVerified: false`, `autoApply: false`, `manualReviewRequired: true`가 항상 적용된다.

2026-12-16 공개 읽기 검증: 최신 `16.24.1`에서 챔피언 94·아이템 170·특성 50·증강 346, `Standard19` 8스테이지·53라운드·아이콘 12종, 해금 32기물·34조건을 확인했다. 같은 버전의 내장판(세트 19, 한국 랭크 25경기·200보드·156조합)과 비교하면 `DA_Manager19_Emblem`이 빠져 8개 조합이 영향을 받고, `DA_CrownguardRadiant` 이름이 달랐다. `DA_19_HundredPercentChanceOfSlay.png`는 내장 그림 매핑에 없다. 이 수치는 당시 관측값이며 통과 조건으로 고정하지 않는다.

## 저장·격리·복구

Git 제외 경로 `.data/patch-watch/`만 사용한다. 기존 워커의 카탈로그 캐시와 경기 파일은 별도다.

- `{버전}-{관측시각ms}-{SHA256}.json`: 버전 목록 또는 본문이 달라질 때만 공식 목록과 여섯 원본을 한 파일에 보존한다. 동일 버전에서 수정되어도 이전 파일을 유지한다. 같은 폴더에 `pending.json`과 버전별 보관본을 각각 임시 파일 기록·동기화 후 저장한다. `pending.json`을 `last-good.json`으로 바꿔야 새 비교 기준이 확정된다.
- 마지막 이름 변경 전에 중단되면 다음 실행은 `pending.json`에 대응하는 보관본을 비교에서 제외한다. 쓰기 실행은 이 보관본을 `quarantine/*.interrupted`로 옮긴 뒤 미완료 표식을 지운다. 따라서 재시도 때 이전 정상본 대비 변경 목록이 다시 나온다. `pending.json`을 직접 지우거나 정상본으로 승격하지 않는다. 출력이 전달된 뒤의 워커 장애까지 보장하는 메시지 큐는 아니다.
- 미완료 표식이 손상·유실돼도 유효한 `last-good.json`이 우선이다. 더 새로운 미게시 보관본은 `*.interrupted`로 격리한다. 정상본을 읽지 못하고 미완료 표식도 손상됐으면 `AMBIGUOUS_PUBLICATION`으로 중단한다. 폴더 전체를 백업하고 이전 실행의 성공 보고서에서 `lastGood.sha256`과 일치하는 검증된 보관본을 `last-good.json`으로 복원한 뒤 다시 검사한다. 성공 기록이 없으면 새 관측 경로에서 처음부터 검수한다.
- 재실행 시 네트워크 요청 전에 사본과 최신 보관본의 스키마·참조·체크섬·파일명 일치를 다시 검사한다. 손상본은 `quarantine/*.corrupt`로 이동한다. 한쪽만 정상이면 그 사본으로 복구하고, 둘 다 손상됐으면 버전·관측 시각 순으로 이전 정상본을 찾는다. 정상본이 전혀 없으면 전체 다운로드 검증에 성공해야 다시 저장한다. `local.corrupt`는 발견한 손상 수, `local.restored`는 복구 여부다.
- 요청·검증 실패 시 `error.code`와 `error.resource`를 확인한다. 기록 가능하면 `quarantine/*.json`에 실패 요약만 남긴다. 응답 오류 본문, 예외 원문, 사용자 경로, 키는 출력하지 않는다. 부분 응답이나 이전 버전을 새 후보로 대체하지 않는다. 원인을 확인한 후 같은 명령으로 재시도한다.
- `LOCKED`는 동시 실행 차단이다. 강제 종료로 `watch.lock`이 남았다면 감시 프로세스가 끝났는지 확인한 뒤 해당 잠금만 제거한다.

## 워커 연결과 수동 검수

기존 `data:worker`와 독립적으로 위 CLI를 호출해 JSON을 읽으면 된다. Node 작업에서 직접 연결할 때는 `src/collection/patch-watch.mjs`의 `await watchPatch()`를 사용한다. 실패는 `status === 'failed'`로 분기하고 변경 알림은 `status`, `changes`, `embedded`를 함께 확인한다. 결과의 `latestVersion`을 워커 옵션으로 전달하거나 스냅샷을 API 적재 캐시로 복사하지 않는다.

1. 실제 KR 표준 랭크(큐 1100) 패치·세트와 경기 표본 범위를 대조한다. Data Dragon 버전만으로 세트 번호나 클라이언트 버전을 결정하지 않는다.
2. 빠진 기물·아이템을 참조하는 기존 조합과 저장 덱, 그림, 팀 코드, 비용·특성 관계, 아이템 조합식, 증강 설명을 검수한다. 같은 릴리스 ID의 기존 자료를 덮어쓰지 않는다.
3. 표준 라운드 순서, 증강·공동 선택 시점, 해금 레벨·전투 전후·복수 조건의 의미를 확인한다. `set19-guide.ts`에서 확인 필요로 표시한 나서스·레나타 글라스크·신드라·갈리오도 재검토한다. 공식 목록 누락만으로 자유 구매를 확정하지 않는다.
4. 검수한 릴리스에서만 기존 `scripts/sync-api-data.mjs`의 명시적 버전·세트와 `scripts/data-worker.mjs`의 공략 갱신 조건, 앱의 고정 릴리스·공략·그림·팀 코드·테스트를 함께 검토한다. 감시 도구에는 승격·서버 전송 기능이 없다.
