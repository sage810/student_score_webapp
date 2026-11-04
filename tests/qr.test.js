var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var vm = require('vm');
var path = require('path');
var fake = require('./fake-sheets');

var ctx = fake.loadCodeGs({});
// vm 안에서 만든 배열·객체는 프로토타입이 달라 deepStrictEqual 이 실패하므로 JSON 으로 한 번 거른다.
function plain(x) { return JSON.parse(JSON.stringify(x)); }

var SUBJECTS = [
  { name: '기술·가정', id: 's1', declaredTotal: 100, classPairs: [{ grade: '1', cls: '1' }, { grade: '1', cls: '2' }] },
  { name: '정보', id: 's2', declaredTotal: 100, classPairs: [{ grade: '1', cls: '1' }] }
];
function fixture() {
  return fake.makeSs({
    '명단': [['학년', '반', '번호', '이름'], [1, 1, 1, '홍길동'], [1, 1, 2, '김민준'], [1, 2, 1, '최지우'], [1, 3, 1, '박도윤'], [2, 1, 1, '강서준']],
    'QR코드': [['토큰', '과목ID', '학년', '반', '번호', '이름', '발급일시', '상태'],
      ['tokA', 's1', 1, 1, 1, '홍길동', '2026-10-28 09:12', '열림'],
      ['tokB', 's1', 1, 1, 2, '김민준', '2026-10-20 08:00', '마감'],
      ['tokC', 's2', 1, 1, 1, '홍길동', '2026-10-28 09:12', '열림']]
  });
}

test('qrStudents_: 학년에서 과목을 듣는 반의 학생만, 반·번호 순, 상태·토큰', function () {
  var got = ctx.qrStudents_(fixture(), SUBJECTS, '기술·가정', '1');
  assert.deepStrictEqual(plain(got), [
    { cls: '1', number: '1', name: '홍길동', status: '열림', issuedAt: '2026-10-28 09:12', token: 'tokA' },
    { cls: '1', number: '2', name: '김민준', status: '마감', issuedAt: '2026-10-20 08:00', token: '' },
    { cls: '2', number: '1', name: '최지우', status: '없음', issuedAt: '', token: '' }
  ]);
});

test('qrListResult_: subject·grade·url 을 붙인다', function () {
  var got = ctx.qrListResult_(fixture(), SUBJECTS, '기술·가정', 1);
  assert.strictEqual(got.subject, '기술·가정');
  assert.strictEqual(got.grade, '1');
  assert.strictEqual(got.url, 'https://script.test/exec');
  assert.strictEqual(got.students.length, 3);
  assert.deepStrictEqual(plain(got.students), plain(ctx.qrStudents_(fixture(), SUBJECTS, '기술·가정', '1')));
});

test('issueQr_: 열린 토큰이 없는 학생에게만 새 행', function () {
  var ss = fixture();
  var sheet = ss.getSheetByName('QR코드');
  var before = sheet.rows.length;
  var created = ctx.issueQr_(ss, SUBJECTS, '기술·가정', '1', [{ cls: '1', number: '1' }, { cls: '1', number: '2' }, { cls: '2', number: '1' }]);
  assert.strictEqual(created, 2);
  assert.strictEqual(sheet.rows.length, before + 2);
  var added = sheet.rows.slice(before);
  added.forEach(function (r) {
    assert.strictEqual(r[1], 's1');
    assert.strictEqual(r[7], '열림');
    assert.strictEqual(r[6], '2026-11-04 10:00');
  });
  assert.deepStrictEqual(added.map(function (r) { return r[3] + '-' + r[4]; }), ['1-2', '2-1']);
  var st = ctx.qrStudents_(ss, SUBJECTS, '기술·가정', '1');
  assert.strictEqual(st[0].token, 'tokA');
});

test('issueQr_: 명단·과목에 없는 pick과 중복 pick은 무시한다', function () {
  var ss = fixture();
  var sheet = ss.getSheetByName('QR코드');
  var before = sheet.rows.length;
  var created = ctx.issueQr_(ss, SUBJECTS, '기술·가정', '1', [{ cls: '3', number: '1' }, { cls: '1', number: '9' }, { cls: '2', number: '1' }, { cls: '2', number: '1' }]);
  assert.strictEqual(created, 1);
  assert.strictEqual(sheet.rows.length, before + 1);
});

test('issueQr_: 같은 이름 과목이 둘이면 반마다 과목ID가 다르다', function () {
  var subjects = [
    { name: '정보', id: 'a', classPairs: [{ grade: '1', cls: '1' }] },
    { name: '정보', id: 'b', classPairs: [{ grade: '1', cls: '2' }] }
  ];
  var ss = fake.makeSs({
    '명단': [['학년', '반', '번호', '이름'], [1, 1, 1, '홍길동'], [1, 2, 1, '최지우']],
    'QR코드': [['토큰', '과목ID', '학년', '반', '번호', '이름', '발급일시', '상태']]
  });
  var created = ctx.issueQr_(ss, subjects, '정보', '1', [{ cls: '1', number: '1' }, { cls: '2', number: '1' }]);
  assert.strictEqual(created, 2);
  var rows = ss.getSheetByName('QR코드').rows.slice(1);
  assert.deepStrictEqual(rows.map(function (r) { return r[3] + ':' + r[1]; }), ['1:a', '2:b']);
});

test('closeQr_: 고른 학생의 열린 행만 마감, 다른 과목은 그대로', function () {
  var ss = fixture();
  var rows = ss.getSheetByName('QR코드').rows;
  var closed = ctx.closeQr_(ss, SUBJECTS, '기술·가정', '1', [{ cls: '1', number: '1' }, { cls: '2', number: '1' }]);
  assert.strictEqual(closed, 1);
  assert.strictEqual(rows[1][7], '마감');
  assert.strictEqual(rows[3][7], '열림');
  var st = ctx.qrStudents_(ss, SUBJECTS, '기술·가정', '1');
  assert.strictEqual(st[0].status, '마감');
  assert.strictEqual(st[0].issuedAt, '2026-10-28 09:12');
});

test('열림 행이 둘이면 마지막 것을 보여주고 마감은 모두 바꾼다', function () {
  var ss = fixture();
  var sheet = ss.getSheetByName('QR코드');
  sheet.rows.push(['tokA2', 's1', 1, 1, 1, '홍길동', '2026-10-29 09:00', '열림']);
  assert.strictEqual(ctx.qrStudents_(ss, SUBJECTS, '기술·가정', '1')[0].token, 'tokA2');
  var closed = ctx.closeQr_(ss, SUBJECTS, '기술·가정', '1', [{ cls: '1', number: '1' }]);
  assert.strictEqual(closed, 2);
  assert.strictEqual(sheet.rows[1][7], '마감');
  assert.strictEqual(sheet.rows[4][7], '마감');
});

test('getStudentResultByQr 마감 문구에 조회 폼 언급이 없다', function () {
  var src = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  assert.ok(src.indexOf('이 QR 코드는 마감되었어요. 선생님께 문의해주세요.') >= 0);
  assert.ok(src.indexOf('아래에서 학년·반·번호로') < 0);
});

test('qrStudents_: QR코드 시트의 발급일시가 Date 셀이어도 yyyy-MM-dd HH:mm 으로 보여준다(열림·마감)', function () {
  var ss = fixture();
  var rows = ss.getSheetByName('QR코드').rows;
  // vm 컨텍스트의 Date 는 테스트 파일의 Date 와 달라 instanceof 가 실패하므로, 컨텍스트 안에서 만든다.
  rows[1][6] = vm.runInContext('new Date(2026, 9, 28, 9, 12)', ctx);
  rows[2][6] = vm.runInContext('new Date(2026, 9, 20, 8, 0)', ctx);
  var calls = [];
  var origFormat = ctx.Utilities.formatDate;
  ctx.Utilities.formatDate = function (d, tz, pattern) {
    calls.push({ tz: tz, pattern: pattern });
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };
  try {
    var got = ctx.qrStudents_(ss, SUBJECTS, '기술·가정', '1');
  } finally {
    ctx.Utilities.formatDate = origFormat;
  }
  assert.strictEqual(got[0].status, '열림');
  assert.strictEqual(got[0].issuedAt, '2026-10-28 09:12');
  assert.strictEqual(got[1].status, '마감');
  assert.strictEqual(got[1].issuedAt, '2026-10-20 08:00');
  assert.deepStrictEqual(plain(calls), [
    { tz: 'Asia/Seoul', pattern: 'yyyy-MM-dd HH:mm' },
    { tz: 'Asia/Seoul', pattern: 'yyyy-MM-dd HH:mm' }
  ]);
});

test('같은 이름 과목이 둘이면 반마다 자기 과목ID의 행으로 상태를 보고, 마감도 그 행만 바꾼다', function () {
  var subjects = [
    { name: '정보', id: 'a', classPairs: [{ grade: '1', cls: '1' }] },
    { name: '정보', id: 'b', classPairs: [{ grade: '1', cls: '2' }] }
  ];
  var ss = fake.makeSs({
    '명단': [['학년', '반', '번호', '이름'], [1, 1, 1, '홍길동'], [1, 2, 1, '최지우']],
    'QR코드': [['토큰', '과목ID', '학년', '반', '번호', '이름', '발급일시', '상태'],
      ['tokX', 'b', 1, 1, 1, '홍길동', '2026-10-28 09:12', '열림'],
      ['tokY', 'b', 1, 2, 1, '최지우', '2026-10-28 09:12', '열림'],
      ['tokZ', 'a', 1, 2, 1, '최지우', '2026-10-28 09:12', '열림']]
  });
  var st = ctx.qrStudents_(ss, subjects, '정보', '1');
  assert.deepStrictEqual(plain(st.map(function (s) { return [s.cls, s.status, s.token]; })), [['1', '없음', ''], ['2', '열림', 'tokY']]);
  var closed = ctx.closeQr_(ss, subjects, '정보', '1', [{ cls: '1', number: '1' }, { cls: '2', number: '1' }]);
  assert.strictEqual(closed, 1);
  var rows = ss.getSheetByName('QR코드').rows;
  assert.deepStrictEqual(rows.slice(1).map(function (r) { return r[7]; }), ['열림', '마감', '열림']);
});

test('closeQr_: 다른 학년(같은 과목·반·번호)의 열린 행은 그대로 둔다', function () {
  var ss = fixture();
  var sheet = ss.getSheetByName('QR코드');
  sheet.rows.push(['tokG', 's1', 2, 1, 1, '강서준', '2026-10-28 09:12', '열림']);
  var closed = ctx.closeQr_(ss, SUBJECTS, '기술·가정', '1', [{ cls: '1', number: '1' }]);
  assert.strictEqual(closed, 1);
  assert.strictEqual(sheet.rows[1][7], '마감');
  assert.strictEqual(sheet.rows[4][7], '열림');
});
