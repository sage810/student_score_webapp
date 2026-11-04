// Apps Script 전역(SpreadsheetApp 등)을 가짜로 만들어 Code.gs 를 Node vm 에 올리는 테스트용 도구
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function makeSheet(rows) {
  var sheet = {
    rows: rows,
    getLastRow: function () { return sheet.rows.length; },
    getRange: function (row, col, numRows, numCols) {
      return {
        getValues: function () {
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
  };
  return sheet;
}

// sheets = { '시트이름': [[헤더...], [행...], ...] }
function makeSs(sheets) {
  var made = {};
  Object.keys(sheets).forEach(function (name) {
    made[name] = makeSheet(sheets[name].map(function (r) { return r.slice(); }));
  });
  return { getSheetByName: function (name) { return made[name] || null; } };
}

function loadCodeGs(sandbox) {
  var n = 0;
  sandbox = sandbox || {};
  sandbox.SpreadsheetApp = { getActiveSpreadsheet: function () { return sandbox.ss; } };
  sandbox.Utilities = {
    getUuid: function () { return 'uuid-' + (++n) + '-xxxxxxxxxxxxxxxxxxxx'; },
    formatDate: function () { return '2026-11-04 10:00'; }
  };
  sandbox.Session = { getScriptTimeZone: function () { return 'Asia/Seoul'; } };
  sandbox.ScriptApp = { getService: function () { return { getUrl: function () { return 'https://script.test/exec'; } }; } };
  sandbox.LockService = { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } };
  var ctx = vm.createContext(sandbox);
  var code = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  return ctx;
}

module.exports = { makeSs: makeSs, loadCodeGs: loadCodeGs };
