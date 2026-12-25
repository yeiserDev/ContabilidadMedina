const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'public');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('every bank and wallet has its logo, also offline', () => {
    const ids = [...read('payments.js').matchAll(/\{ id: '(\w+)'.*\bbg:/g)].map(match => match[1]).concat('efectivo');
    assert.ok(ids.length >= 13);
    const worker = read('sw.js');
    for (const id of ids) {
        assert.ok(fs.existsSync(path.join(root, 'logos', `${id}.webp`)), `falta logos/${id}.webp`);
        assert.ok(worker.includes(`'./logos/${id}.webp'`), `sw.js no guarda logos/${id}.webp`);
    }
});

test('retired methods are not offered but old expenses keep them', () => {
    const page = read('index.html'), route = fs.readFileSync(path.join(root, '../app/api/scan-receipt/route.ts'), 'utf8');
    for (const id of ['pichincha', 'mibanco', 'cajaarequipa']) {
        assert.ok(page.includes(`<option value="${id}" data-old>`));
        assert.ok(read('payments.js').includes(`id: '${id}'`));
        assert.ok(!route.includes(`"${id}"`));
    }
});
