const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('const esc = '), source.indexOf('const d2 = '))
    + source.slice(source.indexOf('function rowMenu('), source.indexOf('let _rowMenuEl'))
    + ';globalThis.api = { esc, escJs, rowMenu };', context);
const { esc, escJs, rowMenu } = context.api;
const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('esc neutralises markup and keeps the text readable', () => {
    const text = `<img src=x onerror="alert(1)"> O'Brien & Cía`;
    assert.doesNotMatch(esc(text), /[<>"']/);
    assert.equal(decode(esc(text)), text);
    assert.equal(esc(null), '');
    assert.equal(esc(0), '0');
});
test('escJs hands inline handlers the exact same string', () => {
    for (const id of ['abc123', `');alert(1);('`, `"><img src=x>`, `a\\'b\n`, `O'Brien`]) {
        assert.doesNotMatch(escJs(id), /[<>"']/);
        assert.equal(vm.runInNewContext(`(v => v)(${decode(escJs(id))})`), id);
        assert.equal(rowMenu('expense', id).match(/"/g).length, rowMenu('expense', 'x').match(/"/g).length);
    }
});
test('templates never print a stored text without escaping it', () => {
    const raw = /\$\{\s*(?:\w+\.)*(?:description|desc|category|person|label|id|loanId|devId|msg|name)\s*\}/;
    const html = source.split('\n').filter(line => /<\w+[\s>]/.test(line) && /`/.test(line));
    assert.ok(html.length > 50);
    assert.deepEqual(html.filter(line => raw.test(line)).map(line => line.trim().slice(0, 120)), []);
});
