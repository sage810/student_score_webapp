// 학생 점수 조회(getStudentResult·getRosterOptions·QR) 서버 경로 테스트: 결과 모양, 시트 점검 생략, 반 단위 캐시와 무효화
var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var fake = require('./fake-sheets');

// vm 안에서 만든 배열·객체는 프로토타입이 달라 deepStrictEqual 이 실패하므로 JSON 으로 한 번 거른다.
function plain(x) { return JSON.parse(JSON.stringify(x)); }

// 1학년 1반: 1번 홍길동(A=18), 2번 김민준(점수 없음). 과목 기술·가정(s1) 영역 A 20점, B 10점.
function sheets(opts) {
  opts = opts || {};
  var all = {
    '설정': [['연도', 2026], ['학기', '2학기'], ['비밀번호', '1234']],
    '과목': [['과목명', '총점', '학년반목록', 'ID'], ['기술·가정', 100, '1-1', 's1'], ['정보', 100, '1-1', 's2']],
    '영역': [['과목ID', '영역명', '배점', '그룹', '급간'], ['s1', 'A', 20, '', ''], ['s1', 'B', 10, '', ''], ['s2', 'C', 50, '', '']],
    '명단': [['학년', '반', '번호', '이름'], [1, 1, 1, '홍길동'], [1, 1, 2, opts.name2 || '김민준'], [1, 2, 1, '최지우']],
    'QR코드': [['토큰', '과목ID', '학년', '반', '번호', '이름', '발급일시', '상태'],
      ['tokOpen', 's1', 1, 1, 1, '홍길동', '2026-12-01 09:00', '열림'],
      ['tokClosed', 's1', 1, 1, 2, '김민준', '2026-12-01 09:00', '마감']],
    '점수_기술·가정': [['과목명', '학년', '반', '번호', '이름', 'A', 'B', '합계'],
      ['기술·가정', 1, 1, 1, '홍길동', 18, '', 18],
      ['기술·가정', 1, 1, 2, '김민준', '', '', 0]]
  };
  (opts.without || []).forEach(function (name) { delete all[name]; });
  return all;
}

// ensureSheets_ 는 가짜 시트로는 돌릴 수 없으므로(시트 서식 점검 등), 부르면 횟수만 세고 지금 ss 를 돌려준다.
function setup(opts) {
  var ctx = fake.loadCodeGs({});
  ctx.ss = fake.makeSs(sheets(opts));
  ctx.ensureCalls = 0;
  ctx.ensureSheets_ = function () { ctx.ensureCalls++; return ctx.ss; };
  return ctx;
}

test('결과 모양과 값이 그대로다', function () {
  var ctx = setup();
  var r1 = plain(ctx.getStudentResult('1', '1', '1', ''));
  assert.strictEqual(r1.ok, true);
  assert.deepStrictEqual([r1.year, r1.semester, r1.grade, r1.class, r1.number, r1.name], [2026, '2학기', '1', '1', '1', '홍길동']);
  assert.deepStrictEqual(r1.subjects.map(function (s) { return s.subject; }), ['기술·가정', '정보']);
  var s = r1.subjects[0];
  assert.deepStrictEqual(s.domains, [
    { name: 'A', max: 20, group: '', score: 18, done: true, state: 'done' },
    { name: 'B', max: 10, group: '', score: null, done: false, state: 'upcoming' }
  ]);
  assert.deepStrictEqual([s.total, s.totalMax, s.fullMax, s.declaredTotal, s.doneCount, s.notDoneCount, s.upcomingCount, s.domainCount],
    [18, 20, 30, 100, 1, 0, 1, 2]);
  // 점수 시트가 아직 없는 과목(정보)은 모든 영역이 예정
  assert.deepStrictEqual(r1.subjects[1].domains.map(function (d) { return d.state; }), ['upcoming']);

  var r2 = plain(ctx.getStudentResult('1', '1', '2', '김민준'));
  assert.deepStrictEqual(r2.subjects[0].domains.map(function (d) { return d.state; }), ['notdone', 'upcoming']);
  assert.strictEqual(r2.subjects[0].notDoneCount, 1);
});

test('이름이 틀리면 기존 문구', function () {
  var ctx = setup();
  assert.strictEqual(ctx.getStudentResult('1', '1', '1', '김철수').error, '이름이 일치하지 않습니다. 학년·반·번호와 이름을 다시 확인해주세요.');
});

test('없는 번호는 기존 문구', function () {
  var ctx = setup();
  assert.strictEqual(ctx.getStudentResult('1', '1', '9', '').error, '해당 학년/반/번호의 학생을 찾을 수 없습니다.');
});

test('과목이 연결 안 된 반은 기존 문구', function () {
  var ctx = setup();
  assert.strictEqual(ctx.getStudentResult('1', '2', '1', '').error, '이 학생에게 연결된 수업 과목이 아직 없습니다.');
});

test('시트가 다 있으면 ensureSheets_ 를 거치지 않는다', function () {
  var ctx = setup();
  assert.strictEqual(ctx.getStudentResult('1', '1', '1', '').ok, true);
  ctx.getRosterOptions();
  assert.strictEqual(ctx.ensureCalls, 0);
});

test('필요한 시트가 없으면 ensureSheets_ 로 만든다', function () {
  var ctx = setup({ without: ['명단'] });
  ctx.ensureSheets_ = function () { ctx.ensureCalls++; ctx.ss = fake.makeSs(sheets()); return ctx.ss; };
  assert.strictEqual(ctx.getStudentResult('1', '1', '1', '').ok, true);
  assert.strictEqual(ctx.ensureCalls, 1);
});

test('같은 반 두 번째 조회는 시트를 읽지 않는다', function () {
  var ctx = setup();
  ctx.getStudentResult('1', '1', '1', '');
  var before = ctx.ss.reads;
  assert.strictEqual(ctx.getStudentResult('1', '1', '2', '').ok, true);
  assert.strictEqual(ctx.ss.reads, before);
});

test('세대가 바뀌면 새 값을 읽는다', function () {
  var ctx = setup();
  assert.strictEqual(ctx.getStudentResult('1', '1', '2', '').subjects[0].domains[0].state, 'notdone');
  ctx.ss.getSheetByName('점수_기술·가정').rows[2][5] = 15;
  ctx.bumpStudentCache_();
  var a = plain(ctx.getStudentResult('1', '1', '2', '').subjects[0].domains[0]);
  assert.deepStrictEqual([a.state, a.score], ['done', 15]);
});

test('onEdit 은 캐시 세대를 바꾼다', function () {
  var ctx = setup();
  ctx.getStudentResult('1', '1', '2', '');
  ctx.ss.getSheetByName('점수_기술·가정').rows[2][5] = 15;
  ctx.onEdit({ range: { getSheet: function () {} } }); // 실제 시트 편집 때 들어오는 모양
  assert.strictEqual(ctx.getStudentResult('1', '1', '2', '').subjects[0].domains[0].score, 15);
});

test('캐시에 못 넣어도 결과는 돌려준다', function () {
  var ctx = setup();
  ctx.CacheService.getScriptCache().failPut = true;
  assert.strictEqual(ctx.getStudentResult('1', '1', '1', '').ok, true);
  assert.strictEqual(ctx.getStudentResult('1', '1', '2', '').ok, true);
  assert.strictEqual(ctx.getRosterOptions().grades.length, 1);
});

test('캐시를 못 읽어도 결과는 돌려준다', function () {
  var ctx = setup();
  ctx.CacheService.getScriptCache().failGet = true;
  assert.strictEqual(ctx.getStudentResult('1', '1', '1', '').ok, true);
  assert.strictEqual(ctx.getRosterOptions().grades.length, 1);
});

test('getRosterOptions 두 번째 호출은 시트를 읽지 않는다', function () {
  var ctx = setup();
  var first = plain(ctx.getRosterOptions());
  assert.deepStrictEqual(first.byGrade['1'], { classes: ['1', '2'], byClass: { '1': ['1', '2'], '2': ['1'] } });
  var before = ctx.ss.reads;
  assert.deepStrictEqual(plain(ctx.getRosterOptions()), first);
  assert.strictEqual(ctx.ss.reads, before);
});

test('getStudentResultByQr 는 열린 토큰이면 그 과목만, 마감이면 마감 문구', function () {
  var ctx = setup();
  var r = plain(ctx.getStudentResultByQr('tokOpen'));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.qrSubject, '기술·가정');
  assert.deepStrictEqual(r.subjects.map(function (s) { return s.subject; }), ['기술·가정']);
  assert.strictEqual(ctx.getStudentResultByQr('tokClosed').error, '이 QR 코드는 마감되었어요. 선생님께 문의해주세요.');
  assert.strictEqual(ctx.ensureCalls, 0);
});

test('QR 마감은 캐시와 상관없이 바로 반영된다', function () {
  var ctx = setup();
  assert.strictEqual(ctx.getStudentResultByQr('tokOpen').ok, true);
  ctx.ss.getSheetByName('QR코드').rows[1][7] = '마감';
  assert.strictEqual(ctx.getStudentResultByQr('tokOpen').closed, true);
});

test('학생 화면에 보이는 값을 바꾸는 저장 함수는 모두 캐시 세대를 바꾼다', function () {
  var src = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  ['saveTeacherConfig', 'saveSubjects', 'saveDomains', 'saveClassScores', 'saveRosterForClass', 'saveAttendanceForClass']
    .forEach(function (name) {
      var start = src.indexOf('\nfunction ' + name + '(');
      assert.ok(start >= 0, name + ' 가 없음');
      var end = src.indexOf('\nfunction ', start + 1);
      assert.ok(src.slice(start, end).indexOf('bumpStudentCache_()') >= 0, name + ' 에 bumpStudentCache_() 가 없음');
    });
});

test('studentBootJson_ 은 명단과 배포 주소를 담고 < 를 이스케이프한다', function () {
  var ctx = setup();
  ctx.ss.getSheetByName('과목').rows[1][0] = '</script>기술';
  var json = ctx.studentBootJson_();
  assert.ok(json.indexOf('</script>') < 0, '페이지의 <script> 를 닫아 버리면 안 됨');
  var boot = JSON.parse(json);
  assert.strictEqual(boot.url, 'https://script.test/exec');
  assert.deepStrictEqual(boot.roster.subjectNames, ['</script>기술', '정보']);
  assert.deepStrictEqual(boot.roster.byGrade['1'].byClass['1'], ['1', '2']);
});

test('studentBootJson_ 은 명단을 못 읽으면 null', function () {
  var ctx = setup();
  ctx.getRosterOptions = function () { throw new Error('시트 오류'); };
  assert.strictEqual(ctx.studentBootJson_(), 'null');
});

test('onEdit 은 브라우저에서 부르면(시트 편집 정보 없이) 캐시를 건드리지 않는다', function () {
  var ctx = setup();
  ctx.getStudentResult('1', '1', '2', '');
  ctx.ss.getSheetByName('점수_기술·가정').rows[2][5] = 15;
  ctx.onEdit({});
  ctx.onEdit();
  assert.strictEqual(ctx.getStudentResult('1', '1', '2', '').subjects[0].domains[0].state, 'notdone');
});

test('bumpStudentCache_ 는 밀린 시트 쓰기를 먼저 저장(flush)한 뒤 세대를 바꾼다', function () {
  var ctx = setup();
  var log = [];
  ctx.SpreadsheetApp.flush = function () { log.push('flush'); };
  var cache = ctx.CacheService.getScriptCache();
  var put = cache.put;
  cache.put = function (k, v, ttl) { log.push('put ' + k); return put(k, v, ttl); };
  ctx.bumpStudentCache_();
  assert.deepStrictEqual(log, ['flush', 'put stu:gen']);
});

test('flush 가 실패해도 세대는 바뀐다', function () {
  var ctx = setup();
  ctx.getStudentResult('1', '1', '2', '');
  ctx.ss.getSheetByName('점수_기술·가정').rows[2][5] = 15;
  ctx.SpreadsheetApp.flush = function () { throw new Error('flush 실패'); };
  ctx.bumpStudentCache_();
  assert.strictEqual(ctx.getStudentResult('1', '1', '2', '').subjects[0].domains[0].score, 15);
});

test('반의 첫 조회와 그다음 조회 결과가 같다(점수 칸에 날짜가 들어간 경우)', function () {
  var ctx = setup();
  // 교사가 점수 칸에 3/4 처럼 적으면 시트가 날짜로 바꾼다. vm 안의 Date 로 만들어야 instanceof 가 맞는다
  ctx.ss.getSheetByName('점수_기술·가정').rows[1][6] = vm.runInContext('new Date(2026, 2, 4)', ctx);
  var first = plain(ctx.getStudentResult('1', '1', '1', ''));
  var again = plain(ctx.getStudentResult('1', '1', '1', ''));
  var other = plain(ctx.getStudentResult('1', '1', '2', ''));
  assert.deepStrictEqual(again, first);
  // 날짜는 점수가 아니므로 B 는 아무도 안 한 영역(예정)으로 본다
  assert.deepStrictEqual(first.subjects[0].domains[1].state, 'upcoming');
  assert.deepStrictEqual(other.subjects[0].domains[1].state, 'upcoming');
});
