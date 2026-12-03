/**
 * 수행평가 조회/관리 웹앱 — Google Sheets 기반 백엔드
 *
 * 한 명의 교사가 한 학기에 여러 과목(최대 5개)을 맡을 수 있다는 전제로,
 * 영역·점수는 과목별로, 학생 명단은 과목과 상관없이 학급(학년·반)별로 관리한다.
 * 어떤 과목에 어떤 학급이 속하는지는 "과목" 시트의 학년반목록이 정하고, 그 학급의 학생이 자동으로 그 과목의 화면에 연결된다.
 *
 * 시트 → 화면 방향: 교사 화면은 열려 있는 동안 30초마다 getDataVersion(시트별 지문)을 확인해서, 시트에서 직접 고친 내용도
 * 자동으로 다시 불러온다. 저장 안 한 입력이 있으면 배너로 알리고, getSheetSnapshot 으로 바뀐 시트의 값을 받아 "어느 행의 어느 칸이
 * 전 → 후로 바뀌었는지" 보여준 뒤 반영할지 묻는다. 학생 화면은 탭으로 돌아올 때 다시 조회한다. 트리거·추가 권한 없음.
 *
 * 시트 구성 (없으면 ensureSheets_ 가 자동 생성 + 데모 데이터 채움):
 *   설정  : A열 키 / B열 값  (연도, 학기, 비밀번호, 1학년반수, 2학년반수, 3학년반수)
 *          "비밀번호"는 교사 관리 화면(?page=teacher) 접속 시 입력해야 하는 값 — 시트에서 직접 바꾸면 됨
 *          "N학년반수"는 그 학년의 반이 몇 반까지 있는지(매년 바뀔 수 있음) — 시트에서 숫자만 바꾸면 반영됨
 *   과목  : 과목명 | 총점 | 학년반목록 | ID  (2행부터, 최대 5개 과목. "총점"은 영역 배점 합과 별개로 선언하는 만점 — 100점이 아닐 수도 있음.
 *          "학년반목록"은 이 과목을 반 전체가 듣는 학년-반 조합을 "학년-반" 형식으로 세미콜론(;)으로 이어붙인 문자열. 예: "1-1;1-2;2-3"
 *          "ID"는 화면에 안 보이는 내부 식별자 — 같은 이름의 과목을 학년별로 여러 개 만들어도(예: "기술·가정"을 1학년용/2학년용 각각) 영역이 안 섞이게 해줌)
 *   (예전에 "이 과목을 수강하는 학생 추가하기"로 만든 출석명단_과목명 시트는 더 이상 읽지 않음 — 과목은 반 전체 단위로만 연결. 시트는 지우지 않고 그대로 둠)
 *   영역메모 : 과목ID | 학년 | 반 | 영역명 | 메모  — 응시·결시 관리의 "영역별 메모"(반마다 따로)
 *          (예전 이름은 "진행상태" — 그 이름의 시트가 있으면 처음 열 때 "영역메모"로 이름만 바뀌고 메모는 그대로 남음)
 *   영역  : 과목ID | 영역명 | 배점 | 그룹 | 급간  (급간 = 1~10, 비우면 점수 입력표에서 드롭다운 없이 숫자로 직접 입력. 그룹이 같으면 화면에서 한 묶음으로 표시. "과목명"이 아니라 "과목ID" 기준이라 이름이 같은 과목끼리도 안 섞임)
 *          영역 상태(완료/이번 수행/예정)는 없앴다. 학생 화면의 미실시/예정은 점수로 판단함(반에서 누군가 점수가 있으면 미실시, 아무도 없으면 예정).
 *          예전 시트의 "상태" 열(급간 앞)은 처음 열 때 지워지고 급간이 그 자리로 당겨짐
 *   명단  : 학년 | 반 | 번호 | 이름  — 학급별 학생 (과목 열 없음). 수업 과목 설정에서 그 학년·반을 추가한 과목의 응시·결시 관리, 반별 점수 입력 표, 결시자 수행안내에 자동 연결됨 (교사 화면의 "학생 명단 관리"에서도 편집 가능)
 *   점수_과목명 : 과목명 | 학년 | 반 | 번호 | 이름 | <영역1> | <영역2> | ... | 합계  ("합계"는 맨 오른쪽 열, 영역 점수의 SUM 수식 — 결시·빈 칸은 합에서 빠짐. 영역이 추가되어도 합계 열 앞에 끼워져 항상 맨 오른쪽에 있음. 영역 이름을 "합계"로 짓지 말 것)  (과목명이 다르면 시트도 다름 — 예: "점수_기술·가정". 없으면 처음 저장할 때 자동으로 만들어지고, 예전 통합 "점수" 시트에 그 과목 기록이 있으면 자동으로 옮겨 옴. 시트 이름에 못 쓰는 글자 : \ / ? * [ ] 는 _ 로 바뀜. 빈 칸 = 미실시, "결시" = 응시·결시 관리에서 결시로 표시한 항목 — 총점 계산은 미실시와 동일하게 취급. 예전에 저장된 "결시:날짜" 형식도 결시로 인식하며, 저장하면 "결시"로 정리됨)
 *   (점수_과목명·결시명단_과목명 시트는 저장할 때마다 학년 → 반 → 번호 오름차순으로 정렬됨. 반·번호는 숫자로 비교해서 2반이 10반보다 앞)
 *   결시명단_과목명 : 영역 | 학년 | 반 | 번호 | 이름  — 그 과목에서 결시로 체크된 학생 목록 (과목마다 별도 시트. 응시·결시 관리에서 저장할 때마다 그 반·그 영역들 범위 안에서 다시 채워짐)
 *   QR코드 : 토큰 | 과목ID | 학년 | 반 | 번호 | 이름 | 발급일시 | 상태  — 교사 화면 "학생 점수 조회 QR"에서 학년 단위로 고른 학생마다 발급·학생별로 마감하는 토큰.
 *          학생이 QR(<배포 주소>?qr=토큰)을 찍으면 상태가 "열림"일 때만 그 과목의 점수를 보여주고, "마감"이면 안내만 함(조회 폼은 없음). 마감한 뒤 다시 생성하면 새 토큰이 추가됨
 */

var MAX_SUBJECTS = 5;
var ABSENT_MARKER = '결시';

function isAbsentValue_(raw) {
  return raw === ABSENT_MARKER || String(raw).indexOf(ABSENT_MARKER + ':') === 0;
}

function doGet(e) {
  var page = e && e.parameter && e.parameter.page;
  if (page === 'teacher') {
    return HtmlService.createHtmlOutputFromFile('teacher')
      .setTitle('수행평가 관리')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  // 학생 화면: 학년·반·번호 목록과 배포 주소를 페이지에 실어 보내, 페이지를 연 뒤 서버를 두 번 더 부르지 않게 한다
  var t = HtmlService.createTemplateFromFile('index');
  t.bootJson = studentBootJson_();
  return t.evaluate()
    .setTitle('수행평가 조회')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// 학생 화면에 실을 { roster: getRosterOptions(), url: 배포 주소 } JSON. <script> 안에 그대로 들어가므로 < 는 < 로 바꾼다.
// 못 만들면 'null' → 학생 화면이 예전처럼 서버에 따로 묻는다.
function studentBootJson_() {
  try {
    return JSON.stringify({ roster: getRosterOptions(), url: ScriptApp.getService().getUrl() }).replace(/</g, '\\u003c');
  } catch (err) {
    return 'null';
  }
}

// 배포 주소를 알려줌 — 학생 화면의 "교사 관리" 탭은 <배포 주소>?page=teacher 로, 교사 비밀번호 화면의 "← 이전"은 <배포 주소>(학생 화면)로 이동
function getWebAppUrl() {
  return ScriptApp.getService().getUrl();
}

function ensureSheets_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var DEMO_SUBJECT = '기술·가정';
  var DEMO_SUBJECT_ID = 'demo-subject-1';

  var cfg = ss.getSheetByName('설정');
  if (!cfg) {
    cfg = ss.insertSheet('설정');
    cfg.getRange('A1:B6').setValues([
      ['연도', 2025],
      ['학기', '2학기'],
      ['비밀번호', '1234'],
      ['1학년반수', 4],
      ['2학년반수', 4],
      ['3학년반수', 4]
    ]);
  }

  var subj = ss.getSheetByName('과목');
  var seedDemoScores = false;
  if (!subj) {
    seedDemoScores = true;
    subj = ss.insertSheet('과목');
    subj.getRange('A1:D1').setValues([SUBJECT_HEADER]);
    subj.getRange('A2:D2').setValues([[DEMO_SUBJECT, 100, '1-1;1-2;2-1;2-2', DEMO_SUBJECT_ID]]);
  } else if (String(subj.getRange(1, 2).getValue()) === '현재영역') {
    // 예전 형식(과목명 | 현재영역 | 총점 | 학년반목록 | ID)에서 "현재영역" 열을 없앤다
    subj.deleteColumn(2);
  }

  var dom = ss.getSheetByName('영역');
  if (!dom) {
    dom = ss.insertSheet('영역');
    dom.getRange(1, 1, 1, DOMAIN_HEADER.length).setValues([DOMAIN_HEADER]);
    dom.getRange('A2:D7').setValues([
      [DEMO_SUBJECT_ID, '청소년의 건강한 식생활 제안하기', 20, ''],
      [DEMO_SUBJECT_ID, '나에게 어울리는 옷 디자인하기', 16, '의복 디자인하기'],
      [DEMO_SUBJECT_ID, '에코 수세미 제작하기', 14, '의복 디자인하기'],
      [DEMO_SUBJECT_ID, '적정기술의 필요성 주장하기', 20, ''],
      [DEMO_SUBJECT_ID, '발명품 계획하기', 14, '기술적 문제 해결 및 발명품 기획 프로젝트'],
      [DEMO_SUBJECT_ID, '발명품 제작하기', 16, '기술적 문제 해결 및 발명품 기획 프로젝트']
    ]);
    applyDomainStepValidation_(dom);
  } else {
    // 영역 상태(완료/이번 수행/예정)를 없앴으므로, 예전 시트의 "상태" 열(E열)은 지운다. 그 뒤의 급간 열이 E열로 당겨진다.
    // 배포 직후 여러 사람이 동시에 열면 두 번 지워 급간 열까지 사라질 수 있으므로, 잠근 뒤 머리글을 다시 확인하고 지운다.
    var isStatusHead = function () { return dom.getMaxColumns() >= 5 && String(dom.getRange(1, 5).getValue()) === '상태'; };
    var hadStatus = false;
    if (isStatusHead()) {
      var lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        hadStatus = isStatusHead();
        if (hadStatus) { dom.deleteColumn(5); SpreadsheetApp.flush(); }
      } finally {
        lock.releaseLock();
      }
    }
    // 급간 열(E열)이 없는 예전 시트에는 머리글만 달아 둔다
    if (dom.getMaxColumns() < 5) dom.insertColumnsAfter(dom.getMaxColumns(), 5 - dom.getMaxColumns());
    var hadStep = String(dom.getRange(1, 5).getValue()) === '급간';
    if (!hadStep) dom.getRange(1, 5).setValue('급간');
    if (hadStatus || !hadStep) applyDomainStepValidation_(dom);
  }

  var roster = ss.getSheetByName('명단');
  if (!roster) {
    roster = ss.insertSheet('명단');
    roster.getRange('A1:D1').setValues([['학년', '반', '번호', '이름']]);
    var names = ['홍길동', '김민준', '이서연', '박도윤', '최지우', '정하은', '강서준', '윤지호',
      '임수아', '한동현', '오예은', '신재훈', '조은우', '배시우', '문가은', '유단비'];
    var rows = [];
    var idx = 0;
    for (var g = 1; g <= 2; g++) {
      for (var c = 1; c <= 2; c++) {
        for (var n = 1; n <= 4; n++) {
          rows.push([g, c, n, names[idx++]]);
        }
      }
    }
    roster.getRange(2, 1, rows.length, 4).setValues(rows);
  } else {
    migrateRosterIfNeeded_(roster);
  }

  // 점수는 과목마다 별도 시트("점수_과목명")에 저장한다. 데모 과목의 점수 시트는 처음 만들 때만 채운다.
  if (seedDemoScores && !ss.getSheetByName(subjectSheetName_('점수', DEMO_SUBJECT)) && roster.getLastRow() > 1) {
    var score = ss.insertSheet(subjectSheetName_('점수', DEMO_SUBJECT));
    var demoDomains = getDomainsForSubject_(ss, DEMO_SUBJECT_ID);
    var header = SCORE_FIXED_HEADER.concat(demoDomains.map(function (d) { return d.name; }), [TOTAL_HEADER]);
    score.getRange(1, 1, 1, header.length).setValues([header]);

    // 데모용 점수: 2=에코 수세미(전원 미채점) / 3=적정기술(절반만 미실시) / 4,5=발명품(전원 예정)
    var rosterData = roster.getRange(2, 1, roster.getLastRow() - 1, 4).getValues();
    var scoreRows = rosterData.map(function (r, i) {
      var vals = demoDomains.map(function (d, di) {
        if (di === 2 || di === 4 || di === 5) return '';
        if (di === 3 && i % 2 === 1) return '';
        return Math.round(d.max * (0.7 + Math.random() * 0.3)); // 만점의 70~100%
      });
      return [DEMO_SUBJECT].concat(r, vals, ['']);
    });
    score.getRange(2, 1, scoreRows.length, header.length).setValues(scoreRows);
    refreshTotalColumn_(score);
  }

  // 영역별 메모 시트 "영역메모". 예전 이름("진행상태")의 시트가 있으면 이름만 바꿔서 메모를 그대로 쓴다.
  var memo = ss.getSheetByName(MEMO_SHEET);
  var legacyMemo = ss.getSheetByName(LEGACY_MEMO_SHEET);
  if (!memo && legacyMemo) {
    legacyMemo.setName(MEMO_SHEET);
    memo = legacyMemo;
  }
  if (!memo) {
    memo = ss.insertSheet(MEMO_SHEET);
    memo.getRange('A1:E1').setValues([MEMO_HEADER]);
  } else {
    // 예전 형식(과목ID | 학년 | 반 | 영역명 | 상태 [| 메모])의 반별 상태 열을 없앤다 (영역 상태는 더 이상 쓰지 않음).
    // 상태만 있고 메모가 없던 행은 더 이상 필요 없으므로 함께 지운다.
    if (String(memo.getRange(1, 5).getValue()) === '상태') {
      memo.deleteColumn(5);
      var pLast = memo.getLastRow();
      var memoRows = pLast > 1 ? memo.getRange(2, 1, pLast - 1, 5).getValues().filter(function (r) { return String(r[4]).trim(); }) : [];
      memo.clear();
      memo.getRange(1, 1, 1, 5).setValues([MEMO_HEADER]);
      if (memoRows.length) memo.getRange(2, 1, memoRows.length, 5).setValues(memoRows);
    }
    if (String(memo.getRange(1, 5).getValue()) !== '메모') memo.getRange(1, 5).setValue('메모');
  }

  // 학생 점수 조회 QR: 발급한 토큰과 상태(열림/마감)
  if (!ss.getSheetByName(QR_SHEET)) {
    ss.insertSheet(QR_SHEET).getRange(1, 1, 1, QR_HEADER.length).setValues([QR_HEADER]);
  }

  return ss;
}

var SUBJECT_HEADER = ['과목명', '총점', '학년반목록', 'ID'];
var DOMAIN_HEADER = ['과목ID', '영역명', '배점', '그룹', '급간'];
var MEMO_SHEET = '영역메모';
var LEGACY_MEMO_SHEET = '진행상태'; // 영역메모 시트의 예전 이름 (반별 상태도 함께 들어 있던 시절)
var MEMO_HEADER = ['과목ID', '학년', '반', '영역명', '메모'];
var QR_SHEET = 'QR코드';
var QR_HEADER = ['토큰', '과목ID', '학년', '반', '번호', '이름', '발급일시', '상태'];
var QR_OPEN = '열림', QR_CLOSED = '마감';

// "영역" 시트 급간 열(E열)에 1~10 드롭다운을 건다 (비워 두면 점수 입력표에서 드롭다운 없이 직접 입력).
var DOMAIN_STEPS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
function applyDomainStepValidation_(dom) {
  if (dom.getMaxRows() < 2 || dom.getMaxColumns() < 5) return;
  var stepRule = SpreadsheetApp.newDataValidation().requireValueInList(DOMAIN_STEPS, true).setAllowInvalid(false).build();
  dom.getRange(2, 5, dom.getMaxRows() - 1, 1).setDataValidation(stepRule);
}

// 예전 형식(과목명 | 학년 | 반 | 번호 | 이름)의 명단 시트를 새 형식(학년 | 반 | 번호 | 이름)으로 바꾼다.
// 같은 학생이 과목별로 여러 줄 있었으면 한 줄로 합친다.
function migrateRosterIfNeeded_(roster) {
  if (String(roster.getRange(1, 1).getValue()) !== '과목명') return;
  var lastRow = roster.getLastRow();
  var old = lastRow > 1 ? roster.getRange(2, 1, lastRow - 1, 5).getValues() : [];
  var seen = {};
  var rows = [];
  old.forEach(function (r) {
    var key = r[1] + '|' + r[2] + '|' + r[3];
    if (seen[key] || r[1] === '' || r[3] === '') return;
    seen[key] = true;
    rows.push([r[1], r[2], r[3], r[4]]);
  });
  roster.clear();
  roster.getRange(1, 1, 1, 4).setValues([['학년', '반', '번호', '이름']]);
  if (rows.length) roster.getRange(2, 1, rows.length, 4).setValues(rows);
}

function getCfgMap_(ss) {
  var cfgSheet = ss.getSheetByName('설정');
  var vals = cfgSheet.getRange(1, 1, cfgSheet.getLastRow(), 2).getValues();
  var cfg = {};
  vals.forEach(function (row) { cfg[row[0]] = row[1]; });
  return cfg;
}

function getClassCounts_(cfg) {
  return {
    1: Number(cfg['1학년반수']) || 4,
    2: Number(cfg['2학년반수']) || 4,
    3: Number(cfg['3학년반수']) || 4
  };
}

function parseClassPairs_(str) {
  return String(str || '').split(';').map(function (s) { return s.trim(); }).filter(Boolean).map(function (pair) {
    var parts = pair.split('-');
    return { grade: parts[0], cls: parts[1] };
  });
}

function serializeClassPairs_(pairs) {
  return (pairs || []).map(function (p) { return p.grade + '-' + p.cls; }).join(';');
}

function getSubjects_(ss) {
  var sheet = ss.getSheetByName('과목');
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var subjects = sheet.getRange(2, 1, lastRow - 1, 4).getValues()
    .filter(function (r) { return r[0]; })
    .map(function (r) {
      return {
        name: String(r[0]), declaredTotal: Number(r[1]) || 0,
        classPairs: parseClassPairs_(r[2]), id: String(r[3] || '')
      };
    });
  return subjects;
}

// 이 과목이 나오는 학급 = 반 전체가 듣는 학급(학년반목록)
function subjectClasses_(s) {
  return s.classPairs;
}

// 그 학급(반 전체)이 이 과목을 듣는지
function hasClass_(s, grade, cls) {
  return s.classPairs.some(function (p) { return String(p.grade) === String(grade) && String(p.cls) === String(cls); });
}

// 이름이 같은 과목이 여러 개 있을 수 있으므로, 이름만으로는 어떤 과목인지 확정할 수 없다.
// 후보가 여럿이면 학년·반이 그 과목의 학급에 들어가는 쪽을 고른다.
function resolveSubjectInstance_(subjects, name, grade, cls) {
  var candidates = subjects.filter(function (s) { return s.name === name; });
  if (candidates.length <= 1) return candidates[0] || null;
  var matched = candidates.filter(function (s) {
    return subjectClasses_(s).some(function (p) { return String(p.grade) === String(grade) && String(p.cls) === String(cls); });
  });
  return matched[0] || candidates[0];
}

// 급간은 1~10의 정수만 인정한다. 그 밖의 값·빈 칸은 0(= 드롭다운 없이 직접 입력).
function cleanStep_(v) {
  var n = Math.round(Number(v));
  return n >= 1 && n <= 10 ? n : 0;
}

function getDomainsForSubject_(ss, subjectId) {
  return domainsOf_(readDomainRows_(ss), subjectId);
}
// "영역" 시트의 데이터 행 전체 (학생 조회는 과목이 여럿이어도 이것을 한 번만 읽는다)
function readDomainRows_(ss) {
  var domSheet = ss.getSheetByName('영역');
  var lastRow = domSheet.getLastRow();
  return lastRow < 2 ? [] : domSheet.getRange(2, 1, lastRow - 1, 5).getValues();
}
function domainsOf_(domainRows, subjectId) {
  return domainRows
    .filter(function (r) { return r[0] === subjectId && r[1]; })
    .map(function (r) {
      return { name: String(r[1]), max: Number(r[2]) || 0, group: String(r[3] || ''), step: cleanStep_(r[4]) };
    });
}

/* ---------- 과목별 시트 (과목명이 다르면 점수·결시명단이 서로 다른 시트에 저장된다) ---------- */

// 학년 → 반 → 번호 순으로 오름차순 정렬한다 (숫자로 비교하므로 2반이 10반보다 앞). 점수·결시명단 시트를 쓸 때마다 적용한다.
function sortByClassOrder_(rows, gradeIdx, clsIdx, numIdx) {
  function cmp(a, b) {
    var na = Number(a), nb = Number(b);
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    return String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0);
  }
  return rows.slice().sort(function (x, y) {
    return cmp(x[gradeIdx], y[gradeIdx]) || cmp(x[clsIdx], y[clsIdx]) || cmp(x[numIdx], y[numIdx]);
  });
}

var SCORE_FIXED_HEADER = ['과목명', '학년', '반', '번호', '이름'];
var ABSENT_HEADER = ['영역', '학년', '반', '번호', '이름'];
var TOTAL_HEADER = '합계';

// 점수 시트 맨 오른쪽의 "합계" 열. 없으면 만든다 (예전에 만든 시트도 다음 저장 때 생김).
function ensureTotalColumn_(sheet) {
  var lastCol = sheet.getLastColumn();
  var header = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  if (header.indexOf(TOTAL_HEADER) === -1) sheet.getRange(1, lastCol + 1).setValue(TOTAL_HEADER);
}

// 합계 = 영역 열(F열~합계 바로 앞 열)의 SUM. "결시"·빈 칸은 글자/빈 칸이라 합에서 빠진다.
// 행을 통째로 다시 쓰면 수식이 값으로 바뀌므로, 점수 시트를 쓴 뒤에는 항상 이 함수로 수식을 다시 채운다.
function refreshTotalColumn_(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return;
  var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var ti = header.indexOf(TOTAL_HEADER);
  var rows = sheet.getLastRow() - 1;
  if (ti < 0 || rows < 1) return;
  var formula = ti > SCORE_FIXED_HEADER.length ? '=SUM(RC' + (SCORE_FIXED_HEADER.length + 1) + ':RC' + ti + ')' : '=0';
  sheet.getRange(2, ti + 1, rows, 1).setFormulaR1C1(formula);
}

// 시트 이름에 못 쓰는 글자(: \ / ? * [ ])는 _ 로 바꾸고, 100자를 넘지 않게 자른다.
function subjectSheetName_(prefix, subject) {
  return (prefix + '_' + String(subject).replace(/[:\\\/\?\*\[\]]/g, '_').trim()).slice(0, 100);
}

function domainNamesOfSubjectName_(ss, subject) {
  var names = [];
  getSubjects_(ss).filter(function (s) { return s.name === subject; }).forEach(function (s) {
    getDomainsForSubject_(ss, s.id).forEach(function (d) { if (names.indexOf(d.name) === -1) names.push(d.name); });
  });
  return names;
}

// 그 과목의 점수 시트("점수_과목명"). 없으면 null, createIfMissing 이면 새로 만든다.
// 예전 통합 "점수" 시트에 그 과목의 기록이 있으면 그 과목 것만 새 시트로 옮겨 온다 (통합 시트는 그대로 남는다).
function getScoreSheet_(ss, subject, createIfMissing) {
  var sheet = ss.getSheetByName(subjectSheetName_('점수', subject));
  if (sheet) return sheet;

  var legacy = ss.getSheetByName('점수');
  var legacyHeader = [];
  var legacyRows = [];
  if (legacy && legacy.getLastRow() > 0) {
    var values = legacy.getDataRange().getValues();
    legacyHeader = values.shift() || [];
    legacyRows = values.filter(function (r) { return String(r[0]) === subject; });
  }
  if (!createIfMissing && legacyRows.length === 0) return null;

  sheet = ss.insertSheet(subjectSheetName_('점수', subject));
  var header = SCORE_FIXED_HEADER.slice();
  var rows = [];
  if (legacyRows.length) {
    var domainNames = domainNamesOfSubjectName_(ss, subject);
    var keep = [];
    for (var i = 5; i < legacyHeader.length; i++) {
      var used = domainNames.indexOf(legacyHeader[i]) !== -1 ||
        legacyRows.some(function (r) { return r[i] !== '' && r[i] !== null && r[i] !== undefined; });
      if (used) keep.push(i);
    }
    keep.forEach(function (i) { header.push(legacyHeader[i]); });
    rows = legacyRows.map(function (r) { return r.slice(0, 5).concat(keep.map(function (i) { return r[i]; }), ['']); });
  }
  header.push(TOTAL_HEADER);
  sheet.getRange(1, 1, 1, header.length).setValues([header]);
  rows = sortByClassOrder_(rows, 1, 2, 3);
  if (rows.length) sheet.getRange(2, 1, rows.length, header.length).setValues(rows);
  refreshTotalColumn_(sheet);
  return sheet;
}

// 점수를 읽기만 할 때 쓴다. 시트가 아직 없으면 빈 표로 본다.
function readScores_(ss, subject) {
  var sheet = getScoreSheet_(ss, subject, false);
  if (!sheet) return { header: SCORE_FIXED_HEADER.slice(), data: [] };
  var values = sheet.getDataRange().getValues();
  var header = values.shift() || SCORE_FIXED_HEADER.slice();
  return { header: header, data: values };
}

function getAbsentSheet_(ss, subject) {
  var name = subjectSheetName_('결시명단', subject);
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, 5).setValues([ABSENT_HEADER]);
  }
  return sheet;
}

// 그 반의 영역별 메모를 { 영역명: 메모 } 로 읽는다.
function readClassMemos_(ss, subjectId, grade, cls) {
  var sheet = ss.getSheetByName(MEMO_SHEET);
  var memos = {};
  var lastRow = sheet.getLastRow();
  if (lastRow < 2 || !subjectId) return memos;
  sheet.getRange(2, 1, lastRow - 1, 5).getValues().forEach(function (r) {
    if (r[0] === subjectId && String(r[1]) === String(grade) && String(r[2]) === String(cls) && r[3] && r[4]) {
      memos[String(r[3])] = String(r[4]);
    }
  });
  return memos;
}

// 이 반(과목ID+학년+반)의 영역별 메모 행을 통째로 새 값으로 바꾼다. 다른 반의 행은 그대로 두고, 빈 메모는 행을 남기지 않는다.
function saveClassMemos_(ss, subjectId, grade, cls, memos) {
  if (!subjectId || !grade || !cls) return;
  memos = memos || {};
  var sheet = ss.getSheetByName(MEMO_SHEET);
  var lastRow = sheet.getLastRow();
  var data = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 5).getValues() : [];
  var others = data.filter(function (r) {
    return !(r[0] === subjectId && String(r[1]) === String(grade) && String(r[2]) === String(cls));
  });
  var newRows = Object.keys(memos)
    .filter(function (name) { return String(memos[name] || '').trim(); })
    .map(function (name) { return [subjectId, grade, cls, name, String(memos[name]).trim()]; });
  var all = others.concat(newRows);
  sheet.clear();
  sheet.getRange(1, 1, 1, 5).setValues([MEMO_HEADER]);
  if (all.length) sheet.getRange(2, 1, all.length, 5).setValues(all);
}

function verifyPassword_(ss, password) {
  var stored = String(getCfgMap_(ss)['비밀번호'] || '');
  return stored !== '' && String(password || '') === stored;
}

function verifyTeacherPassword(password) {
  var ss = ensureSheets_();
  return { ok: verifyPassword_(ss, password) };
}

// 시트 변경 감지 (시트 → 화면 방향). 교사 화면이 30초마다 getDataVersion 을 물어봐서 지문이 달라졌으면
// getSheetSnapshot 으로 바뀐 시트의 값만 받아, 화면이 갖고 있던 사본과 비교해 무엇이 바뀌었는지 보여주고 다시 불러온다.
// 시트에서 직접 고치든(값 수정·행 추가·행 삭제), 다른 교사가 웹앱에서 저장하든 어떤 칸이 바뀌어도 지문이 달라진다.
// 자주 불리므로 ensureSheets_() 를 거치지 않고 읽기만 한다.

// 앱이 쓰는 시트만 본다 (교사가 따로 만든 시트의 =NOW() 같은 수식 때문에 헛 감지되지 않게)
function isAppSheet_(name) {
  return ['설정', '과목', '영역', '명단', MEMO_SHEET, QR_SHEET].indexOf(name) !== -1 ||
    name.indexOf('점수_') === 0 || name.indexOf('결시명단_') === 0;
}
// 시트마다 값과 지문을 한 번에 읽는다. 지문 확인과 스냅샷이 같은 값을 보도록 둘 다 여기서 만든다.
// 날짜 칸은 문자열로 바꾼다 (google.script.run 은 Date 를 돌려줄 수 없다).
function sheetDigests_(ss) {
  return ss.getSheets().filter(function (sh) { return isAppSheet_(sh.getName()); }).map(function (sh) {
    var values = sh.getDataRange().getValues().map(function (row) {
      return row.map(function (v) { return v instanceof Date ? v.toISOString() : v; });
    });
    return { name: sh.getName(), values: values, hash: md5_(JSON.stringify(values)) };
  });
}
function md5_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function versionOf_(digests) {
  var sheets = {};
  digests.forEach(function (d) { sheets[d.name] = d.hash; });
  return { all: md5_(digests.map(function (d) { return d.name + ':' + d.hash; }).join('\n')), sheets: sheets };
}
// { all: 전체 지문, sheets: { 시트명: 지문 } }
function getDataVersion(password) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  return versionOf_(sheetDigests_(ss));
}
// known = 화면이 갖고 있는 사본의 시트별 지문 ({ 시트명: 지문 }, 없으면 전부). 지문이 다른 시트의 값만 돌려준다.
// { version, names: 지금 있는 시트 이름들, values: { 시트명: [[...], ...] } }
function getSheetSnapshot(password, known) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var digests = sheetDigests_(ss);
  var values = {};
  digests.forEach(function (d) { if (!known || known[d.name] !== d.hash) values[d.name] = d.values; });
  return { version: versionOf_(digests), names: digests.map(function (d) { return d.name; }), values: values };
}

var isScored_ = function (v) { return v !== '' && v !== null && v !== undefined && !isNaN(v); };

/* ---------- 학생용 ----------
   학생 조회는 반 전체가 한꺼번에 몰리고, 앱이 "나로 실행"이라 모든 학생 요청이 배포자 계정 하나의 동시 실행(최대 30개)을 나눠 쓴다.
   그래서 실행 한 번이 짧게 끝나도록 시트를 되도록 적게 읽는다.
   - 시트 점검(ensureSheets_)은 필요한 시트가 하나라도 없을 때만 한다 (교사 화면은 늘 점검한다).
   - 학년·반·번호 목록과, 반 단위로 읽은 시트 내용을 스크립트 캐시에 60초 담아 같은 반 학생들이 나눠 쓴다.
   - 교사가 앱에서 저장하거나(저장 함수의 bumpStudentCache_) 시트를 직접 고치면(onEdit) 캐시 "세대"를 바꿔 다음 조회부터 새로 읽는다.
     행 삭제·정렬처럼 onEdit 이 돌지 않는 변경은 늦어도 60초 뒤에 보인다.
   - QR 토큰 상태(열림/마감)는 캐시하지 않는다. 마감은 바로 반영된다. */
var STUDENT_CACHE_TTL = 60;
var STUDENT_GEN_KEY = 'stu:gen';
var STUDENT_GEN_TTL = 21600; // 캐시가 허용하는 최대(6시간). 세대 값이 캐시에서 사라지면 새 세대로 시작하므로 옛 값은 쓰이지 않는다
var STUDENT_SHEETS = ['설정', '과목', '영역', '명단', QR_SHEET];

function studentSs_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var missing = STUDENT_SHEETS.some(function (name) { return !ss.getSheetByName(name); });
  return missing ? ensureSheets_() : ss;
}
function studentCache_() {
  return CacheService.getScriptCache();
}
function studentCacheGen_() {
  var cache = studentCache_();
  var gen = cache.get(STUDENT_GEN_KEY);
  if (!gen) {
    gen = String(Date.now());
    cache.put(STUDENT_GEN_KEY, gen, STUDENT_GEN_TTL);
  }
  return gen;
}
// 학생 조회 캐시를 통째로 버린다(세대만 바꾸면 옛 키는 다시 쓰이지 않고 60초 안에 사라진다). 실패해도 저장을 막지 않는다.
// 시트 쓰기는 실행이 끝날 때까지 밀려 있을 수 있으므로 먼저 flush 한다. 안 그러면 그 틈에 조회한 학생이 저장 전 값을 새 세대로 캐시한다.
function bumpStudentCache_() {
  try { SpreadsheetApp.flush(); } catch (e) {}
  try {
    studentCache_().put(STUDENT_GEN_KEY, String(Date.now()) + Math.random().toString(36).slice(2, 6), STUDENT_GEN_TTL);
  } catch (e) {}
}
// 구글 시트에서 직접 고쳤을 때 도는 단순 트리거(설정 필요 없음). 학생 조회가 고친 값을 바로 보게 한다.
// 이름 끝에 _ 가 없어 브라우저(google.script.run)에서도 부를 수 있으므로, 시트 편집 정보(e.range)가 없으면 아무것도 안 한다.
function onEdit(e) {
  if (!e || !e.range || typeof e.range.getSheet !== 'function') return;
  bumpStudentCache_();
}
// key 로 캐시에서 꺼내고, 없으면 build() 로 만들어 넣는다. 캐시를 못 쓰면(서비스 오류·100KB 초과) 만든 값을 돌려준다.
// 새로 만든 값도 JSON 으로 한 번 거쳐 돌려준다: 날짜 셀 등이 캐시에서 꺼낸 값과 똑같은 모양이 되어 반의 첫 학생과 나머지가 같은 결과를 본다.
function studentCached_(key, build) {
  var fullKey = null;
  try {
    fullKey = 'stu:' + studentCacheGen_() + ':' + key;
    var hit = studentCache_().get(fullKey);
    if (hit) return JSON.parse(hit);
  } catch (e) {
    fullKey = null;
  }
  var json = JSON.stringify(build());
  if (fullKey) {
    try { studentCache_().put(fullKey, json, STUDENT_CACHE_TTL); } catch (e) {}
  }
  return JSON.parse(json);
}

function getRosterOptions() {
  return studentCached_('roster', function () {
    var ss = studentSs_();
    var roster = ss.getSheetByName('명단');
    var data = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 0), 4).getValues();
    var tree = {};
    data.forEach(function (r) {
      var g = String(r[0]), c = String(r[1]), n = String(r[2]);
      if (!g) return;
      tree[g] = tree[g] || {};
      tree[g][c] = tree[g][c] || {};
      tree[g][c][n] = true;
    });
    var grades = Object.keys(tree).sort(function (a, b) { return Number(a) - Number(b); });
    var cfg = getCfgMap_(ss);
    var subjects = getSubjects_(ss);
    var result = {
      grades: grades, byGrade: {},
      year: cfg['연도'], semester: cfg['학기'],
      subjectNames: subjects.map(function (s) { return s.name; })
    };
    grades.forEach(function (g) {
      var classes = Object.keys(tree[g]).sort(function (a, b) { return Number(a) - Number(b); });
      result.byGrade[g] = { classes: classes, byClass: {} };
      classes.forEach(function (c) {
        result.byGrade[g].byClass[c] = Object.keys(tree[g][c]).sort(function (a, b) { return Number(a) - Number(b); });
      });
    });
    return result;
  });
}

// 한 반의 조회에 필요한 시트 내용: { year, semester, students: [[학년,반,번호,이름]...],
//   subjects: [{ name, declaredTotal, domains: [{ name, max, group }], header: [...], rows: [그 반의 점수 행...] }] }
// 같은 반 학생들이 캐시로 나눠 쓴다. 영역 시트는 과목이 여럿이어도 한 번만 읽는다.
function classBundle_(grade, cls) {
  grade = String(grade);
  cls = String(cls);
  return studentCached_('class:' + grade + '-' + cls, function () {
    var ss = studentSs_();
    var roster = ss.getSheetByName('명단');
    var students = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 0), 4).getValues().filter(function (r) {
      return String(r[0]) === grade && String(r[1]) === cls;
    });
    var cfg = getCfgMap_(ss);
    var domainRows = readDomainRows_(ss);
    // "수업 과목 설정"에서 이 반이 연결된 과목이 이 반 학생이 듣는 과목이다.
    var subjects = getSubjects_(ss).filter(function (s) { return hasClass_(s, grade, cls); }).map(function (instance) {
      var scores = readScores_(ss, instance.name); // 과목마다 다른 시트
      return {
        name: instance.name,
        declaredTotal: instance.declaredTotal || 0,
        domains: domainsOf_(domainRows, instance.id).map(function (d) { return { name: d.name, max: d.max, group: d.group }; }),
        header: scores.header,
        rows: scores.data.filter(function (sr) {
          return String(sr[0]) === instance.name && String(sr[1]) === grade && String(sr[2]) === cls;
        })
      };
    });
    return { year: cfg['연도'], semester: cfg['학기'], students: students, subjects: subjects };
  });
}

function getStudentResult(grade, cls, number, name) {
  return studentResult_(grade, cls, number, name);
}
function studentResult_(grade, cls, number, name) {
  var bundle = classBundle_(grade, cls);
  var matches = bundle.students.filter(function (r) { return String(r[2]) === String(number); });
  if (matches.length === 0) {
    return { ok: false, error: '해당 학년/반/번호의 학생을 찾을 수 없습니다.' };
  }
  // 이름은 선택 입력: 비워 두면 학년·반·번호만으로 조회하고, 입력했으면 명단의 이름과 같은지 확인한다.
  var nameMatches = String(name || '').trim() === '' ? matches
    : matches.filter(function (r) { return String(r[3]).trim() === String(name).trim(); });
  if (nameMatches.length === 0) {
    return { ok: false, error: '이름이 일치하지 않습니다. 학년·반·번호와 이름을 다시 확인해주세요.' };
  }
  if (bundle.subjects.length === 0) {
    return { ok: false, error: '이 학생에게 연결된 수업 과목이 아직 없습니다.' };
  }

  var studentName = nameMatches[0][3];
  var subjects = bundle.subjects.map(function (subj) {
    var scoreRow = null;
    for (var j = 0; j < subj.rows.length; j++) {
      if (String(subj.rows[j][3]) === String(number)) {
        scoreRow = subj.rows[j];
        break;
      }
    }

    // 점수가 없는 영역: 같은 반에 점수가 있는 학생이 있으면 "미실시"(반은 이미 했음), 아무도 없으면 "예정"
    var domains = subj.domains.map(function (d) {
      var colIdx = subj.header.indexOf(d.name);
      var raw = (scoreRow && colIdx >= 0) ? scoreRow[colIdx] : '';
      var done = isScored_(raw);
      var state;
      if (done) {
        state = 'done';
      } else {
        var classScored = colIdx >= 0 && subj.rows.some(function (r) { return isScored_(r[colIdx]); });
        state = classScored ? 'notdone' : 'upcoming';
      }
      return { name: d.name, max: d.max, group: d.group, score: done ? Number(raw) : null, done: done, state: state };
    });

    var total = domains.reduce(function (sum, d) { return sum + (d.done ? d.score : 0); }, 0);
    var totalMax = domains.reduce(function (sum, d) { return sum + (d.done ? d.max : 0); }, 0);
    var fullMax = domains.reduce(function (sum, d) { return sum + d.max; }, 0);

    return {
      subject: subj.name,
      domains: domains,
      total: total,
      totalMax: totalMax,
      fullMax: fullMax,
      declaredTotal: subj.declaredTotal,
      doneCount: domains.filter(function (d) { return d.done; }).length,
      notDoneCount: domains.filter(function (d) { return d.state === 'notdone'; }).length,
      upcomingCount: domains.filter(function (d) { return d.state === 'upcoming'; }).length,
      domainCount: domains.length
    };
  });

  return {
    ok: true,
    year: bundle.year,
    semester: bundle.semester,
    grade: grade,
    class: cls,
    number: number,
    name: studentName,
    subjects: subjects
  };
}

/* ---------- 학생 점수 조회 QR ---------- */
// "QR코드" 시트: 토큰 | 과목ID | 학년 | 반 | 번호 | 이름 | 발급일시 | 상태. 학생이 QR을 찍으면 토큰으로 이 시트를 찾아 점수를 보여준다.
function qrRows_(ss) {
  var sheet = ss.getSheetByName(QR_SHEET);
  return sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, QR_HEADER.length).getValues() : [];
}
// 발급일시는 텍스트로 쓰지만 시트가 날짜 셀로 바꿔 저장하므로, Date 로 읽히면 같은 형식의 문자열로 되돌린다.
function qrIssuedAtText_(v) {
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') : String(v);
}
// 그 학년에서 과목을 듣는 반의 학생 전체(반 → 번호 순)와 학생별 QR 상태.
// status: '열림'(마지막 열린 행의 토큰·발급일시) / '마감'(마지막 마감 행의 발급일시, 토큰 없음) / '없음'
function qrStudents_(ss, subjects, subject, grade) {
  var roster = ss.getSheetByName('명단');
  var students = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 0), 4).getValues()
    .filter(function (r) {
      if (String(r[0]) !== String(grade)) return false;
      var inst = resolveSubjectInstance_(subjects, subject, grade, r[1]);
      return !!inst && hasClass_(inst, grade, r[1]);
    })
    .sort(function (a, b) { return Number(a[1]) - Number(b[1]) || Number(a[2]) - Number(b[2]); });
  var byKey = {};
  qrRows_(ss).forEach(function (r) {
    var key = [r[1], r[2], r[3], r[4]].map(String).join('|');
    var e = byKey[key] || (byKey[key] = { open: null, closed: null });
    if (String(r[7]) === QR_OPEN) e.open = r;
    else if (String(r[7]) === QR_CLOSED) e.closed = r;
  });
  return students.map(function (r) {
    var inst = resolveSubjectInstance_(subjects, subject, grade, r[1]);
    var e = byKey[[inst.id, grade, r[1], r[2]].map(String).join('|')] || { open: null, closed: null };
    var row = e.open || e.closed;
    return {
      cls: String(r[1]), number: String(r[2]), name: String(r[3]),
      status: e.open ? QR_OPEN : (e.closed ? QR_CLOSED : '없음'),
      issuedAt: row ? qrIssuedAtText_(row[6]) : '',
      token: e.open ? String(e.open[0]) : ''
    };
  });
}
function qrListResult_(ss, subjects, subject, grade) {
  return {
    subject: subject, grade: String(grade), url: ScriptApp.getService().getUrl(),
    students: qrStudents_(ss, subjects, subject, grade)
  };
}
// picks [{cls, number}] → { 'cls-number': true }
function qrPickSet_(picks) {
  var set = {};
  (picks || []).forEach(function (p) { set[String(p.cls) + '-' + String(p.number)] = true; });
  return set;
}
function getQrList(password, subject, grade) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  return qrListResult_(ss, getSubjects_(ss), subject, grade);
}
// 고른 학생 중 열린 토큰이 없는 학생에게만 새 토큰을 발급한다(열린 학생은 건너뜀). 새로 만든 수를 돌려준다.
function issueQr_(ss, subjects, subject, grade, picks) {
  var pick = qrPickSet_(picks);
  var issuedAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  var newRows = [];
  qrStudents_(ss, subjects, subject, grade).forEach(function (st) {
    if (!pick[st.cls + '-' + st.number] || st.status === QR_OPEN) return;
    var inst = resolveSubjectInstance_(subjects, subject, grade, st.cls);
    var token = Utilities.getUuid().replace(/-/g, '').slice(0, 20);
    newRows.push([token, inst.id, grade, st.cls, st.number, st.name, issuedAt, QR_OPEN]);
  });
  if (newRows.length) {
    var sheet = ss.getSheetByName(QR_SHEET);
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, QR_HEADER.length).setValues(newRows);
  }
  return newRows.length;
}
// 고른 학생의 열린 QR을 모두 마감한다. 마감된 QR을 찍으면 점수가 보이지 않는다. 마감한 행 수를 돌려준다.
function closeQr_(ss, subjects, subject, grade, picks) {
  var pick = qrPickSet_(picks);
  var rows = qrRows_(ss);
  var closed = 0;
  var statusCol = rows.map(function (r) {
    if (String(r[2]) === String(grade) && String(r[7]) === QR_OPEN && pick[String(r[3]) + '-' + String(r[4])]) {
      var inst = resolveSubjectInstance_(subjects, subject, grade, r[3]);
      if (inst && String(r[1]) === inst.id) { closed++; return [QR_CLOSED]; }
    }
    return [r[7]];
  });
  if (rows.length) ss.getSheetByName(QR_SHEET).getRange(2, QR_HEADER.length, rows.length, 1).setValues(statusCol);
  return closed;
}
function issueQrCodes(password, subject, grade, picks) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var subjects = getSubjects_(ss);
    var created = issueQr_(ss, subjects, subject, grade, picks);
    return Object.assign(qrListResult_(ss, subjects, subject, grade), { created: created });
  } finally {
    lock.releaseLock();
  }
}
function closeQrCodes(password, subject, grade, picks) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var subjects = getSubjects_(ss);
    var closed = closeQr_(ss, subjects, subject, grade, picks);
    return Object.assign(qrListResult_(ss, subjects, subject, grade), { closed: closed });
  } finally {
    lock.releaseLock();
  }
}
// 학생이 QR을 찍었을 때: 토큰이 열려 있으면 그 학생의 점수를, QR을 만든 과목만 담아 돌려준다.
function getStudentResultByQr(token) {
  var ss = studentSs_();
  var t = String(token || '').trim();
  var row = t ? qrRows_(ss).filter(function (r) { return String(r[0]) === t; })[0] : null;
  if (!row) return { ok: false, error: 'QR 코드를 찾을 수 없어요. 선생님께 문의해주세요.' };
  if (String(row[7]) !== QR_OPEN) return { ok: false, closed: true, error: '이 QR 코드는 마감되었어요. 선생님께 문의해주세요.' };
  var instance = getSubjects_(ss).filter(function (s) { return s.id === String(row[1]); })[0];
  var res = studentResult_(row[2], row[3], row[4], '');
  if (!res.ok) return res;
  if (instance) res.subjects = res.subjects.filter(function (s) { return s.subject === instance.name; });
  if (!res.subjects.length) return { ok: false, error: '이 QR 코드의 과목이 더 이상 없어요. 선생님께 문의해주세요.' };
  res.qrSubject = instance ? instance.name : '';
  return res;
}

/* ---------- 교사용 ---------- */

function getTeacherConfig(password) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var cfg = getCfgMap_(ss);
  var subjects = getSubjects_(ss).map(function (s) {
    return {
      id: s.id, name: s.name, declaredTotal: s.declaredTotal,
      classPairs: s.classPairs, domains: getDomainsForSubject_(ss, s.id)
    };
  });
  return {
    year: cfg['연도'], semester: cfg['학기'],
    classCounts: getClassCounts_(cfg),
    subjects: subjects,
    sheetUrl: ss.getUrl()
  };
}

function saveTeacherConfig(password, cfg) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var cfgSheet = ss.getSheetByName('설정');
    cfgSheet.getRange(1, 1, 2, 2).setValues([
      ['연도', cfg.year],
      ['학기', cfg.semester]
    ]);
    return { ok: true };
  } finally {
    bumpStudentCache_(); // 학생 조회 캐시를 비워 다음 조회부터 새 값을 읽게 한다
    lock.releaseLock();
  }
}

function saveSubjects(password, subjects) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var clean = subjects
      .map(function (s) {
        return {
          name: String(s.name).trim(),
          declaredTotal: Number(s.declaredTotal) || 0, classPairs: s.classPairs || [],
          id: String(s.id || '').trim() || Utilities.getUuid()
        };
      })
      .filter(function (s) { return s.name; })
      .slice(0, MAX_SUBJECTS);

    var sheet = ss.getSheetByName('과목');
    sheet.clear();
    sheet.getRange(1, 1, 1, 4).setValues([SUBJECT_HEADER]);
    if (clean.length) {
      sheet.getRange(2, 1, clean.length, 4).setValues(clean.map(function (s) {
        return [s.name, s.declaredTotal, serializeClassPairs_(s.classPairs), s.id];
      }));
    }
    return { ok: true };
  } finally {
    bumpStudentCache_(); // 학생 조회 캐시를 비워 다음 조회부터 새 값을 읽게 한다
    lock.releaseLock();
  }
}

// 영역 정의(이름·배점·그룹·급간)를 저장한다.
function saveDomains(password, subjectId, domains) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var clean = domains
      .map(function (d) {
        return { name: String(d.name).trim(), max: Number(d.max) || 0, group: String(d.group || '').trim(), step: cleanStep_(d.step) };
      })
      .filter(function (d) { return d.name; });

    var cols = DOMAIN_HEADER.length;
    var domSheet = ss.getSheetByName('영역');
    var lastRow = domSheet.getLastRow();
    if (domSheet.getMaxColumns() < cols) domSheet.insertColumnsAfter(domSheet.getMaxColumns(), cols - domSheet.getMaxColumns());
    var allRows = lastRow > 1 ? domSheet.getRange(2, 1, lastRow - 1, cols).getValues() : [];
    var otherRows = allRows.filter(function (r) { return r[0] !== subjectId; });
    var newRows = otherRows.concat(clean.map(function (d) { return [subjectId, d.name, d.max, d.group, d.step || '']; }));

    domSheet.clear();
    domSheet.getRange(1, 1, 1, cols).setValues([DOMAIN_HEADER]);
    if (newRows.length) {
      domSheet.getRange(2, 1, newRows.length, cols).setValues(newRows);
    }
    applyDomainStepValidation_(domSheet);

    // 그 과목의 점수 시트에 새로 생긴 영역명 컬럼만 추가한다 (기존 컬럼은 보존).
    var owner = getSubjects_(ss).filter(function (s) { return s.id === subjectId; })[0];
    if (owner) {
      var scoreSheet = getScoreSheet_(ss, owner.name, true);
      ensureTotalColumn_(scoreSheet);
      var scoreLastCol = scoreSheet.getLastColumn();
      var header = scoreLastCol > 0 ? scoreSheet.getRange(1, 1, 1, scoreLastCol).getValues()[0] : SCORE_FIXED_HEADER.slice();
      var missing = clean.map(function (d) { return d.name; }).filter(function (name) { return header.indexOf(name) === -1; });
      if (missing.length) {
        // 새 영역 열은 "합계" 열 앞에 끼워 넣어서 합계가 항상 맨 오른쪽에 있게 한다.
        var totalIdx = header.indexOf(TOTAL_HEADER);
        scoreSheet.insertColumnsBefore(totalIdx + 1, missing.length);
        scoreSheet.getRange(1, totalIdx + 1, 1, missing.length).setValues([missing]);
      }
      refreshTotalColumn_(scoreSheet);
    }
    return { ok: true };
  } finally {
    bumpStudentCache_(); // 학생 조회 캐시를 비워 다음 조회부터 새 값을 읽게 한다
    lock.releaseLock();
  }
}

function getClassScores(password, subject, grade, cls) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var instance = resolveSubjectInstance_(getSubjects_(ss), subject, grade, cls);
  var domains = instance ? getDomainsForSubject_(ss, instance.id) : [];

  var roster = ss.getSheetByName('명단');
  var rosterData = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 0), 4).getValues()
    .filter(function (r) {
      return String(r[0]) === String(grade) && String(r[1]) === String(cls) && (!instance || hasClass_(instance, grade, cls));
    })
    .sort(function (a, b) { return Number(a[2]) - Number(b[2]); });

  var scoresBook = readScores_(ss, subject);
  var scoreData = scoresBook.data;
  var scoreHeader = scoresBook.header;

  var students = rosterData.map(function (r) {
    var num = r[2], name = r[3];
    var scoreRow = scoreData.filter(function (sr) {
      return String(sr[0]) === subject && String(sr[1]) === String(grade) && String(sr[2]) === String(cls) && String(sr[3]) === String(num);
    })[0];
    var scores = {};
    domains.forEach(function (d) {
      var idx = scoreHeader.indexOf(d.name);
      scores[d.name] = (scoreRow && idx >= 0 && scoreRow[idx] !== '') ? scoreRow[idx] : '';
    });
    return { number: num, name: name, scores: scores };
  });

  return { domains: domains, students: students };
}

// 데이터 비교용: 그 과목을 듣는 모든 학급의 영역별 평균과 합계 평균.
// 점수가 입력된 학생만 평균에 넣는다 (빈 칸·결시 제외). 합계는 점수가 하나라도 있는 학생의 영역 점수 합.
function getSubjectAverages(password, subject) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var subjects = getSubjects_(ss);
  var seen = {}, pairs = [];
  subjects.filter(function (s) { return s.name === subject; }).forEach(function (s) {
    subjectClasses_(s).forEach(function (p) {
      var key = p.grade + '-' + p.cls;
      if (!seen[key]) { seen[key] = true; pairs.push(p); }
    });
  });
  pairs.sort(function (a, b) { return (Number(a.grade) - Number(b.grade)) || (Number(a.cls) - Number(b.cls)); });

  var roster = ss.getSheetByName('명단');
  var rosterData = roster.getLastRow() > 1 ? roster.getRange(2, 1, roster.getLastRow() - 1, 4).getValues() : [];
  var book = readScores_(ss, subject);

  var classes = pairs.map(function (p) {
    var instance = resolveSubjectInstance_(subjects, subject, p.grade, p.cls);
    var domains = instance ? getDomainsForSubject_(ss, instance.id) : [];
    var numbers = {};
    rosterData.forEach(function (r) {
      if (String(r[0]) === String(p.grade) && String(r[1]) === String(p.cls) && (!instance || hasClass_(instance, p.grade, p.cls))) {
        numbers[String(r[2])] = true;
      }
    });
    var rows = book.data.filter(function (r) {
      return String(r[0]) === subject && String(r[1]) === String(p.grade) && String(r[2]) === String(p.cls) && numbers[String(r[3])];
    });
    var totals = [];
    var stats = domains.map(function (d) {
      var idx = book.header.indexOf(d.name);
      return { name: d.name, max: d.max, sum: 0, n: 0, idx: idx };
    });
    rows.forEach(function (r) {
      var rowSum = 0, any = false;
      stats.forEach(function (st) {
        if (st.idx < 0) return;
        var raw = r[st.idx];
        if (raw === '' || raw === null || raw === undefined || isAbsentValue_(raw)) return;
        var v = Number(raw);
        if (isNaN(v)) return;
        st.sum += v; st.n++; rowSum += v; any = true;
      });
      if (any) totals.push(rowSum);
    });
    var maxSum = domains.reduce(function (s, d) { return s + d.max; }, 0);
    return {
      grade: String(p.grade), cls: String(p.cls),
      domains: stats.map(function (st) {
        return { name: st.name, max: st.max, n: st.n, avg: st.n ? st.sum / st.n : null };
      }),
      total: {
        max: maxSum, n: totals.length,
        avg: totals.length ? totals.reduce(function (s, v) { return s + v; }, 0) / totals.length : null
      }
    };
  });
  return { classes: classes };
}

function saveClassScores(password, subject, grade, cls, students) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var scoreSheet = getScoreSheet_(ss, subject, true);
    ensureTotalColumn_(scoreSheet);
    var lastRow = scoreSheet.getLastRow();
    var lastCol = scoreSheet.getLastColumn();
    var header = scoreSheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var data = lastRow > 1 ? scoreSheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];

    var rowIndexMap = {};
    data.forEach(function (r, i) { rowIndexMap[r[0] + '-' + r[1] + '-' + r[2] + '-' + r[3]] = i; });

    // 결시로 표시돼 있던 칸에 반별 점수 입력 표에서 직접 점수를 넣으면, 그 학생·영역의 결시를 풀어준 것으로 본다.
    var resolvedAbsences = []; // [{domain, number}]

    students.forEach(function (stu) {
      var key = subject + '-' + grade + '-' + cls + '-' + stu.number;
      var idx = rowIndexMap[key];
      if (idx === undefined) {
        var newRow = new Array(header.length).fill('');
        newRow[0] = subject; newRow[1] = grade; newRow[2] = cls; newRow[3] = stu.number; newRow[4] = stu.name;
        data.push(newRow);
        idx = data.length - 1;
        rowIndexMap[key] = idx;
      }
      var row = data[idx];
      Object.keys(stu.scores).forEach(function (d) {
        var colIdx = header.indexOf(d);
        if (colIdx >= 0) {
          var v = stu.scores[d];
          var wasAbsent = isAbsentValue_(row[colIdx]);
          var isEmpty = (v === '' || v === null || v === undefined);
          row[colIdx] = isEmpty ? '' : Number(v);
          if (wasAbsent && !isEmpty) resolvedAbsences.push({ domain: d, number: stu.number });
        }
      });
    });

    data = sortByClassOrder_(data, 1, 2, 3);
    scoreSheet.getRange(2, 1, data.length, header.length).setValues(data);
    refreshTotalColumn_(scoreSheet);
    if (resolvedAbsences.length) removeResolvedAbsences_(ss, subject, grade, cls, resolvedAbsences);
    return { ok: true, savedAt: new Date().toISOString() };
  } finally {
    bumpStudentCache_(); // 학생 조회 캐시를 비워 다음 조회부터 새 값을 읽게 한다
    lock.releaseLock();
  }
}

// 학생 명단은 과목과 상관없이 학급(학년·반) 단위다.
function getRosterForClass(password, grade, cls) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var roster = ss.getSheetByName('명단');
  var data = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 0), 4).getValues()
    .filter(function (r) { return String(r[0]) === String(grade) && String(r[1]) === String(cls); })
    .map(function (r) { return { number: String(r[2]), name: String(r[3]) }; })
    .sort(function (a, b) { return Number(a.number) - Number(b.number); });
  return { students: data };
}

function saveRosterForClass(password, grade, cls, students) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var clean = students
      .map(function (s) { return { number: String(s.number).trim(), name: String(s.name).trim() }; })
      .filter(function (s) { return s.number && s.name; });

    var roster = ss.getSheetByName('명단');
    var lastRow = roster.getLastRow();
    var data = lastRow > 1 ? roster.getRange(2, 1, lastRow - 1, 4).getValues() : [];
    var others = data.filter(function (r) {
      return !(String(r[0]) === String(grade) && String(r[1]) === String(cls));
    });
    var newRows = others.concat(clean.map(function (s) { return [grade, cls, s.number, s.name]; }));

    roster.clear();
    roster.getRange(1, 1, 1, 4).setValues([['학년', '반', '번호', '이름']]);
    if (newRows.length) {
      roster.getRange(2, 1, newRows.length, 4).setValues(newRows);
    }
    return { ok: true };
  } finally {
    bumpStudentCache_(); // 학생 조회 캐시를 비워 다음 조회부터 새 값을 읽게 한다
    lock.releaseLock();
  }
}

function getAttendanceForClass(password, subject, grade, cls) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var instance = resolveSubjectInstance_(getSubjects_(ss), subject, grade, cls);
  var domains = instance ? getDomainsForSubject_(ss, instance.id) : [];

  var roster = ss.getSheetByName('명단');
  var rosterData = roster.getRange(2, 1, Math.max(roster.getLastRow() - 1, 0), 4).getValues()
    .filter(function (r) {
      return String(r[0]) === String(grade) && String(r[1]) === String(cls) && (!instance || hasClass_(instance, grade, cls));
    })
    .sort(function (a, b) { return Number(a[2]) - Number(b[2]); });

  var scoresBook = readScores_(ss, subject);
  var scoreData = scoresBook.data;
  var scoreHeader = scoresBook.header;

  var students = rosterData.map(function (r) {
    var num = r[2], name = r[3];
    var scoreRow = scoreData.filter(function (sr) {
      return String(sr[0]) === subject && String(sr[1]) === String(grade) && String(sr[2]) === String(cls) && String(sr[3]) === String(num);
    })[0];
    var absent = {}, hasScore = {};
    domains.forEach(function (d) {
      var idx = scoreHeader.indexOf(d.name);
      var raw = (scoreRow && idx >= 0) ? scoreRow[idx] : '';
      var isAbsent = isAbsentValue_(raw);
      absent[d.name] = isAbsent;
      hasScore[d.name] = raw !== '' && !isAbsent;
    });
    return { number: num, name: name, absent: absent, hasScore: hasScore };
  });

  var memos = instance ? readClassMemos_(ss, instance.id, grade, cls) : {};

  return { domains: domains, students: students, memos: memos };
}

// memos: 그 반의 영역별 메모 { 영역명: 글 } — "영역메모" 시트에 저장된다.
function saveAttendanceForClass(password, subject, grade, cls, students, memos) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var instance = resolveSubjectInstance_(getSubjects_(ss), subject, grade, cls);
    if (instance) saveClassMemos_(ss, instance.id, grade, cls, memos);

    var scoreSheet = getScoreSheet_(ss, subject, true);
    ensureTotalColumn_(scoreSheet);
    var lastRow = scoreSheet.getLastRow();
    var lastCol = scoreSheet.getLastColumn();
    var header = scoreSheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var data = lastRow > 1 ? scoreSheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];

    var rowIndexMap = {};
    data.forEach(function (r, i) { rowIndexMap[r[0] + '-' + r[1] + '-' + r[2] + '-' + r[3]] = i; });

    students.forEach(function (stu) {
      var key = subject + '-' + grade + '-' + cls + '-' + stu.number;
      var idx = rowIndexMap[key];
      if (idx === undefined) {
        var newRow = new Array(header.length).fill('');
        newRow[0] = subject; newRow[1] = grade; newRow[2] = cls; newRow[3] = stu.number; newRow[4] = stu.name;
        data.push(newRow);
        idx = data.length - 1;
        rowIndexMap[key] = idx;
      }
      var row = data[idx];
      Object.keys(stu.absent).forEach(function (domainName) {
        var colIdx = header.indexOf(domainName);
        if (colIdx < 0) return;
        if (stu.absent[domainName]) {
          row[colIdx] = ABSENT_MARKER;
        } else if (isAbsentValue_(row[colIdx])) {
          row[colIdx] = '';
        }
      });
    });

    data = sortByClassOrder_(data, 1, 2, 3);
    scoreSheet.getRange(2, 1, data.length, header.length).setValues(data);
    refreshTotalColumn_(scoreSheet);

    var domainNames = instance ? getDomainsForSubject_(ss, instance.id).map(function (d) { return d.name; }) : [];
    updateAbsentRoster_(ss, subject, grade, cls, domainNames, students);

    return { ok: true };
  } finally {
    bumpStudentCache_(); // 학생 조회 캐시를 비워 다음 조회부터 새 값을 읽게 한다
    lock.releaseLock();
  }
}

// 결시명단도 과목마다 별도 시트("결시명단_과목명")에 기록한다.
function updateAbsentRoster_(ss, subject, grade, cls, domainNames, students) {
  var sheet = getAbsentSheet_(ss, subject);
  var lastRow = sheet.getLastRow();
  var data = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 5).getValues() : [];

  // 이 반의 이 과목에 속한 영역들 범위 안의 기존 행은 지우고, 지금 체크된 상태로 다시 채운다.
  var others = data.filter(function (r) {
    return !(String(r[1]) === String(grade) && String(r[2]) === String(cls) && domainNames.indexOf(String(r[0])) !== -1);
  });
  var newRows = [];
  students.forEach(function (stu) {
    Object.keys(stu.absent).forEach(function (domainName) {
      if (stu.absent[domainName]) {
        newRows.push([domainName, grade, cls, stu.number, stu.name]);
      }
    });
  });
  var all = sortByClassOrder_(others.concat(newRows), 1, 2, 3);

  sheet.clear();
  sheet.getRange(1, 1, 1, 5).setValues([ABSENT_HEADER]);
  if (all.length) {
    sheet.getRange(2, 1, all.length, 5).setValues(all);
  }
}

// 반별 점수 입력 표에서 결시 칸에 직접 점수를 넣었을 때, 결시명단_과목명 시트에서도 그 학생·영역 행을 지워 맞춰준다.
function removeResolvedAbsences_(ss, subject, grade, cls, resolvedAbsences) {
  var sheet = getAbsentSheet_(ss, subject);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var data = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  var toRemove = {};
  resolvedAbsences.forEach(function (r) { toRemove[r.domain + '|' + r.number] = true; });
  var kept = data.filter(function (r) {
    if (String(r[1]) !== String(grade) || String(r[2]) !== String(cls)) return true;
    return !toRemove[String(r[0]) + '|' + String(r[3])];
  });
  if (kept.length === data.length) return; // 바뀐 게 없으면 다시 쓰지 않는다
  sheet.clear();
  sheet.getRange(1, 1, 1, 5).setValues([ABSENT_HEADER]);
  if (kept.length) {
    sheet.getRange(2, 1, kept.length, 5).setValues(kept);
  }
}

// 결시자 수행안내 PDF용: 점수 시트에서 "결시"로 표시된 학생 전체를 (영역·학년·반·번호 순으로) 모아서 돌려준다.
function getAbsentees(password, subject) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var subjects = getSubjects_(ss);
  var scoresBook = readScores_(ss, subject);
  var data = scoresBook.data;
  var header = scoresBook.header;
  var domainCache = {};
  var rows = [];

  data.forEach(function (r) {
    if (String(r[0]) !== subject) return;
    var instance = resolveSubjectInstance_(subjects, subject, r[1], r[2]);
    if (!instance) return;
    var domains = domainCache[instance.id] || (domainCache[instance.id] = getDomainsForSubject_(ss, instance.id));
    domains.forEach(function (d, order) {
      var idx = header.indexOf(d.name);
      if (idx >= 0 && isAbsentValue_(r[idx])) {
        rows.push({ domain: d.name, order: order, grade: String(r[1]), cls: String(r[2]), number: String(r[3]), name: String(r[4]) });
      }
    });
  });

  rows.sort(function (a, b) {
    return (a.order - b.order) || (Number(a.grade) - Number(b.grade)) || (Number(a.cls) - Number(b.cls)) || (Number(a.number) - Number(b.number));
  });
  var domainNames = [];
  rows.forEach(function (r) { if (domainNames.indexOf(r.domain) === -1) domainNames.push(r.domain); });
  return { rows: rows, domains: domainNames };
}

// 홈 화면 흐름 보드의 단계 카드에 보여줄 값을 과목마다 계산한다 (홈에서 과목 탭을 바꾸면 그 과목의 값을 보여준다).
// subjects: [{ subject, absentPending: 결시로 표시된 항목 수 }]
// 여러 반·영역을 한 번에 훑어야 해서 화면에서 여러 번 나눠 부르는 대신 여기서 한 번에 계산해 돌려준다.
function getHomeStats(password) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  var subjects = getSubjects_(ss);
  var names = [];
  subjects.forEach(function (s) { if (names.indexOf(s.name) === -1) names.push(s.name); });

  var roster = ss.getSheetByName('명단');
  var rosterData = roster.getLastRow() > 1 ? roster.getRange(2, 1, roster.getLastRow() - 1, 4).getValues() : [];

  return { subjects: names.map(function (name) {
    var absentPending = 0;
    var book = readScores_(ss, name);
    var rowIndex = {};
    book.data.forEach(function (r, i) { rowIndex[r[1] + '-' + r[2] + '-' + r[3]] = i; });

    var seen = {}, pairs = [];
    subjects.filter(function (s) { return s.name === name; }).forEach(function (s) {
      subjectClasses_(s).forEach(function (p) {
        var key = p.grade + '-' + p.cls;
        if (!seen[key]) { seen[key] = true; pairs.push(p); }
      });
    });

    pairs.forEach(function (p) {
      var instance = resolveSubjectInstance_(subjects, name, p.grade, p.cls);
      if (!instance) return;
      var domains = getDomainsForSubject_(ss, instance.id);
      var classNumbers = rosterData
        .filter(function (r) {
          return String(r[0]) === String(p.grade) && String(r[1]) === String(p.cls) && hasClass_(instance, p.grade, p.cls);
        })
        .map(function (r) { return String(r[2]); });

      domains.forEach(function (d) {
        var idx = book.header.indexOf(d.name);
        if (idx < 0) return;
        classNumbers.forEach(function (num) {
          var row = book.data[rowIndex[p.grade + '-' + p.cls + '-' + num]];
          if (row && isAbsentValue_(row[idx])) absentPending++;
        });
      });
    });

    return {
      subject: name,
      absentPending: absentPending
    };
  }) };
}

function getSheetUrl(password) {
  var ss = ensureSheets_();
  if (!verifyPassword_(ss, password)) throw new Error('비밀번호가 올바르지 않습니다.');
  return ss.getUrl();
}
