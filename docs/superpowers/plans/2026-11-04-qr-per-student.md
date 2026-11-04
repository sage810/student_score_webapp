# 학생 점수 조회 QR — 학년 단위·학생별 생성/마감·QR 전용 화면 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 교사가 과목·학년만 골라 학년 전체 학생 표에서 체크한 학생의 QR을 생성·마감·인쇄하고, 학생은 QR로 열었을 때 자기 점수만 보고 조회 폼으로 갈 수 없게 한다.

**Architecture:** Google Apps Script 웹앱. 서버 `Code.gs`의 QR 함수 셋을 "학년 + 고른 학생 목록" 단위로 교체하되 "QR코드" 시트 구조는 그대로 둔다. 교사 화면 `teacher.html` 8번 섹션을 체크박스 표로 바꾸고, 학생 화면 `index.html`은 `?qr=` 로 열렸을 때 `body.qr-mode` 클래스 하나로 뒤로가기·폼을 숨긴다. 서버 로직은 `ensureSheets_`를 거치지 않는 내부 함수(`qrStudents_`, `issueQr_`, `closeQr_`)로 분리해 Node에서 가짜 시트로 테스트한다.

**Tech Stack:** Apps Script V8 (ES5 스타일 유지), 단일 HTML 파일 + 인라인 JS, cdnjs `qrcode-generator`, Node 24 `node:test` (서버 로직 테스트, 새로 추가).

**Spec:** `docs/superpowers/specs/2026-11-04-qr-per-student-design.md`

## Global Constraints

- "QR코드" 시트 구조 불변: `토큰 | 과목ID | 학년 | 반 | 번호 | 이름 | 발급일시 | 상태`, 상태 값 `열림` / `마감`.
- 토큰 생성(`Utilities.getUuid().replace(/-/g,'').slice(0,20)`), 발급일시 형식(`yyyy-MM-dd HH:mm`), `LockService.getScriptLock(); waitLock(10000)` 패턴은 기존 코드 그대로.
- 과목 이름이 같은 인스턴스가 여럿이면 반마다 `resolveSubjectInstance_(subjects, subject, grade, cls)` 로 고르고 그 `id`를 과목ID로 쓴다.
- 교사 화면 표에는 QR 그림을 그리지 않는다. QR SVG는 인쇄 때만(`qrCardHtml`).
- 인쇄는 기존 폼텍 QR-3990 흐름(`.notice-page` 28칸, `.qr-cell`, `#noticePrintArea`, `showPrintGuide`) 재사용.
- 학생 화면 마감 문구: `이 QR 코드는 마감되었어요. 선생님께 문의해주세요.` (서버·목업 동일).
- 로컬 목업(`createMockRun`, index.html 목업)은 새 API와 같은 서명·반환 모양.
- 코드 스타일: `var`, `function`, 한국어 주석, 기존 파일의 주석 밀도에 맞춤.

## Review Focus

1. 같은 이름의 과목 인스턴스가 한 학년의 다른 반에 각각 연결된 경우 → 반마다 다른 과목ID로 발급돼야 한다. (Task 1 테스트 `같은 이름 과목이 둘이면 반마다 과목ID가 다르다`)
2. 명단에서 지워진 학생·중복된 pick·과목에 연결 안 된 반의 pick → 무시하고 오류 없이 처리. (Task 1 테스트 `명단·과목에 없는 pick과 중복 pick은 무시한다`)
3. 한 학생에 `열림` 행이 둘인 옛 데이터 → 목록엔 마지막 열림 행 하나, 마감은 둘 다. (Task 1 테스트 `열림 행이 둘이면 마지막 것을 보여주고 마감은 모두 바꾼다`)
4. 학년에 명단은 있지만 그 과목에 연결된 반이 없을 때 → 빈 표 대신 안내 문장. (Task 2 수동 확인 3)
5. `index.html?qr=` (빈 토큰) → 평소 조회 폼, `?qr=없는토큰` → 안내만·폼 없음. (Task 4 수동 확인)

---

## 파일 구조

| 파일 | 역할 / 바뀌는 곳 |
|---|---|
| `Code.gs` | 29–30행 머리 주석, 632–727행 QR 블록 교체. 새 내부 함수 `qrStudents_`, `qrListResult_`, `issueQr_`, `closeQr_` + 공개 함수 `getQrList`, `issueQrCodes`, `closeQrCodes` |
| `tests/fake-sheets.js` (신규) | `SpreadsheetApp` 대용 가짜 시트: `makeSs({시트명: 2차원 배열})` |
| `tests/qr.test.js` (신규) | `node:test` 로 `Code.gs`를 `vm` 에 올려 내부 함수 검증 |
| `teacher.html` | CSS 664–691행, 8번 섹션 마크업 1243–1285행, 목업 1470–1479·1674–1697행, `refreshFromSheet` 2040·2054–2057행, JS 4023–4181행 |
| `index.html` | 358행 부제, 450행 목업 문구, 841–870행 QR 모드, CSS 한 줄 |
| `PROJECT_MAP.md` | 23·25·26행의 QR 설명 |
| `.gitignore` (신규) | `.superpowers/` |

---

### Task 1: 서버 — 학년 단위 QR 목록·학생별 생성/마감

**Files:**
- Modify: `Code.gs:29-30`, `Code.gs:632-727`
- Create: `tests/fake-sheets.js`, `tests/qr.test.js`, `.gitignore`
- Modify: `PROJECT_MAP.md:23`

**Interfaces:**
- Consumes: 기존 `qrRows_(ss)`, `resolveSubjectInstance_(subjects, name, grade, cls)`, `hasClass_(s, grade, cls)`, `getSubjects_(ss)`, `verifyPassword_`, `ensureSheets_`, 상수 `QR_SHEET/QR_HEADER/QR_OPEN/QR_CLOSED`.
- Produces (교사 화면이 부름):
  - `getQrList(password, subject, grade)` → `{ subject, grade:String, url:String, students:[{ cls:String, number:String, name:String, status:'열림'|'마감'|'없음', issuedAt:String, token:String }] }`
  - `issueQrCodes(password, subject, grade, picks)` — `picks:[{cls, number}]` → 위 결과 + `created:Number`
  - `closeQrCodes(password, subject, grade, picks)` → 위 결과 + `closed:Number`
  - 내부: `qrStudents_(ss, subjects, subject, grade)` → `students` 배열, `qrListResult_(ss, subjects, subject, grade)` → 공개 반환 모양, `issueQr_(ss, subjects, subject, grade, picks)` → created, `closeQr_(ss, subjects, subject, grade, picks)` → closed.
  - 없어지는 함수: `getQrStatus`, `qrMatches_`, `qrStatus_`.

- [ ] **Step 1: 가짜 시트 작성 — `tests/fake-sheets.js`**

`module.exports = { makeSs, loadCodeGs }`.
- `makeSs(sheets)`: `sheets = { '명단': [[...헤더], ...행], 'QR코드': [...] }`. 반환 객체는 `getSheetByName(name)` 만 있으면 된다. 시트 객체: `getLastRow()` (행 수), `getRange(row, col, numRows, numCols)` → `{ getValues(), setValues(values) }` (1-based, 배열 복사·덮어쓰기), 그리고 테스트가 결과를 보도록 `rows` (원본 2차원 배열)를 노출.
- `loadCodeGs(sandbox)`: `vm.createContext` 에 `SpreadsheetApp:{getActiveSpreadsheet(){ return sandbox.ss; }}`, `Utilities:{ getUuid(){ return 'uuid-' + (++n) + '-xxxxxxxxxxxxxxxxxxxx'; }, formatDate(){ return '2026-11-04 10:00'; } }`, `Session:{ getScriptTimeZone(){ return 'Asia/Seoul'; } }`, `ScriptApp:{ getService(){ return { getUrl(){ return 'https://script.test/exec'; } }; } }`, `LockService:{ getScriptLock(){ return { waitLock(){}, releaseLock(){} }; } }` 를 넣고 `Code.gs` 전체를 `vm.runInContext` 로 올린 뒤 컨텍스트를 돌려준다 (함수 선언이 컨텍스트 속성이 된다).

- [ ] **Step 2: 실패하는 테스트 작성 — `tests/qr.test.js`**

공통 fixture:
```js
var SUBJECTS = [
  { name:'기술·가정', id:'s1', declaredTotal:100, classPairs:[{grade:'1',cls:'1'},{grade:'1',cls:'2'}] },
  { name:'정보',     id:'s2', declaredTotal:100, classPairs:[{grade:'1',cls:'1'}] }
];
function fixture(){ return makeSs({
  '명단': [['학년','반','번호','이름'], [1,1,1,'홍길동'], [1,1,2,'김민준'], [1,2,1,'최지우'], [1,3,1,'박도윤'], [2,1,1,'강서준']],
  'QR코드': [['토큰','과목ID','학년','반','번호','이름','발급일시','상태'],
    ['tokA','s1',1,1,1,'홍길동','2026-10-28 09:12','열림'],
    ['tokB','s1',1,1,2,'김민준','2026-10-20 08:00','마감'],
    ['tokC','s2',1,1,1,'홍길동','2026-10-28 09:12','열림']]
}); }
```
테스트 (각각 `test('…', …)`):
1. `qrStudents_: 학년에서 과목을 듣는 반의 학생만, 반·번호 순, 상태·토큰` — `qrStudents_(ss, SUBJECTS, '기술·가정', '1')` 가 `[{cls:'1',number:'1',name:'홍길동',status:'열림',issuedAt:'2026-10-28 09:12',token:'tokA'}, {cls:'1',number:'2',name:'김민준',status:'마감',issuedAt:'2026-10-20 08:00',token:''}, {cls:'2',number:'1',name:'최지우',status:'없음',issuedAt:'',token:''}]` 와 `deepStrictEqual`. (3반·2학년은 빠짐, s2의 tokC는 영향 없음)
2. `qrListResult_: subject·grade·url 을 붙인다` — `{ subject:'기술·가정', grade:'1', url:'https://script.test/exec', students:[...] }` 모양.
3. `issueQr_: 열린 토큰이 없는 학생에게만 새 행` — picks `[{cls:'1',number:'1'},{cls:'1',number:'2'},{cls:'2',number:'1'}]` → 반환 2, QR 시트 행 수 +2, 새 행의 과목ID `'s1'`·상태 `'열림'`·발급일시 `'2026-11-04 10:00'`, 1-1-1 은 여전히 `tokA`.
4. `issueQr_: 명단·과목에 없는 pick과 중복 pick은 무시한다` — picks `[{cls:'3',number:'1'},{cls:'1',number:'9'},{cls:'2',number:'1'},{cls:'2',number:'1'}]` → 반환 1, 행 수 +1.
5. `issueQr_: 같은 이름 과목이 둘이면 반마다 과목ID가 다르다` — subjects `[{name:'정보',id:'a',classPairs:[{grade:'1',cls:'1'}]},{name:'정보',id:'b',classPairs:[{grade:'1',cls:'2'}]}]`, QR 시트 비어 있음, picks 1-1·2-1 → 새 행 과목ID가 각각 `'a'`, `'b'`.
6. `closeQr_: 고른 학생의 열린 행만 마감, 다른 과목은 그대로` — picks `[{cls:'1',number:'1'},{cls:'2',number:'1'}]` → 반환 1, `tokA` 행 상태 `'마감'`, `tokC` 행 `'열림'` 유지, 이후 `qrStudents_` 에서 1-1-1 상태 `'마감'`·issuedAt `'2026-10-28 09:12'`.
7. `열림 행이 둘이면 마지막 것을 보여주고 마감은 모두 바꾼다` — QR 시트에 `['tokA2','s1',1,1,1,'홍길동','2026-10-29 09:00','열림']` 한 행 추가 → `qrStudents_` 1-1-1 token `'tokA2'`; `closeQr_` picks 1-1 → 반환 2, 두 행 모두 `'마감'`.
8. `getStudentResultByQr 마감 문구에 조회 폼 언급이 없다` — `fs.readFileSync('Code.gs')` 에 `'이 QR 코드는 마감되었어요. 선생님께 문의해주세요.'` 가 있고 `'아래에서 학년·반·번호로'` 가 없다.

- [ ] **Step 3: 실패 확인**

Run: `node --test tests/`
Expected: 8개 중 대부분 FAIL (`qrStudents_ is not a function` 등). 로더 자체가 깨지면(`Code.gs` 최상위 문 때문에) 먼저 그것을 고친다.

- [ ] **Step 4: `Code.gs` 632–727행 QR 블록 교체**

- `qrRows_(ss)` 는 그대로. `qrMatches_`, `qrStatus_`, `getQrStatus` 삭제.
- `qrStudents_(ss, subjects, subject, grade)`: 명단 시트를 지금처럼 `getRange(2,1,max(lastRow-1,0),4)` 로 읽어 `String(r[0])===String(grade)` 인 행 중 `resolveSubjectInstance_` 가 있고 `hasClass_(inst, grade, cls)` 인 행만. `Number(cls)` → `Number(number)` 순 정렬. QR 행을 한 번 돌며 키 `inst.id|grade|cls|number` 로 `{ open:마지막 열림 행, closed:마지막 마감 행 }` 을 모은 뒤 상태 결정.
- `qrListResult_(ss, subjects, subject, grade)`: `{ subject: subject, grade: String(grade), url: ScriptApp.getService().getUrl(), students: qrStudents_(...) }`.
- `qrPickSet_(picks)`: `{ 'cls-number': true }` 로 정규화 (문자열화, 중복 제거). `issueQr_`·`closeQr_` 가 같이 쓴다.
- `issueQr_(ss, subjects, subject, grade, picks)`: `qrStudents_` 결과 중 pick 에 있고 `status !== QR_OPEN` 인 학생마다 새 행 `[token, inst.id, grade, cls, number, name, issuedAt, QR_OPEN]` (inst 는 그 반으로 다시 `resolveSubjectInstance_`). 모아서 한 번에 `setValues`. created 반환.
- `closeQr_(ss, subjects, subject, grade, picks)`: `qrRows_` 를 돌며 `String(r[2])===String(grade)`, `r[7]===QR_OPEN`, pick 에 있음, `String(r[1]) === resolveSubjectInstance_(subjects, subject, grade, r[3]).id` 인 행을 `QR_CLOSED` 로. 지금처럼 상태 열 한 번에 `setValues`. closed 반환.
- 공개 함수: `getQrList` = `ensureSheets_` → `verifyPassword_` → `qrListResult_`. `issueQrCodes` / `closeQrCodes` = 검증 → lock → `issueQr_`/`closeQr_` → `Object.assign(qrListResult_(...), { created })` / `{ closed }` → `finally releaseLock`.
- `getStudentResultByQr` 719행 문구만 교체.

- [ ] **Step 5: 테스트 통과 확인**

Run: `node --test tests/`
Expected: 8 pass, 0 fail.

- [ ] **Step 6: 머리 주석·문서·gitignore**

- `Code.gs:29-30`: "반 학생마다 발급한 토큰" → 학년 단위로 고른 학생마다 발급·학생별 마감, 마감된 QR을 찍으면 안내만(조회 폼 없음) 으로 고친다.
- `PROJECT_MAP.md:23` Code.gs 행의 QR 문장: `getQrList(학년 전체 학생별 상태)·issueQrCodes/closeQrCodes(고른 학생만, [{반,번호}])` 로.
- `.gitignore` 신규: `.superpowers/` 한 줄.
- `grep -n "getQrStatus\|qrStatus_\|qrMatches_" Code.gs teacher.html` → `Code.gs` 에서는 0건이어야 한다 (teacher.html 의 호출은 Task 2에서 바뀐다).

- [ ] **Step 7: Commit**

```bash
git add Code.gs tests/ .gitignore PROJECT_MAP.md
git commit -m "학생 점수 조회 QR 서버: 학년 단위 목록·고른 학생만 생성/마감 (getQrList, issueQrCodes, closeQrCodes)"
```

---

### Task 2: 교사 화면 — 목업 API, 8번 섹션 마크업, 학년 전체 표 불러오기

**Files:**
- Modify: `teacher.html:664-691` (CSS), `teacher.html:1243-1285` (마크업), `teacher.html:1470-1479`·`teacher.html:1674-1697` (목업), `teacher.html:4023-4181` (JS)

**Interfaces:**
- Consumes: Task 1 의 `getQrList` 반환 모양; 기존 `selectedQrSubject`, `currentConfig`, `subjectClasses`, `resetQrOutput`, `escapeHtml`, `showToast`, `TEACHER_PW`, 전역 `table/thead/tbody` 스타일, `.table-scroll`, `.picker-row`.
- Produces (Task 3 가 씀):
  - 전역 `var qrList = null;` (마지막 `getQrList` 응답), `var qrChecked = {};` (`'cls-number' → true`)
  - `qrSelection()` → `{ subject, grade }|null`, `sameQrSelection(sel)`, `resetQrOutput()`, `loadQrList()`, `renderQrList()`, `qrKey(stu)` → `stu.cls + '-' + stu.number`
  - 마크업 id: `qrGradeSelect`(유지), `qrStatus`(유지), `qrQuick`, `qrActions`(안에 `qrSelCount`, `issueQrBtn`, `closeQrBtn`, `printQrBtn`), `qrTableWrap`(안에 `<table id="qrTable">`, `thead` 의 `<input type="checkbox" id="qrCheckAll">`, `<tbody id="qrTableBody">`)
  - 행 마크업: `<tr data-key="cls-number"><td><input type="checkbox" class="qr-row-check"></td><td>반</td><td>번호</td><td class="name-cell">이름</td><td><span class="qr-badge open|closed|none">열림|마감|없음</span></td><td class="num-cell">발급일시</td></tr>`
  - 목업: `getQrList(pw, subject, grade)`, `issueQrCodes(pw, subject, grade, picks)`, `closeQrCodes(pw, subject, grade, picks)` — 서버와 같은 반환 모양, `state.qr` 배열 구조 그대로.

- [ ] **Step 1: 목업 교체 (`createMockRun`)**

1470–1479행의 `qrStatus(subject, g, c)` 를 `qrStudents(subject, g)` 로 바꾼다: `Object.keys(state.classRoster)` 중 `g-` 로 시작하는 키마다 `resolveSubjectInstance(subject, g, c)`·`hasClass` 로 거르고, `state.qr` 에서 학생별 마지막 열림/마감을 찾아 Task 1 과 같은 `students` 배열(반·번호 순)을 돌려준다. `qrListResult(subject, g)` = `{ subject, grade:String(g), url:'', students }`.
1674–1697행의 `getQrStatus/issueQrCodes/closeQrCodes` 를 `getQrList(pw,subject,g)`, `issueQrCodes(pw,subject,g,picks)`, `closeQrCodes(pw,subject,g,picks)` 로 교체. issue 는 pick 중 열림이 아닌 학생에게 `token:'mock'+…` 행을 `state.qr` 에 push, close 는 pick 의 열림 행을 전부 `'마감'`. 반환에 `created`/`closed` 포함.

- [ ] **Step 2: 마크업·CSS 교체**

1243–1285행 섹션을 시안대로:
```html
<div class="picker-row">
  <div class="field"> …과목 콤보 그대로… </div>
  <div class="field"><label for="qrGradeSelect">학년</label><select id="qrGradeSelect"><option value="">선택</option></select></div>
</div>
<p class="qr-status" id="qrStatus"></p>
<p class="qr-quick" id="qrQuick" hidden></p>
<div class="qr-actions" id="qrActions" hidden>
  <span class="qr-sel-count" id="qrSelCount">선택 0명</span>
  <button class="btn-secondary" id="issueQrBtn" disabled><span class="btn-label">생성 (0명)</span><span class="spinner" hidden></span></button>
  <button class="btn-secondary qr-close-btn" id="closeQrBtn" disabled>마감 (0명)</button>
  <button class="btn-primary" id="printQrBtn" disabled><span class="btn-label">인쇄 · PDF로 저장 (0명)</span></button>
</div>
<div class="table-scroll" id="qrTableWrap" hidden>
  <table id="qrTable"><thead><tr><th class="qr-th-check"><input type="checkbox" id="qrCheckAll" aria-label="전체 선택"></th><th>반</th><th>번호</th><th>이름</th><th>상태</th><th>발급일시</th></tr></thead><tbody id="qrTableBody"></tbody></table>
</div>
<p class="subject-hint">…(Task 3 Step 5 문구)…</p>
```
반 드롭다운(`qrClassSelect`)과 `makeQrBtn`, `qrPreview` 는 삭제. 카드 설명(1248행)은 `과목·학년을 고르면 학생 목록이 나와요. 체크한 학생의 QR을 만들고, 인쇄하고, 마감할 수 있어요. 마감한 QR은 찍어도 점수가 보이지 않아요.` 홈 카드 설명(2166행 `학생마다 QR을 만들어 나눠주면 찍어서 점수를 봐요.`)은 반 언급이 없어 그대로 둔다.
CSS 664–676행(`.qr-preview`, `.qr-card*`)을 지우고 `.qr-quick`(작은 글씨, 링크는 `button.qr-quick-btn` 로 밑줄 보라색), `.qr-actions`(flex, gap 8px, `#qrSelCount` 는 `margin-right:auto` 굵게), `.qr-badge.open/.closed/.none`(시안 색: 초록/회색/주황 톤), `.qr-th-check` 너비 36px, `.qr-close-btn`(빨간 테두리·글자) 를 넣는다. `.qr-cell*` 인쇄 CSS(677–691행)는 그대로.

- [ ] **Step 3: JS — 선택 → 목록 불러오기 → 표 그리기 (4023–4181행 교체)**

- `onQrSubjectChange()`: 학년만 채운다 (`byGrade` 계산은 그대로). `gSel.onchange = function(){ resetQrOutput(); loadQrList(); }`.
- `qrSelection()`: `selectedQrSubject && grade ? { subject, grade } : null`.
- `resetQrOutput()`: `qrList = null; qrChecked = {};` `qrQuick/qrActions/qrTableWrap` hidden, `qrTableBody` 비움, `qrStatus` 비움.
- `loadQrList()`: `gs.withSuccessHandler(function(res){ if (sameQrSelection(sel)){ qrList = res; renderQrList(); } }).withFailureHandler(function(){ qrStatus.textContent = 'QR 목록을 불러오지 못했어요.'; }).getQrList(TEACHER_PW, sel.subject, sel.grade)`.
- `renderQrList()`: 학생 0명이면 `qrStatus` = `이 학년에서 이 과목을 듣는 학생이 없어요. "학생 명단 관리"와 "수업 과목 설정"을 확인해주세요.` 하고 나머지 hidden. 아니면 상태 줄 `N학년 · M개 반 · 학생 K명 — 열린 QR a개 · 마감 b개 · 아직 없음 c개`, 행 마크업(위 Interfaces), `qrTableWrap/qrActions/qrQuick` 표시. 체크박스 `checked = !!qrChecked[key]`. (빠른 선택 링크·버튼 숫자 갱신은 Task 3.)
- 아래 기존 `renderQrStatus/loadQrStatus/renderQrPreview/makeQrBtn 핸들러/closeQrBtn 핸들러` 는 지운다. `setQrBtnBusy`, `qrLink/qrSvg/qrCardHtml/printQrBtn 핸들러` 는 Task 3 에서 쓰므로 남긴다 (`qrBatch` 참조는 `qrList` 로 바꿔 두고 `res.cls` → `stu.cls`).
- 2040행 `qr: qrSelection(), qrBatch: qrBatch` → `qr: qrSelection()` 만, 2054–2057행 → `if (keep.qr && selectedQrSubject === keep.qr.subject && restoreSelect('qrGradeSelect', keep.qr.grade)) loadQrList();` (체크 복원은 Task 3).

- [ ] **Step 4: 문법 확인**

Run (프로젝트 루트):
`node -e "const h=require('fs').readFileSync('teacher.html','utf8');[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m,i)=>{try{new Function(m[1])}catch(e){console.error('script#'+i,e.message);process.exit(1)}});console.log('syntax ok')"`
Expected: `syntax ok`. 그리고 `grep -n "qrClassSelect\|makeQrBtn\|qrPreview\|getQrStatus\|qrBatch" teacher.html` → 0건.

- [ ] **Step 5: 수동 확인 (로컬 서버 `python -m http.server 8000` 이 떠 있음)**

http://localhost:8000/teacher.html → 비밀번호 `1234` → 사이드바 "학생 점수 조회 QR".
1. 과목 `기술·가정`, 학년 `1학년` 고르면 반 드롭다운 없이 바로 표: 1반 4명 + 2반 2명 = 6행, 반·번호 순, 상태 모두 `없음`, 상태 줄 `1학년 · 2개 반 · 학생 6명 — 열린 QR 0개 · 마감 0개 · 아직 없음 6개`.
2. 과목을 `정보` 로 바꾸면 표가 비워졌다가 다시 뜬다.
3. 학년 드롭다운을 `선택` 으로 돌리면 표·버튼 줄이 숨는다.
4. 브라우저 콘솔에 오류 없음.

- [ ] **Step 6: Commit**

```bash
git add teacher.html
git commit -m "학생 점수 조회 QR 교사 화면: 반 드롭다운 삭제, 과목·학년 고르면 학년 전체 학생 표"
```

---

### Task 3: 교사 화면 — 체크박스 선택, 빠른 선택, 생성·마감·인쇄

**Files:**
- Modify: `teacher.html` (Task 2 가 만든 8번 JS 블록, `refreshFromSheet` 2040·2054행 부근, 힌트 1283행), `PROJECT_MAP.md:26`

**Interfaces:**
- Consumes: Task 2 의 `qrList`, `qrChecked`, `renderQrList`, `loadQrList`, `qrKey`, 마크업 id; Task 1 의 `issueQrCodes`/`closeQrCodes` 반환(`students`, `created`/`closed`); 기존 `qrLink(url, token)`, `qrSvg(text)`, `showPrintGuide(opener)`, `syncAfterSave()`, `setQrBtnBusy(btn, busy, label)`.
- Produces: `qrCheckedStudents()` → 체크한 학생 배열, `updateQrActions()`, `qrQuickSelect(mode, cls)` (`mode: 'all'|'open'|'needs'|'cls'|'none'`), `qrCardHtml(res, stu, cls)` (학생별 `stu.cls` 사용).

- [ ] **Step 1: 체크 상태와 버튼 줄**

- 행 체크박스 `change` (tbody 에 위임): `qrChecked[key] = checked` (false 면 `delete`), `updateQrActions()`.
- `#qrCheckAll` `change`: 표의 모든 행을 같은 값으로.
- `qrCheckedStudents()`: `qrList.students.filter(function(s){ return qrChecked[qrKey(s)]; })`.
- `updateQrActions()`: `sel = qrCheckedStudents()`, `toIssue = sel.filter(status !== '열림').length`, `toClose = sel.filter(status === '열림').length`, `toPrint = toClose`. `qrSelCount` = `선택 N명`, 버튼 라벨 `생성 (n명)` / `마감 (n명)` / `인쇄 · PDF로 저장 (n명)`, 각 n 이 0 이면 `disabled`. `qrCheckAll.checked = 전부 체크`, `indeterminate = 일부`.
- `renderQrList()` 끝에서 `qrChecked` 에서 목록에 없는 키를 지우고 `updateQrActions()`.

- [ ] **Step 2: 빠른 선택**

`renderQrList()` 가 `#qrQuick` 에 `빠른 선택: ` + 버튼들(`<button type="button" class="qr-quick-btn" data-mode="all">전체</button>`, `open` 열린 QR만, `needs` 없음·마감만, 반마다 `data-mode="cls" data-cls="n"` → `n반`, `none` 선택 해제) 을 그린다. 클릭 → `qrQuickSelect(mode, cls)`: `qrChecked = {}` 로 비운 뒤 해당 학생만 채우고 (`none` 은 비운 채로) 표의 체크박스를 다시 맞추고 `updateQrActions()`.

- [ ] **Step 3: 생성·마감**

- `#issueQrBtn` click: `picks = qrCheckedStudents().filter(status !== '열림').map({cls, number})`; `setQrBtnBusy(btn, true)` → `gs.issueQrCodes(TEACHER_PW, sel.subject, sel.grade, picks)` → 성공: `setQrBtnBusy(btn,false,'생성 (…)')`(라벨은 `updateQrActions` 가 다시 씀), `sameQrSelection(sel)` 이면 `qrList = res; renderQrList();` (체크 유지), `res.created > 0` 이면 `syncAfterSave()`, 토스트 `QR n개를 만들었어요.` (n = `res.created`); 실패: 토스트 `QR을 만들지 못했어요. 다시 시도해주세요.`
- `#closeQrBtn` click: `picks = 열림인 체크 학생`; `confirm('체크한 학생 ' + n + '명의 열린 QR을 마감할까요?\n마감하면 그 QR을 찍어도 점수가 보이지 않아요.')` → `gs.closeQrCodes(...)` → 성공: 같은 갱신, `res.closed > 0` 이면 `syncAfterSave()`, 토스트 `QR n개를 마감했어요.`; 실패: `마감하지 못했어요. 다시 시도해주세요.` 호출 중에는 버튼 `disabled`.

- [ ] **Step 4: 인쇄**

`qrCardHtml(res, stu, cls)` 의 `res.cls` 를 `stu.cls` 로. `#printQrBtn` click: `list = qrCheckedStudents().filter(status === '열림')`; 비면 return; 28명마다 `.notice-page` 한 장, 빈 칸은 `<div class="qr-cell blank"></div>`; `#noticePrintArea` 에 넣고 `showPrintGuide(this)`. `typeof qrcode === 'undefined'` 면 토스트 `QR 라이브러리를 불러오지 못했어요. 인터넷 연결을 확인해주세요.`

- [ ] **Step 5: 시트 동기화 복원·문구**

- `refreshFromSheet`: `keep.qr = (function(){ var s = qrSelection(); return s ? { subject:s.subject, grade:s.grade, checked:Object.keys(qrChecked) } : null; })()`. 복원: `restoreSelect('qrGradeSelect', keep.qr.grade)` 가 참이면 `qrChecked = {}` 에 `keep.qr.checked` 를 다시 넣고 `loadQrList()` (`loadQrList` 는 `qrChecked` 를 건드리지 않는다).
- 힌트(1283행): `체크한 학생의 열린 QR만 폼텍 QR-3990 라벨지(A4 28칸)에 한 칸씩 나와요. 라벨 위치가 맞으려면 배율은 100%(기본값)로 두세요. 인쇄 창에서 "PDF로 저장"을 고르면 파일로도 남길 수 있어요.<br>"생성"은 QR이 없거나 마감된 학생에게만 새 QR을 만들어요. 열린 QR은 그대로 두니, QR을 잃어버린 학생은 마감한 뒤 다시 생성하세요.`
- `PROJECT_MAP.md:26` teacher.html 행의 8번 설명을 새 흐름(과목·학년 → 학년 전체 표 + 체크박스, 생성/마감/인쇄는 체크한 학생만, 빠른 선택)으로.

- [ ] **Step 6: 문법 확인**

Task 2 Step 4 의 node 명령 → `syntax ok`.

- [ ] **Step 7: 수동 확인**

http://localhost:8000/teacher.html → `1234` → 8번, `기술·가정` · `1학년`.
1. "전체" → `선택 6명`, `생성 (6명)` 활성, `마감 (0명)`·`인쇄 (0명)` 비활성. 생성 클릭 → 토스트 `QR 6개를 만들었어요.`, 6행 모두 `열림` + 발급일시, 체크 유지, 이제 `생성 (0명)` 비활성·`마감 (6명)`·`인쇄 (6명)` 활성.
2. "선택 해제" → 모두 해제. "1반" → 1반 4명만 체크. 마감 → 확인창 → 토스트 `QR 4개를 마감했어요.`, 1반 4행 `마감`, 상태 줄 `열린 QR 2개 · 마감 4개 · 아직 없음 0개`.
3. "없음·마감만" → 1반 4명 체크 → 생성 → 4행 다시 `열림`, 발급일시 새 값. 1-1-1 만 체크 → 인쇄 → 안내 창 → 인쇄 미리보기에 라벨 한 칸만 (QR + `기술·가정` + `1학년 1반 1번` + `홍길동`).
4. "열린 QR만" → 6명 체크 → 인쇄 → 미리보기 6칸, 1반·2반 반 번호가 칸마다 맞음.
5. 머리글 체크박스로 전체 체크/해제, 일부만 체크하면 머리글이 indeterminate.
6. 콘솔 오류 없음.

- [ ] **Step 8: Commit**

```bash
git add teacher.html PROJECT_MAP.md
git commit -m "학생 점수 조회 QR 교사 화면: 체크한 학생만 생성·마감·인쇄, 빠른 선택"
```

---

### Task 4: 학생 화면 — QR 모드에서 조회 폼으로 못 가게

**Files:**
- Modify: `index.html:55-56` 부근 CSS, `index.html:358`, `index.html:450`, `index.html:841-870`, `PROJECT_MAP.md:25`

**Interfaces:**
- Consumes: 기존 `readQrToken(cb)`, `openByQr(token)`, `showQrNotice(msg, isError)`, `refreshOnReturn`, `#backBtn`, `#loginForm`, `#qrNotice`, `.brand-sub`.
- Produces: `body.qr-mode` 클래스 (CSS 로 `#backBtn`, `#loginForm`, `.brand-sub` 숨김).

- [ ] **Step 1: CSS·마크업**

CSS 에 한 줄: `body.qr-mode #backBtn, body.qr-mode #loginForm, body.qr-mode .brand-sub{ display:none; }` (`.screen` 규칙 근처). 마크업은 그대로 (id 추가 불필요).

- [ ] **Step 2: JS**

- 870행 `readQrToken(function(token){ if (token) openByQr(token); });` → `if (token){ document.body.classList.add('qr-mode'); openByQr(token); }`.
- 841–843행 주석에 "QR 모드에서는 조회 폼·뒤로 가기를 숨겨 다른 학생 점수로 못 가게 한다" 를 덧붙인다.
- `refreshOnReturn` 의 QR 분기(828–831행)는 그대로 (`showQrNotice` 가 `goTo(screenLogin)` 해도 폼은 CSS 로 숨겨짐).
- 450행 목업 문구 → `'이 QR 코드는 마감되었어요. 선생님께 문의해주세요.'`.

- [ ] **Step 3: 문법 확인**

`node -e "const h=require('fs').readFileSync('index.html','utf8');[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m,i)=>{try{new Function(m[1])}catch(e){console.error('script#'+i,e.message);process.exit(1)}});console.log('syntax ok')"` → `syntax ok`.
`grep -n "아래에서 학년·반·번호로" index.html Code.gs` → 0건.

- [ ] **Step 4: 수동 확인**

1. http://localhost:8000/index.html?qr=demo → 홍길동 기술·가정 점수 화면, `← 다시 조회` 버튼 없음.
2. http://localhost:8000/index.html?qr=closed → `이 QR 코드는 마감되었어요. 선생님께 문의해주세요.` 안내만, 학년·반·번호 드롭다운·조회하기 버튼·부제 없음.
3. http://localhost:8000/index.html?qr=nope → `QR 코드를 찾을 수 없어요…` 안내만, 폼 없음.
4. http://localhost:8000/index.html?qr= (빈 값) 과 http://localhost:8000/index.html → 평소 조회 폼 그대로, 부제 보임.
5. 1번 화면에서 다른 탭 갔다 돌아와도 폼이 나타나지 않음.

- [ ] **Step 5: 문서·Commit**

`PROJECT_MAP.md:25` index.html 행: "마감된 토큰이면 안내만 하고 평소 조회 화면을 그대로 씀" → "QR 로 열면(qr-mode) 뒤로 가기·조회 폼을 숨겨 그 학생의 그 과목 점수만 보이고, 마감·오류면 안내만 보임".

```bash
git add index.html PROJECT_MAP.md
git commit -m "학생 화면: QR로 열면 조회 폼·뒤로 가기를 숨겨 다른 학생 점수로 못 가게"
```
