// Subida de comprobantes compartida por gastos y depósitos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const source = app.slice(app.indexOf('async function uploadPendingImages'), app.indexOf('function renderPendingImages()'));

function setup(images, upload, user = {}) {
    const toasts = [];
    const run = new Function('images', 'uploadReceiptImage', 'auth', 'toast', `
        let pendingImagesData = images, imageRun = 0, imagenesSubiendo = new Set();
        const renderPendingImages = () => {};
        ${source}
        return { save: () => uploadPendingImages(() => {}), pending: () => pendingImagesData,
            reopen: next => { imageRun++; pendingImagesData = next; } };
    `)(images, upload, { currentUser: user }, text => toasts.push(text));
    return { ...run, toasts };
}
const photo = name => `data:image/jpeg;base64,${name}`;

test('sube sólo las fotos nuevas y conserva el orden', async () => {
    const sent = [];
    const { save } = setup(['/api/comprobantes/a', photo('b'), photo('c')], async image => { sent.push(image); return `/api/comprobantes/${image.at(-1)}`; });
    assert.deepEqual(await save(), ['/api/comprobantes/a', '/api/comprobantes/b', '/api/comprobantes/c']);
    assert.equal(sent.length, 2);
});

test('si una falla no guarda, y al reintentar no repite las que ya subieron', async () => {
    let fail = true;
    const sent = [];
    const { save, pending, toasts } = setup([photo('b'), photo('c')], async image => { sent.push(image.at(-1)); return fail && image.endsWith('c') ? null : `/api/comprobantes/${image.at(-1)}`; });
    assert.equal(await save(), null);
    assert.equal(toasts.length, 1);
    assert.deepEqual(pending(), ['/api/comprobantes/b', photo('c')]);
    fail = false;
    assert.deepEqual(await save(), ['/api/comprobantes/b', '/api/comprobantes/c']);
    assert.deepEqual(sent, ['b', 'c', 'c']);
});

test('sin sesión no sube nada', async () => {
    const { save, toasts } = setup([photo('b')], () => assert.fail('no debe subir'), null);
    assert.equal(await save(), null);
    assert.equal(toasts.length, 1);
});

test('una subida en curso no toca las fotos de la hoja que se abrió después', async () => {
    let finish;
    const { save, pending, reopen } = setup([photo('b')], () => new Promise(resolve => { finish = resolve; }));
    const saving = save();
    reopen([photo('z')]);
    finish('/api/comprobantes/b');
    assert.deepEqual(await saving, ['/api/comprobantes/b']);
    assert.deepEqual(pending(), [photo('z')]);
});
