# 학생 점수 조회 속도·실패 개선 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 학생이 학년·반·번호를 고르고 "조회하기"를 누른 뒤 결과가 뜰 때까지의 시간을 줄이고, 반 전체가 한꺼번에 조회할 때 실패하지 않게 한다.

**Architecture:** Google Apps Script 웹앱("나로 실행", 누구나 접근). 서버는 학생 조회 때 시트 점검(`ensureSheets_`)을 건너뛰고, 반 단위로 읽은 시트 내용을 `CacheService`에 60초 담아 같은 반 학생들이 나눠 쓴다. 교사가 앱에서 저장하거나 시트를 직접 고치면(`onEdit`) 캐시 세대를 바꿔 바로 새 값이 보이게 한다. 학생 화면은 명단과 배포 주소를 페이지에 실어 받아 서버 호출을 3번에서 1번으로 줄이고, 일시적인 실패는 한 번 자동으로 다시 시도한다.

**Tech Stack:** Apps Script V8 (ES5 스타일 유지: `var`, `function`), `CacheService.getScriptCache()`, `HtmlService.createTemplateFromFile`, 단일 HTML + 인라인 JS, Node `node:test` + `tests/fake-sheets.js`.

**Spec:** 별도 설계서 없음. 아래 "조사 결과"가 근거다.

## 조사 결과 (2026-12-03)

- 실측(가짜 시트 3학년×8반×30명, 3과목, `count-calls.js`): `getStudentResult` 1번 = 시트 서비스 호출 **43번**(그중 19번이 `ensureSheets_`의 시트 존재·옛 형식 점검), 페이지 열 때 `getRosterOptions` **25번** + `getWebAppUrl` 1번. Apps Script에서 시트 읽기는 호출마다 서버 왕복이라 이 횟수가 곧 대기 시간.
- 학생 한 명이 페이지를 열고 조회하면 서버 실행이 `doGet` + `getRosterOptions` + `getWebAppUrl` + `getStudentResult` = 4번, 화면을 처음 누를 때(`window` `focus`) `getRosterOptions`가 한 번 더 돈다.
- `appsscript.json` 은 `executeAs: USER_DEPLOYING` → 학생 요청이 전부 배포자 계정으로 실행된다. Apps Script 한도: **동시 실행 사용자당 30개**, 넘으면 "There are too many scripts running simultaneously for this Google user account." → 학생 화면은 "일시적인 오류가 발생했습니다." (한 반 30명이 동시에 열고 조회하면 넘기 쉬움. 실제 실행 기록으로 확인은 아직 못 함)
- 리허설(목업, 응답 3초 가정): 화면을 처음 누른 직후 학년·반·번호를 고르면, 다시 받은 명단이 도착하면서 **고른 값이 모두 지워지고 반·번호 칸이 잠긴다** (`refreshOnReturn`이 요청 시점의 값으로 되돌림).
- 실패 처리: 조회·명단·QR 모두 실패하면 바로 오류 문구만 보이고 다시 시도하지 않는다.

## Global Constraints

- 학생에게 보이는 결과(과목·영역·점수·미실시/예정·총점·문구)는 바뀌지 않는다. 기존 `studentResult_` 결과와 같은 모양·값.
- 캐시 수명 `STUDENT_CACHE_TTL = 60`(초). 세대 키 `'stu:gen'`(수명 21600초). 캐시 값은 100KB를 넘으면 넣지 않고 그냥 계산해서 돌려준다.
- QR 토큰 상태(열림/마감)는 캐시하지 않는다. 마감은 즉시 반영.
- 학생 화면 로컬 미리보기(`python -m http.server` + `createMockRun`)는 계속 동작해야 한다.
- 교사 화면(`teacher.html`)·교사용 서버 함수의 동작은 그대로. 교사 경로는 계속 `ensureSheets_`를 쓴다.
- 코드 스타일: `var`, `function`, 한국어 주석, 기존 주석 밀도.
- 배포는 사용자가 Apps Script 편집기에 코드를 붙여 넣고 "새 버전"으로 배포해야 반영된다.

## Review Focus

1. 교사가 점수를 저장한 직후 학생이 조회 → 새 점수가 보여야 한다. (Task 1 테스트 `세대가 바뀌면 새 값을 읽는다`, `학생 화면에 보이는 값을 바꾸는 저장 함수는 모두 캐시 세대를 바꾼다`)
2. 구글 시트에서 점수를 직접 고친 직후 조회 → 새 점수. (Task 1 테스트 `onEdit 은 캐시 세대를 바꾼다`) 행 삭제·정렬처럼 `onEdit`이 안 도는 변경은 최대 60초 늦게 보일 수 있음(허용).
3. 새로 만든 빈 스프레드시트(시트가 하나도 없음)에서 학생이 먼저 열어도 오류 없이 시트가 만들어져야 한다. (Task 1 테스트 `필요한 시트가 없으면 ensureSheets_ 로 만든다`)
4. 학생 이름에 `</script>` 같은 글자가 들어 있어도 페이지에 실은 명단이 화면을 깨면 안 된다. (Task 2 테스트 `studentBootJson_ 은 < 를 이스케이프한다`)
5. 반 인원이 아주 많아 캐시 한도(100KB)를 넘는 경우 → 캐시 없이 정상 결과. (Task 1 테스트 `캐시에 못 넣어도 결과는 돌려준다`)

---

## 파일 구조

| 파일 | 바뀌는 곳 |
|---|---|
| `Code.gs` | `doGet`(템플릿 + 부트 데이터), 학생용 블록(`getRosterOptions`, `getStudentResult`, `studentResult_`, `getStudentResultByQr`)을 캐시 경유로, 새 함수 `studentSs_`, `studentCache_`, `studentCacheGen_`, `bumpStudentCache_`, `onEdit`, `rosterOptions_`, `classBundle_`, `studentResultFromBundle_`, `studentBootJson_`. 교사 저장 함수 6개에 `bumpStudentCache_()` 한 줄씩 |
| `index.html` | 부트 데이터 `<script type="application/json" id="bootData">`, 명단 새로고침 버그 수정, `focus` 새로고침 제거, 자동 재시도 |
| `tests/fake-sheets.js` | `getDataRange`, 가짜 `CacheService`, 읽기 호출 수 세기 |
| `tests/student.test.js` (신규) | 학생 경로 테스트 |
| `PROJECT_MAP.md` | 학생 조회 캐시·부트 데이터 설명 |

---

### Task 1: 서버 — 학생 조회를 반 단위 캐시로

**Files:**
- Modify: `Code.gs` 학생용 블록(511–634행), `getStudentResultByQr`(752–765행), 교사 저장 함수 `saveTeacherConfig`, `saveSubjects`, `saveDomains`, `saveClassScores`, `saveRosterForClass`, `saveAttendanceForClass`
- Modify: `tests/fake-sheets.js`
- Create: `tests/student.test.js`

**Interfaces:**
- Produces:
  - `studentSs_() -> Spreadsheet` — `설정·과목·영역·명단·QR코드` 시트가 다 있으면 `getActiveSpreadsheet()` 그대로, 하나라도 없으면 `ensureSheets_()`.
  - `studentCache_() -> Cache` (= `CacheService.getScriptCache()`), `studentCacheGen_() -> string`(없으면 새로 만들어 넣음), `bumpStudentCache_() -> void`(새 세대).
  - `onEdit(e)` — 단순 트리거. `bumpStudentCache_()`를 try/catch 로 부름.
  - `rosterOptions_() -> { grades, byGrade, year, semester, subjectNames }` — 캐시 키 `'stu:roster:' + gen`. `getRosterOptions()`는 이것을 돌려준다.
  - `classBundle_(grade, cls) -> { year, semester, students: [[학년,반,번호,이름]...], subjects: [{ name, declaredTotal, domains: [{ name, max, group }], header: [...], rows: [[...그 반 점수 행]] }] }` — 캐시 키 `'stu:class:' + gen + ':' + grade + '-' + cls`, 놓치면 `studentSs_()`로 시트를 읽어 만든다(영역 시트는 한 번만 읽음).
  - `studentResultFromBundle_(bundle, grade, cls, number, name) -> 기존 studentResult_ 결과와 같은 객체`
  - `studentResult_(ss, grade, cls, number, name)` 서명 유지(ss 는 안 씀) → `studentResultFromBundle_(classBundle_(grade, cls), ...)`.
- Consumes: `getCfgMap_`, `getSubjects_`, `hasClass_`, `readScores_`, `isScored_` (기존).

- [ ] **Step 1: `tests/fake-sheets.js` 확장** — `makeSheet`에 `getDataRange()`(전체 범위), `makeSs`에 `reads` 카운터(`getSheetByName`·`getLastRow`·`getValues` 호출마다 +1), `loadCodeGs`에 가짜 `CacheService`(메모리 저장, `put` 값이 100000자를 넘으면 `throw`). 기존 `tests/qr.test.js` 11개가 그대로 통과해야 한다.

- [ ] **Step 2: 실패하는 테스트 작성** — `tests/student.test.js`. 픽스처: 1학년 1반 학생 2명(1번 홍길동, 2번 김민준), 과목 `기술·가정`(id `s1`, 1-1 연결, 총점 100), 영역 `A`(20점), `B`(10점), 점수 시트: 1번 A=18, B 빈칸 / 2번 A 빈칸, B 빈칸.

```js
test('결과 모양과 값이 그대로다', ...)  // 1번: A done 18, B upcoming, total 18, totalMax 20, fullMax 30, doneCount 1, upcomingCount 1, notDoneCount 0
                                       // 2번: A notdone, B upcoming
test('이름이 틀리면 기존 문구', ...)    // error === '이름이 일치하지 않습니다. 학년·반·번호와 이름을 다시 확인해주세요.'
test('없는 번호는 기존 문구', ...)      // error === '해당 학년/반/번호의 학생을 찾을 수 없습니다.'
test('시트가 다 있으면 ensureSheets_ 를 거치지 않는다', ...) // ctx.ensureSheets_ 를 throw 하는 함수로 바꿔도 ok
test('필요한 시트가 없으면 ensureSheets_ 로 만든다', ...)    // 명단 시트를 지운 ss → ensureSheets_ 가 한 번 불림
test('같은 반 두 번째 조회는 시트를 읽지 않는다', ...)       // 두 번째 getStudentResult 동안 ss.reads 증가 0
test('세대가 바뀌면 새 값을 읽는다', ...)    // 점수 시트 값 바꾼 뒤 bumpStudentCache_() → 새 점수
test('onEdit 은 캐시 세대를 바꾼다', ...)     // onEdit({}) 뒤 새 점수
test('캐시에 못 넣어도 결과는 돌려준다', ...) // 가짜 캐시 put 이 항상 throw → ok === true
test('getRosterOptions 두 번째 호출은 시트를 읽지 않는다', ...)
test('학생 화면에 보이는 값을 바꾸는 저장 함수는 모두 캐시 세대를 바꾼다', ...)
  // Code.gs 원문에서 6개 저장 함수 본문마다 'bumpStudentCache_()' 가 있는지
```

- [ ] **Step 3: 실패 확인** — Run: `node --test tests/student.test.js` / Expected: FAIL (`bumpStudentCache_ is not defined` 등)

- [ ] **Step 4: 구현** — 위 Interfaces 대로. `classBundle_`은 캐시 `put`을 try/catch 로 감싼다. 6개 저장 함수는 시트를 쓴 뒤(잠금 안, `return` 전) `bumpStudentCache_()`. `getStudentResultByQr`은 `studentSs_()`로 QR 시트·과목만 바로 읽고 점수는 `studentResult_` 경유.

- [ ] **Step 5: 통과 확인** — Run: `node --test tests/student.test.js tests/qr.test.js` / Expected: 모두 PASS

- [ ] **Step 6: 호출 수 재측정** — Run: `node <scratchpad>/count-calls.js Code.gs` / Expected: `getStudentResult` 2회차 시트 읽기 0번, 1회차 43번보다 크게 적음

- [ ] **Step 7: Commit** — `학생 조회: 시트 점검 생략 + 반 단위 60초 캐시(교사 저장·시트 수정 시 즉시 무효화)`

### Task 2: 서버+화면 — 명단·배포 주소를 페이지에 실어 보내기

**Files:**
- Modify: `Code.gs` `doGet`(42–49행)
- Modify: `index.html` 끝부분 스크립트(804–806행 명단 요청, 875–877행 배포 주소 요청), `<body>` 끝에 부트 데이터 태그
- Test: `tests/student.test.js`

**Interfaces:**
- Consumes: `rosterOptions_()` (Task 1)
- Produces: `studentBootJson_() -> string` — `JSON.stringify({ roster: rosterOptions_(), url: ScriptApp.getService().getUrl() })` 에서 `<` 를 `<` 로 바꾼 문자열, 실패하면 `'null'`. 학생 화면은 `document.getElementById('bootData').textContent` 를 `JSON.parse` 해 쓰고, 실패(로컬 미리보기에선 `<?!= ... ?>` 글자 그대로라 실패)하면 지금처럼 `getRosterOptions`·`getWebAppUrl` 을 부른다.

- [ ] **Step 1: 실패하는 테스트** — `studentBootJson_ 은 < 를 이스케이프한다`(이름 `'</script>홍'` → 결과에 `'</script>'` 없음, `JSON.parse` 하면 이름 복원), `studentBootJson_ 은 명단을 못 읽으면 null`.
- [ ] **Step 2: 실패 확인** — `node --test tests/student.test.js` → FAIL
- [ ] **Step 3: 구현** — `doGet`: 학생 화면이면 `createTemplateFromFile('index')`, `t.bootJson = studentBootJson_()`, `.evaluate()` 뒤 기존 `setTitle`·`setXFrameOptionsMode`. 교사 화면은 그대로 `createHtmlOutputFromFile`. `index.html`: `<script type="application/json" id="bootData"><?!= bootJson ?></script>`.
- [ ] **Step 4: 통과 확인** — 테스트 PASS, 로컬 미리보기에서 콘솔 오류 없이 명단이 뜸(목업 경로).
- [ ] **Step 5: Commit** — `학생 화면: 명단·배포 주소를 페이지에 실어 보내 서버 호출 3번 → 1번`

### Task 3: 화면 — 새로고침이 고른 값을 지우는 버그 + 자동 재시도

**Files:**
- Modify: `index.html` `refreshOnReturn`(808–840행), 조회 제출(656–673행), `openByQr`(860–871행), 명단 요청

**Interfaces:**
- Produces: `callServer(fnName, args, onSuccess, onFinalFailure)` — 실패하면 1.5~3초(무작위) 뒤 한 번 더 부르고, 두 번째도 실패하면 `onFinalFailure`. 재시도 중엔 버튼 글자 `다시 시도 중...`.

- [ ] **Step 1: 리허설로 버그 재현 확인** — Playwright 로 목업 지연 3초, `refreshOnReturn` 직후 1-1-2 선택 → 응답 뒤 값이 비는 것 확인(조사 때 재현됨).
- [ ] **Step 2: 구현** — `refreshOnReturn`: 응답이 왔을 때의 학년·반·번호를 읽어 복원(요청 때 값 아님), `window` `focus` 리스너 제거(`visibilitychange`만). 조회·QR·명단 요청을 `callServer` 로.
- [ ] **Step 3: 리허설로 확인** — (1) Step 1 시나리오에서 고른 값 유지 (2) 목업 `getStudentResult` 첫 호출만 실패시키면 자동 재시도로 결과 화면 (3) 두 번 다 실패하면 기존 오류 문구 (4) 화면을 눌러도(`focus`) 명단 요청이 늘지 않음.
- [ ] **Step 4: Commit** — `학생 화면: 명단 새로고침이 고른 값을 지우던 문제, 일시 오류 자동 재시도`

### Task 4: 마무리 — 지도 문서·운영 리허설 안내

- [ ] **Step 1:** `PROJECT_MAP.md` Code.gs·index.html 줄에 캐시·부트 데이터·재시도 설명.
- [ ] **Step 2:** 전체 테스트, 호출 수 전후 비교표.
- [ ] **Step 3:** 사용자 안내 — Apps Script 편집기에 `Code.gs`·`index.html` 붙여 넣기 → 배포 관리 → 새 버전. 운영 리허설: (1) 휴대폰으로 조회 시간 재기 (2) 교사 화면에서 점수 저장 직후 학생 조회에 반영 (3) 시트에서 직접 고친 뒤 반영 (4) 실행 기록(Executions)에서 `getStudentResult` 소요 시간·실패 확인.
- [ ] **Step 4: Commit** — `지도 문서: 학생 조회 캐시`
