# TFTGG 앱·서버 구현 계약

2026-12-09 · 이번 서버·DB·Windows 앱 구현의 공통 계약. 실제 공개 배포 주소는 아직 없습니다. 개발 서버는 `http://127.0.0.1:8080`, Vite 개발 화면은 `http://127.0.0.1:5173`을 사용합니다. JSON 키는 camelCase, 시각은 ISO 8601 UTC, 비율은 0~1입니다. 이 문서의 형식 표기는 실전 덱이나 통계 샘플이 아닙니다.

## 공통

- 공개 조회와 기기 작업공간 저장을 분리합니다. Riot API 키는 앱에 들어가지 않습니다.
- `POST /api/v1/sessions` `{}` → `{token:string, workspaceId:string}`. 서버 생성 기기 작업공간의 bearer 토큰이며 Riot 로그인이나 사용자 실명 인증이 아닙니다. 응답과 토큰을 로그·공개 공유에 포함하지 않습니다.
- 아래 개인 덱 API는 `Authorization: Bearer <token>`이 필요합니다. 타 작업공간 접근은 거부합니다. Electron은 토큰을 main 프로세스에서 관리하고 가능한 OS 비밀 저장소에 보관합니다.
- 오류는 `{code:string,message:string,details?:object}`와 적절한 HTTP 상태. 충돌 409, 검증 400, 인증 401, 권한/미존재 403/404, 공급 데이터 미준비 503을 구분합니다.
- 페이지 응답은 `{items:T[],page:number,size:number,totalElements:number,totalPages:number}`. `size`는 최대 100, 고정된 전체 덱 개수 제한은 없습니다.

## 카탈로그

`GET /api/v1/catalog` →

```text
{
 releaseId, setNumber, bundleVersion, locale, source, fetchedAt,
 champions:[{id,name,cost:number|null,imageUrl:string|null}],
 items:[{id,name,imageUrl:string|null}],
 traits:[{id,name,imageUrl:string|null}],
 augments:[{id,name,imageUrl:string|null,description:string|null}],
 capabilities:{synergyRules:boolean,gamePlannerCodes:boolean}
}
```

현재 공개 기본 카탈로그는 특성 관계·장비 효과·게임 플래너 ID를 모두 제공하지 않습니다. 지원하지 않는 계산이나 게임 내보내기를 구현 완료로 표시하지 않습니다. 이름·이미지는 실제 공급 항목만 사용합니다.

`GET /api/v1/catalog/{releaseId}`는 저장된 이전 릴리스도 같은 형태로 조회합니다. 덱의 releaseId에 맞는 기물·장비 목록을 불러오며, 새 덱을 시작할 때는 현재 카탈로그를 조회합니다. 같은 릴리스의 재적재는 현재판을 되돌리지 않습니다. 새 릴리스는 같은 언어의 세트 번호와 번들 버전을 비교해 더 최신일 때만 현재판으로 선택합니다.

## 관측 조합

`GET /api/v1/compositions?page=0&size=30&search=&unit=` → 페이지 응답에 `coverage`와 `dataSummary` 추가.

```text
items:[{
 id:string,unitIds:string[],sampleBoards:number,averagePlacement:number,
 winRate:number,top4Rate:number,platform:string,queueId:number,
 setNumber:number,gameVersion:string,gameType:string
}]
coverage:{completeness:"unverified",representativePopulation:false}
dataSummary:{matches:number,boards:number,groups:number,lastIngestedAt:string|null}
```

`unitIds`는 같은 기물의 중복 인스턴스를 보존합니다. 조합 ID는 서버가 정규화한 범위와 유닛 multiset으로 생성합니다. 이 목록은 관측 조합이며 편집 공략·검증된 추천 티어·실시간 추천이 아닙니다. 원본 경기 ID·계정 식별자는 공개 조회에 반환하지 않습니다. 검색은 기물 ID/이름과 매칭할 수 있습니다.

`GET /api/v1/compositions/{id}` → 위 단일 항목. 배치·아이템 별 공략이 원본에 없다면 만들어 반환하지 않습니다.

## 덱 작성·저장

```text
DeckInput = {
 name:string,notes:string,releaseId:string,
 units:[{
   instanceId:string,characterId:string,starLevel:number,
   itemIds:string[],cell:number|null
 }]
}
Deck = DeckInput + {id:string,revision:number,createdAt:string,updatedAt:string}
```

표준 보드는 7열×4행의 `cell=0..27`이며 `null`은 보드 밖 준비 기물입니다. 같은 챔피언을 여러 번 배치할 수 있고 인스턴스 ID로 구분합니다. 서버는 중복 셀·인스턴스, 카탈로그에 없는 기물/아이템, 과도한 payload를 거부합니다. 보드 편집과 실제 게임의 해금/특수 효과 검증은 다릅니다. 기물 수는 payload 보호 상한(128) 이내이며 대표 8·9기물 덱으로 한정하지 않습니다.

- `GET /api/v1/decks?page=&size=` → 작업공간의 덱 페이지.
- `POST /api/v1/decks` DeckInput → 201 Deck.
- `GET /api/v1/decks/{id}` → owner의 Deck.
- `PUT /api/v1/decks/{id}` DeckInput + `{revision:number}` → 갱신한 Deck. 오래된 revision은 409이며 사용자 편집 내용을 버리지 않습니다.
- `DELETE /api/v1/decks/{id}` → 204. 사용자 클릭과 확인을 거쳐 처리합니다.
- `POST /api/v1/decks/{id}/share` → `{shareId:string,shareCode:string}`. 공유 코드에는 편집 토큰을 넣지 않습니다.
- `DELETE /api/v1/decks/{id}/shares` → 204. 소유자만 해당 덱의 모든 읽기 공유를 종료합니다. 원본 덱 삭제도 관련 공유를 종료합니다.
- `GET /api/v1/shared-decks/{shareId}` → 읽기 전용 Deck. 다른 사용자는 복사해 새 덱으로 저장합니다.

공유는 메모를 포함한 생성 당시 스냅샷이며 원본 수정에 따라 바뀌지 않습니다. 소유자의 공유 종료 또는 원본 삭제 후 해당 공유 조회는 404입니다.

앱 JSON 내보내기 형식은 `{format:"TFTGG/1",deck:DeckInput}`입니다. 어떤 덱이든 이 형식으로 배치·별·아이템을 보존해 가져오고 서버 검증 후 새 덱으로 저장합니다. Riot 팀 플래너 코드와 구분합니다.

## 상태와 내부 적재

`GET /api/health` → `{status:"UP",database:"UP",catalogReady:boolean,serverTime:string}`. DB 연결이 실패하면 정상으로 위장하지 않습니다.

내부 적재는 서버의 `TFTGG_INGEST_TOKEN`과 `X-Ingest-Token` 헤더로 보호하며 Electron·브라우저에 전달하지 않습니다.

- `POST /api/internal/catalog` → 위 카탈로그 형태. `{releaseId,setNumber,bundleVersion,locale,source,fetchedAt,champions,items,traits,augments,capabilities}`. 키·식별정보 없음. 응답 `{releaseId,champions,items,traits,augments}`(각 항목 수).
- `POST /api/internal/matches` → 기존 `.data/riot/{platform}/matches.json` 스키마 `{schemaVersion:1,platform,routing,matches:[...],excludedMatchIds:[...]}`. 입력은 명시 필드만 허용하고 실제 PUUID·이름·키를 포함하지 않습니다. 응답 `{inserted:number,duplicates:number,boards:number,groups:number}`.
- 같은 플랫폼·경기 ID는 멱등 저장합니다. 수집 시각만 다른 동일 스냅샷은 중복이고 다른 본문은 충돌 409입니다. 수집/집계는 같은 DB 트랜잭션 안에서 유지합니다. 개인 덱 저장과 내부 적재 권한은 분리합니다.
- 수집 파일 전체를 한 요청에 싣지 않습니다. 적재 도구는 100경기·2MiB를 배치 목표로 사용하며 이를 넘는 단일 경기는 서버 한도 8MiB까지 독립 배치로 보냅니다. 지역·스키마·중복 키를 먼저 확인하고 개별 크기·필드 한도 위반은 원본을 보존한 채 `.data/api-sync`에 사유와 지문을 남깁니다.
- `400 INVALID_INPUT` 중 개별 경기 검증 오류는 `details.fields`에 `matches[0]` 또는 하위 경로를 반환합니다. 인덱스는 해당 요청의 0번부터 시작하며 요청값과 식별자를 노출하지 않습니다. 봉투 전체의 라우팅 오류에는 경기 인덱스를 붙이지 않습니다.
- `409 SNAPSHOT_CONFLICT`, `413`, 단건 오류가 의심되는 `400`은 배치를 나눠 다시 확인합니다. 경기 경로가 없는 `INVALID_INPUT`과 프록시의 일반 413은 같은 배치 안에 성공한 경기가 있어야 격리합니다. 인증·연결·일시적 락 충돌 등 다른 오류는 다음 실행에서 다시 시도합니다. [서버 검증 및 복구](server-quality.md)

Spring Boot/PostgreSQL 서버는 서비스·DTO·저장소 경계를 유지합니다. DB 마이그레이션과 유일·참조 제약을 둡니다. 새 기기 작업공간은 복구 계정이 아니며 토큰을 잃으면 원래 비공개 덱 편집권을 복구한다고 약속하지 않습니다. 공개 서비스에서는 승인된 로그인과 복구 흐름이 추가될 수 있습니다.

## 데스크톱 브리지

Electron preload가 `window.tftgg`에 제공하는 주요 기능입니다. 전체 목록은 [preload](../apps/desktop/electron/preload.cjs)를 따릅니다. renderer는 임의 파일·명령 실행이나 Riot 키에 접근하지 못합니다.

```text
window.tftgg = {
 api({method:"GET"|"POST"|"PUT"|"DELETE",path:string,body?:object}):Promise<{ok:boolean,status:number,data:JSON}>,
 getSettings():Promise<{apiBaseUrl:string,clientDetectionEnabled:boolean}>,
 setSettings({apiBaseUrl?:string,clientDetectionEnabled?:boolean}):Promise<void>,
 copyText(text:string):Promise<void>,
 openGuide({deck:DeckInput}):Promise<void>,
 openStarterGuide(level:2|5|7|"match"):Promise<void>,
 getGuideDeck():Promise<DeckInput|null>,
 getPracticeStatus(fresh?:boolean):Promise<ClientStatus>,
 guideDisplay(opacity:100|90|80|null, alwaysOnTop?:boolean):Promise<{shortcutActive:boolean,opacity:number,alwaysOnTop:boolean}>,
 getAppInfo():Promise<{version:string,packaged:boolean}>
}
```

`api` 경로는 위 공개/작업공간 API만 허용하고 내부 적재와 임의 URL은 거부합니다. 기본 연결 주소는 로컬 검증용이며 공개 운영 주소가 생기면 배포 설정으로 교체합니다. 원격 주소는 HTTPS만, 로컬 개발 주소만 HTTP를 허용합니다. `openGuide`는 사용자가 고른 정적 공략을 별도 앱 창으로 보여 주는 기능이며 인게임 오버레이나 게임 자동 인식을 뜻하지 않습니다. 실제 선택을 자동 조작하지 않습니다.

브라우저 개발 화면의 API 어댑터는 fetch 응답을 같은 `{ok,status,data}` 형태로 처리합니다. Electron에서는 main이 작업공간 세션을 생성·보관해 인증을 주입하고 renderer에 bearer token을 반환하지 않습니다. guide 창은 `?guide=1`과 `getGuideDeck`으로 사용자 선택의 정적 덱만 읽습니다.

`openStarterGuide("match")`는 첫 구매를 저장하기 전에도 한 판 공략을 직접 연다. `getPracticeStatus(true)`는 주 창이 화면을 열거나 다시 활성화될 때 이전 검사 캐시를 우회한다. 작은 창에서는 이 IPC를 호출할 수 없다. 자동 열기 설정과 편집 접근 확인은 별개다.

## 관측 상세·정렬·덱 이름검색 확장 (2026-12-10)

`GET /api/v1/compositions`는 기존 조건과 응답을 유지하면서 `sort=sample|placement|top4`(기본 `sample`)와 `minSamples`(기본 `1`, 1~9223372036854775807의 정수)를 추가합니다. 지원하지 않는 정렬·0 이하 값·소수·정수 범위 초과는 400입니다. `sample`은 표본 수 내림차순, `placement`는 평균 순위 오름차순, `top4`는 순방률 내림차순입니다. 비율이 같으면 표본 수 내림차순, 마지막은 조합 ID 오름차순으로 정렬하며 DB 정렬 뒤 페이지를 나눕니다. `totalElements`는 필터 결과 수, `dataSummary`는 전체 저장 데이터의 요약입니다. 표본 수 필터는 통계적 신뢰도나 추천 효과를 검증하지 않습니다.

`GET /api/v1/compositions/{id}/insights`는 다음 관측 상세를 반환하며 없는 조합은 404입니다.

```text
{
 composition: Composition,
 observedBoards:number,
 detailCoverage:{status:"none"|"partial"|"complete",missingBoards:number},
 coverage:{completeness:"unverified",representativePopulation:false},
 sampleAssessment:"none"|"single_board"|"observed",
 performanceValidated:false,
 observationPeriod:{firstPlayedAt:string|null,lastPlayedAt:string|null},
 placements:[{placement:number,boards:number,rate:number|null}],
 units:[{
   characterId:string,sampleInstances:number,
   starLevels:[{starLevel:number,instances:number,rate:number}],
   equipment:{
     knownInstances:number,missingInstances:number,emptyInstances:number,
     items:[{idType:"name"|"numeric",itemId:string,instances:number,occurrences:number,rate:number}]
   }
 }]
}
```

`Composition`은 기존 단일 조합 DTO입니다. 상세의 표본 범위는 해당 조합 ID(지역·라우팅·큐·세트·게임 버전·유형·기물 multiset)와 일치하는 `GameComplete` 비어 있지 않은 보드 관측만입니다. `observedBoards`는 상세가 실제 존재하는 보드 수이고 기존 `composition.sampleBoards`와 다를 수 있습니다. V3 이전 경기의 상세가 아직 보충되지 않았다면 `none` 또는 `partial`이며 `missingBoards=sampleBoards-observedBoards`입니다. `detailCoverage.complete`는 저장된 조합 표본의 상세가 채워졌다는 뜻이며 모집단 완전성·대표성·성능 검증이 아닙니다. `sampleAssessment`는 0건·1건·그 외라는 사실만 나타내고 `observed`를 충분한 데이터라고 표시하지 않습니다. 모든 빈도는 관측값이며 추천·BIS·장비의 효과 또는 인과관계를 뜻하지 않습니다.

순위는 1~8을 모두 반환하고 비율 분모는 `observedBoards`입니다. 0건이면 비율은 `null`입니다. 관측 기간은 상세 관측 `playedAt`의 최소·최대이며 0건은 둘 다 `null`입니다. 상세가 없는 이전 표본의 기간으로 확대하지 않습니다. 별 단계의 분모는 해당 기물의 `sampleInstances`로, 같은 보드의 중복 기물도 각각 보존합니다.

장비의 두 원본 배열 `itemNames`와 `itemIds`가 모두 `null`일 때만 `missingInstances`입니다. 하나 이상 제공됐지만 두 배열 모두 값이 없으면 `emptyInstances`이며 `knownInstances`에 포함합니다. 장비가 있으면 비어 있지 않은 이름 ID를 우선하고 없을 때 숫자 ID를 `idType=numeric`의 문자열로 별도 집계합니다. 이름·숫자 배열을 더해 중복 집계하지 않습니다. 같은 기물에 같은 장비가 여러 개면 `instances`는 1번, `occurrences`는 실제 개수만큼 셉니다. 장비 비율의 분모는 `knownInstances`이고 누락 표본을 빈 장비로 바꾸지 않습니다. ID를 현재 카탈로그 이름과 임의로 연결하지 않습니다.

V3는 조합 관측에 경기 내부 레코드·참가 슬롯 유일 제약과 경기/조합 FK, `(composition_id,id)` 조회 인덱스를 추가합니다. 원본 경기 ID·내부 레코드 ID·참가 슬롯·계정 식별자는 상세 API에 공개하지 않습니다. 기존 경기와 본문 지문이 같으면 없는 관측만 보충하고 기존 조합 표본·승수·순방수·순위 합을 다시 늘리지 않습니다. `collectedAt`만 다른 재적재도 같은 규칙이며, 본문 충돌은 기존대로 409 `SNAPSHOT_CONFLICT`와 전체 트랜잭션 롤백입니다. 새 경기 저장·통계·관측 저장은 한 트랜잭션이며 적재 상태 행 잠금으로 동시 재처리를 직렬화합니다. `lastIngestedAt`은 새 경기 적재 시각의 기존 의미를 유지합니다.

`GET /api/v1/decks`에는 `search`(최대 100자, 기본 빈 문자열)를 추가합니다. 자기 작업공간의 덱 이름을 대소문자 구분 없이 부분 검색하고 앞뒤 공백을 제거합니다. `%`, `_`, `\`는 일반 문자이며 와일드카드로 해석하지 않습니다. 기존 페이지·크기·최신 수정순/ID 동률 순서를 유지하며 전체 덱 개수 제한을 추가하지 않습니다.
