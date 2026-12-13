# TFTGG 독립 검토 결과

2026-12-09 · 검토 대상은 누적 경기 적재, 서버의 권한·저장 계약, 덱 편집·저장·공유·이전 릴리스 처리다. 발견한 인증·적재·브라우저 인증 분리 문제는 수정됐으며, 아래에서 직접 실행한 근거와 주 에이전트의 통합 검증 보고를 구분한다. 설치 프로그램과 공개 서비스의 출시 승인은 이 결과에 포함되지 않는다.

검토자는 Electron 런타임을 구현한 내부 에이전트다. 다른 담당자가 작성한 서버·적재·프런트 코드를 독립적으로 반증했으며, Electron 자체 테스트는 구현자 검증으로 표시한다. 사람, Riot, 앱 플랫폼의 참여나 승인을 뜻하지 않는다.

## 수정한 적재 문제

| 문제 | 수정 결과 | 검증 근거 |
| --- | --- | --- |
| 누적 파일 전체를 한 번 보내 1,001경기 또는 서버 요청 크기에서 계속 실패함 | 기본 100경기·2MiB 목표로 나누고, 2MiB를 넘는 단일 경기는 서버의 8MiB 한도 안에서 별도 전송한다. | 독립 합성 실행에서 500경기·9,212,978바이트를 5배치로 처리했다. 최대 배치 1,842,686바이트, 전송·삽입 500건이었다. 1,001건 분할과 단일 대형 경기 회귀도 통과했다. |
| 한 경기의 본문 충돌 때문에 같은 배치의 새 경기까지 계속 롤백됨 | `SNAPSHOT_CONFLICT`를 이분 분할해 단일 경기까지 좁히고 해당 fingerprint를 격리한다. 다른 경기는 계속 적재한다. 서버의 기존 본문을 덮어쓰지 않는다. | 충돌 1건과 정상 경기의 혼합·다음 실행의 격리 건 제외 회귀가 통과했다. |
| 모든 409를 격리해 일시적 DB 락 충돌까지 영구 누락함 | 실제 본문 불일치에만 `SNAPSHOT_CONFLICT`를 사용한다. 일반 `CONFLICT`는 격리하지 않고 다음 실행의 재처리 대상으로 남긴다. | 수정 전 합성 실행은 서버 회복 뒤에도 전송 0건이었다. 수정 후 일시적 409 복구 회귀가 통과했다. 서버의 구분 코드와 최종 JAR 반영은 주 에이전트가 확인했다. |
| 프록시가 HTML 413을 반환하면 JSON 파싱 오류가 HTTP 상태를 잃음 | JSON이 아닌 응답에도 `error.status`를 유지해 분할 처리로 전달한다. | 실제 `postInternal` 함수 본문에 모의 HTML 413 응답을 주입해 `propagatedStatus=413`, `code=INVALID_RESPONSE`를 확인했다. |

직접 실행한 최종 명령 `node --test tests/api-ingest.test.mjs`는 **5/5 통과**했다. 정상 중복 재전송은 서버의 멱등 처리에 맡기며, 충돌 격리는 원본 삭제나 자동 수정과 다르다.

## 수정한 서버 경계

내부 인증이 raw URI의 문자열 접두사에 의존하면 Spring의 실제 경로 매핑과 다른 결과가 나왔다. 설치된 Spring 7.0.11의 `PathPattern`으로 `/api/%69nternal/catalog`와 `/api;v=1/internal/catalog`를 직접 실행했을 때 내부 컨트롤러 패턴은 일치했지만 기존 raw 접두사 판정은 거짓이었다. 서버는 실제 `HandlerMethod`의 `@InternalIngest`를 확인하도록 바뀌었다. [Spring 요청 매핑](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html)

요청 크기는 `Content-Length`만으로 제한할 수 없었다. 길이가 알려지지 않으면 Servlet API가 -1을 반환하며, Tomcat의 `maxPostSize`도 일반 JSON 본문 제한이 아니다. 서버에 실제 읽은 바이트를 세는 8MiB 필터가 추가됐다. [Servlet 요청 길이](https://jakarta.ee/specifications/servlet/6.1/apidocs/jakarta.servlet/jakarta/servlet/ServletRequest.html), [Tomcat HTTP 설정](https://tomcat.apache.org/tomcat-11.0-doc/config/http.html)

주 에이전트는 최종 PostgreSQL 17.12 및 V2 스키마에서 서버를 실행하고 다음 결과를 보고했다. 이 검토자가 실제 PostgreSQL이나 비밀 설정을 직접 열람·실행한 결과로 바꾸어 해석하지 않는다.

- Java 및 H2 검증 12건 통과.
- 실제 API의 공유 회수·원본 삭제 후 공유 종료·인코딩된 내부 경로 보호 통과.
- chunked 8MiB 초과 요청의 413 응답과 이후 health 정상 응답 확인.

## 수정한 덱 편집 계약

| 문제 | 수정 결과와 확인 범위 |
| --- | --- |
| 브라우저 개발 어댑터에서 서버 주소 변경 중 이전 작업공간 토큰이 새 서버로 전달됨 | 요청 시작 시 주소를 한 번 고정하고 세션 생성·최종 요청 모두 같은 주소를 사용한다. 실제 `api.ts`를 모의 fetch로 실행해 새 서버로 이전 토큰이 전달되지 않음을 재확인했다. Electron main은 처음부터 같은 경계를 지켰다. |
| 160자 인스턴스 ID와 자체 내보내기 JSON을 가져오기가 거부함 | 서버와 ID 160자·메모 10,000자·128개 인스턴스·기물당 16개 아이템 및 2MiB 한도를 맞췄다. 독립 실행에서 1,181,776바이트의 최대 범위 합성 덱이 내보내기·가져오기 후 완전히 일치했다. |
| 이전 릴리스 JSON을 현재 카탈로그로 먼저 검증함 | 구조 파싱 후 해당 `releaseId`의 카탈로그를 조회하고 검증한다. 저장·공유 덱과 정적 공략 창도 릴리스별 카탈로그를 사용한다. 오류는 입력을 유지한 채 처리한다. |
| 늦게 끝난 덱 조회가 더 나중의 선택을 덮어쓸 수 있음 | GET 시작 전에 요청 번호를 발급하고 카탈로그 조회·적용까지 같은 번호를 확인한다. 소스에서 수정 경계를 확인했으며, 지연 응답의 실제 브라우저 재현은 주 에이전트의 통합 검증 범위다. |
| 삭제 응답이 삭제 중 새로 입력한 덱까지 비울 수 있음 | 삭제 중 다른 저장·덱 열기·설정 변경을 제한하고, 응답 시 편집 내용의 signature가 같을 때만 비운다. 바뀐 입력은 새 덱으로 유지한다. 소스 대조로 확인했다. |
| 원본 삭제 뒤에도 공유된 메모가 계속 공개됨 | 공유 전에 메모를 포함한 공개 범위를 확인하며, 소유자의 전체 공유 회수와 원본 삭제가 공유본을 종료한다. 공유 결과·삭제 확인 문구도 이 동작에 맞췄다. 실제 API 회수 검증은 주 에이전트가 보고했다. |

직접 실행한 `node --test apps/desktop/src/tests/model.test.mjs`는 **6/6 통과**했다. 모델 테스트는 실제 창의 키보드·포커스·화면 비교를 대신하지 않는다. 초기 검토 시점 주 에이전트의 UI 통합 검증은 7건 중 6건 통과였으며, 모달의 Shift+Tab 포커스 문제를 수정 중이었다. 후속 상태는 아래 새 UI 검토에 기록한다.

## Electron 구현자 검증

`node --test apps/desktop/electron/tests/runtime.test.cjs`는 **16/16 통과**했고 `main.cjs` 문법 검사도 통과했다. 고정된 공개·작업공간 API 경로, 릴리스별 조회, 인증된 공유 회수, 내부·세션 경로 차단, 최상위 프레임 IPC 검증, 주소별 토큰 분리, 암호화 미지원 시 평문 파일 미생성, 로컬 콘텐츠 경계를 확인했다.

설치 입력은 `apps/desktop`의 `dist/**`, `electron/**`, `package.json`과 정상 런타임 의존성으로 제한했다. NSIS의 `customInstallMode`는 현재 사용자 설치를 고정하고 관리자 권한 요청·자동 시작 등록·기본 상주를 추가하지 않는다. 개발 전용 `--test-user-data-dir`는 정확한 절대 경로 하나만 받으며 packaged 앱은 무시한다.

이 검증은 실제 설치·제거·서명·배포 검증과 구분한다. 현재 업데이트 주소와 서명은 미설정이며 자동 다운로드·강제 설치를 실행하지 않는다. 정적 공략의 항상 위 창은 인게임 오버레이나 게임 자동 인식이 아니다. [Electron 보안](https://www.electronjs.org/docs/latest/tutorial/security), [NSIS v26](https://www.electron.build/v26/docs/nsis/), [자동 업데이트 v26](https://www.electron.build/v26/docs/features/auto-update/)

## 남은 운영 한계와 검증

- Windows 설치 프로그램의 실제 생성·내용 검사·설치·실행·제거와 `tar` 8.1.5 override의 빌드 호환성은 주 에이전트가 검증 중이다. 로컬 unsigned 시제품을 공개 출시나 경고 없는 설치로 표시하지 않는다.
- 안전한 OS 저장소를 사용할 수 없으면 작업공간 토큰은 메모리에만 남는다. 앱을 종료하면 이전 비공개 덱 편집권을 복구한다고 약속할 수 없으므로 JSON 내보내기와 실제 설정 안내를 확인해야 한다.
- 개발 DB의 애플리케이션 계정은 초기화용 PostgreSQL 슈퍼유저를 함께 사용한다. `.local` 비밀 파일의 실제 ACL·OneDrive 동기화 여부·백업 복원은 이 검토에서 열람하거나 검증하지 않았다. 공개 운영에서는 권한·비밀 보관·백업 복원을 별도로 정해야 한다.
- 충돌 fingerprint는 수동 비교·해결 대상이다. 동일 API 주소의 DB를 초기화하거나 복원한 뒤 격리 기록을 어떻게 다시 처리할지, 여러 worker가 동시에 기록을 갱신하는 운영 정책은 별도 검증이 필요하다. 8MiB를 넘는 단일 경기는 원본을 보존하고 중단하므로 운영자 조치가 필요하다.
- 여러 버전·언어 worker의 현재 카탈로그 활성화·되돌림 정책, 익명 작업공간 발급 남용 제한·보존·복구, 미저장 편집의 앱 종료 후 복구는 공개 서비스 준비 검증에 남긴다. 현재 세트·관측 표본·사용자 작성 덱을 지원한다는 사실만으로 전체 이용자를 대표하는 메타 통계나 실제 게임 효과 계산을 보장하지 않는다.
- native GUI helper는 주 에이전트 환경에서 복구 후에도 실패했다. Playwright 및 Electron 자동 검증, 수동 사용자 확인, 실제 TFT·DPI·다중 모니터 검증은 서로 다른 근거로 기록해야 한다.

## 검토한 코드와 기준

직접 읽은 주요 코드는 `scripts/setup-local-db.ps1`, `scripts/start-api.ps1`, `scripts/sync-api-data.mjs`, `scripts/data-worker.mjs`, `src/collection/api-ingest.mjs`, 해당 적재 회귀 테스트, `services/api`의 컨트롤러·DTO·서비스·저장소·예외 처리·설정·SQL·통합 테스트, `apps/desktop/src`의 모델·API 어댑터·App·보드·기물 편집·목록·모달 및 모델 테스트다. `.env.local`, `.local` 실제 설정, `.data` 데이터·격리 파일, 실제 인증 정보는 읽지 않았다. 테스트는 합성 fixture와 mock 응답을 사용했다.

기준으로 `~/.codex/AGENTS.md`, `product-engineering/SKILL.md`, `references/product-feature-workflow.md`, `references/technology-selection.md`, `references/research/master-prompt.md`, `references/research/adoption.md`와 이 저장소의 [API 계약](api-contract.md), [Windows 서비스 계획](windows-service-plan.md)을 직접 읽었다. 위 초기 검토의 역할은 도메인·데이터·통합 실패의 반증이며, 아래에 추가한 시각 검토와 근거를 구분한다.

## 새 UI의 독립 시각 검토

2026-12-09 · 사용자의 미감·반응형 재수정 요청에 맞춰 공통 AGENTS와 `project-ui-quality/SKILL.md`, `project-fit-workflow.md`, `live-product-library.md`, 선별 Linear 상세, 세계 확장·게임 플레이북·연구 foundations, `product-engineering/references/research/master-prompt.md`를 직접 다시 읽었다. 최신 `design.md`와 `.stitch/DESIGN.md`의 차콜 계층·역할별 한글 타입·보드와 라이브러리의 거리·실제 계약 보존 기준을 적용했다.

OP.GG 공식 게시 home/builder/guide의 `.local/references/opgg-published-*.png` 3개, Stitch의 `team-builder.png/.html` 및 `team-builder-mobile.png/.html`, 이전 builder/explore 360·1440 캡처를 직접 열어 비교했다. OP.GG는 공식 게시 UI 이미지(S)이며 현재 설치 앱의 동작·모바일·게임 오버레이 검증으로 확대하지 않았다. Linear는 공식 개편 본문을 다시 읽었으나 정상 픽셀 화면을 확보하지 못해 새 시각 채택의 근거로 사용하지 않았다. 별도 Gemini CLI의 독립 검토 결과는 없으며 Stitch의 지정 모델 생성과 구분한다.

최종 제공된 `.local/ui-checks/desktop-initial.png`, `explore-390.png`, `builder-1440.png`, `builder-390.png`, `builder-768.png`를 모두 `view_image`로 직접 확인했다. 이 범위에서 새 차단급 구도·겹침·한글 줄바꿈 문제는 발견하지 않았다. PC 1440에서는 보드와 기물 목록 첫 행이 900px 높이 안에 함께 나타나며, 390 탐색에서는 첫 조합의 기물·표본·지표·행동이 844px 높이에 들어온다. 390 빌더는 기물 선택을 보드 바로 위에 두고 덱 도구·메모를 접어 상시 조작을 줄였으며, 768에서는 7×4 보드가 화면 안에 들어온다. 반복된 큰 빈 안내·세로 기물 목록보다 첫 작업의 시선과 거리가 개선돼 이 구도는 수용한다.

전체 시각 완료와는 다음 확인을 구분한다.

- fullPage 캡처 아래쪽 일부 기물 이미지 빈칸은 lazy loading일 수 있다. 실제로 해당 위치까지 스크롤한 뒤 이미지 로드·실패 대체와 목록 끝 접근을 확인해야 한다.
- 선택한 기물의 긴 장비명, 저장·오류·빈 결과·공유 읽기 전용 상태와 펼친 덱 도구는 이 5개 정상/빈 빌더 캡처만으로 판단하지 않았다. 현재 360px 직접 캡처, 200% 확대, 실제 폰트 로드·fallback도 추가 확인 범위다.
- 주 에이전트는 모달 검색·Shift+Tab·Escape 포커스 복귀 1건 통과, Node 77건 통과를 보고했다. 브라우저 통합 검증의 공유 회수 1건은 모달 닫힘과 비동기 완료 사이의 테스트 동기화를 확인 중이다. 설치 프로그램 실제 빌드와 내용 검사는 별도 진행 중이며 이 시각 검토의 통과로 대신하지 않는다.

생성물의 가짜 게임 아트·고정 세트/별/장비/준비 영역 제한, 근거 없는 역할·아이템 추천과 `로컬 초안에 저장됨` 문구, 중복 모바일 탐색, 잘린 보드·툴바, 페이지 overflow 숨김은 채택 대상에서 제외했다. 실제 API 데이터·동적 코스트·원래 덱 모델·저장·공유 회수 계약을 기준으로 삼았다. 이번 최종 검토에서는 소스·CSS·빌드 산출물을 변경하지 않았다.

## 책임 담당의 후속 검증

위 독립 검토 이후 책임 담당이 브라우저7/7·실제 Electron1/1·Node77/77 통과를 확인했다. 공유 회수 검사는 실제 완료 알림 뒤404를 확인하도록 동기화했으며, 정상/오류/읽기 전용/저장/설정/기물·장비 채움,94기물 목록 끝·실제 스크롤 이미지 로드·폰트 및fallback·200% compositor 캡처도 별도 확인했다. NSIS 빌드·패키지 검사와 같은 Windows 사용자의 분리 경로 설치·실행·제거가 통과했다. 이 후속 실행을 독립 검토자의 직접 실행으로 바꾸어 표시하지 않는다. 최신 결과와 남은 공개 출시 제한은 verification.md가 기준이다.

## TFT 실행 감지·고정 공략 2차 독립 검토

2026-12-10 · 이번 역할은 다른 담당자가 추가한 `auto-guide.cjs`, `client-status.cjs`, 설정·토큰·초안 저장소, main/preload 브리지와 `GamePreparation.tsx`·`ClientPresence.tsx`의 읽기 전용 반증이다. 공통 AGENTS·제품 스킬/workflow/master prompt와 관련 UI 절은 이번 요청에 앞서 직접 재열람했다. 이번 확인은 소스·격리 합성 실행이며 실제 TFT 실행·게임 코드 호환·Windows 포커스·새 화면의 픽셀 검증으로 확대하지 않는다.

직접 실행한 `node --test --test-reporter=spec apps/desktop/electron/tests/runtime.test.cjs apps/desktop/electron/tests/companion.test.cjs`는 **30/30 통과**했다. 손상 v2 인증 파일은 새 세션 요청 없이 보존되고, 서버별 인증 복구·초안 손상 보호·preload의 필수 origin 전달도 확인했다. TFT 전용 두 이름과 League 프로세스를 구분하며 실제 경기·보유 정보는 확인했다고 표시하지 않는다. 기본 비활성·최초 관측 baseline·unknown에서 재무장하지 않기·연속 두 번 미감지 뒤 재무장·비활성 후 늦은 결과 폐기를 소스와 합성 검증으로 대조했다.

추가 메모리 전용 실행에서 pin 입력과 load 반환값을 나중에 변경해도 보관된 덱·메모·장비가 바뀌지 않았고, 원본 코드의 대소문자·기호가 보존됐다. guide의 공개 API 조회는 main의 새 서버 B가 아닌 고정 record의 서버 A를 사용했다. 자동 창의 소스는 `showInactive()`를 사용하고, 수동으로 연 창은 자동 갱신으로 덮어쓰지 않는다. 게임 내 실제 포커스·전체화면 가시성은 미확인이다.

새 차단급 P1은 확인하지 못했지만 아래 P2는 발견 시점의 남은 수용 기준이다.

- monitor가 미감지를 캐시한 직후 TFT가 시작되고 사용자가 pin/opt-in하면, 이전 캐시를 baseline으로 삼아 이미 실행 중인 클라이언트에도 다음 poll에서 한 번 열릴 수 있었다. 모의 시각 0초 미감지→1초 arm 이전 TFT 실행→6초 조회에서 열기 1회를 직접 재현했다. 새 target을 설정할 때 신선한 최초 조회가 필요하다.
- `GamePreparation.toggleDetection`은 캐시한 API 주소도 설정에 재전송한다. 오래된 모달의 체크박스가 현재 서버 주소를 과거 값으로 되돌리지 않도록 부분 설정을 사용하거나 예상 origin을 검증해야 한다.
- 팀 코드는 사용자가 입력한 문자열의 보관·수동 복사 기능이다. 현재 19.x에서의 유효성이나 선택 덱과의 일치를 검증한 결과가 아니다. 코드 생성·자동 입력과 구별하는 문구는 지켰으나 이 검증 한계도 화면에서 명시하는 편이 정확하다.

이 절 외의 소스·CSS·빌드·설치 산출물은 변경하지 않았고 실제 프로필·비밀값·수집 데이터는 열람하지 않았다. 공개 출시·Riot 승인 또는 실제 게임 연동 완료 판정은 포함하지 않는다.
