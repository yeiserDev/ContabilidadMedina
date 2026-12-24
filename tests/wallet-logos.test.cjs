const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'public');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('every bank and wallet has its logo, also offline', () => {
    const ids = [...read('payments.js').matchAll(/\{ id: '(\w+)'.*\bbg:/g)].map(match => match[1]);
    assert.ok(ids.length >= 13);
    const worker = read('sw.js');
    for (const id of ids) {
        assert.ok(fs.existsSync(path.join(root, 'logos', `${id}.webp`)), `falta logos/${id}.webp`);
        assert.ok(worker.includes(`'./logos/${id}.webp'`), `sw.js no guarda logos/${id}.webp`);
    }
});
