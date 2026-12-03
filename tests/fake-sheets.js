// Apps Script 전역(SpreadsheetApp 등)을 가짜로 만들어 Code.gs 를 Node vm 에 올리는 테스트용 도구
var fs = require('fs');
var path = require('path');
var vm = require('vm');

// counter: 시트를 읽을 때마다 counter.reads 를 1 늘린다 (Apps Script 에서는 읽기 호출마다 서버 왕복이라 호출 수가 곧 대기 시간)
function makeSheet(rows, counter) {
  counter = counter || { reads: 0 };
  function rangeOf(row, col, numRows, numCols) {
    return {
      getValues: function () {
        counter.reads++;
        var out = [];
        for (var i = 0; i < numRows; i++) {
          var line = [];
          for (var j = 0; j < numCols; j++) {
            var src = sheet.rows[row - 1 + i];
            line.push(src && src[col - 1 + j] !== undefined ? src[col - 1 + j] : '');
          }
          out.push(line);
        }
        return out;
      },
      setValues: function (values) {
        for (var i = 0; i < values.length; i++) {
          while (sheet.rows.length < row + i) sheet.rows.push([]);
          for (var j = 0; j < values[i].length; j++) sheet.rows[row - 1 + i][col - 1 + j] = values[i][j];
        }
      }
    };
  }
  var sheet = {
    rows: rows,
    getLastRow: function () { counter.reads++; return sheet.rows.length; },
    getRange: function (row, col, numRows, numCols) { return rangeOf(row, col, numRows, numCols); },
    getDataRange: function () {
      var width = sheet.rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
      return rangeOf(1, 1, sheet.rows.length, width);
    }
  };
  return sheet;
}

// sheets = { '시트이름': [[헤더...], [행...], ...] }. ss.reads = 지금까지 시트를 읽은 횟수
function makeSs(sheets) {
  var made = {};
  var ss = {
    reads: 0,
    getSheetByName: function (name) { ss.reads++; return made[name] || null; }
  };
  Object.keys(sheets).forEach(function (name) {
    made[name] = makeSheet(sheets[name].map(function (r) { return r.slice(); }), ss);
  });
  return ss;
}

// CacheService.getScriptCache() 대용. 실제처럼 문자열만 담고, 100KB 를 넘는 값은 put 에서 오류를 낸다.
function makeCacheService() {
  var store = {};
  var cache = {
    failPut: false, // true 면 put 이 항상 오류 (캐시에 못 넣는 경우 시험용)
    failGet: false, // true 면 get 이 항상 오류 (캐시 서비스가 잠깐 안 될 때 시험용)
    get: function (k) {
      if (cache.failGet) throw new Error('Service invoked too many times: cache');
      return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
    },
    put: function (k, v) {
      if (cache.failPut || String(v).length > 100000) throw new Error('Argument too large: value');
      store[k] = String(v);
    },
    remove: function (k) { delete store[k]; }
  };
  return { getScriptCache: function () { return cache; } };
}

function loadCodeGs(sandbox) {
  var n = 0;
  sandbox = sandbox || {};
  sandbox.SpreadsheetApp = { getActiveSpreadsheet: function () { return sandbox.ss; }, flush: function () {} };
  sandbox.Utilities = {
    getUuid: function () { return 'uuid-' + (++n) + '-xxxxxxxxxxxxxxxxxxxx'; },
    formatDate: function () { return '2026-11-04 10:00'; }
  };
  sandbox.Session = { getScriptTimeZone: function () { return 'Asia/Seoul'; } };
  sandbox.ScriptApp = { getService: function () { return { getUrl: function () { return 'https://script.test/exec'; } }; } };
  sandbox.LockService = { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } };
  sandbox.CacheService = sandbox.CacheService || makeCacheService();
  var ctx = vm.createContext(sandbox);
  var code = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  return ctx;
}

module.exports = { makeSs: makeSs, loadCodeGs: loadCodeGs, makeCacheService: makeCacheService };
