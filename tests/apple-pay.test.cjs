const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadModule(path, dependencies = {}) {
    const module = { exports: {} };
    const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    new Function('require', 'exports', outputText)(id => dependencies[id] ?? require(id), module.exports);
    return module.exports;
}

const helpers = loadModule('lib/applePay.ts');
const { digest } = helpers;
const account = digest('test-user');
const token = `cm_ap1.${account}.${'a'.repeat(43)}`;
const transactionAt = new Date(Date.now() - 86400000).toISOString().slice(0, 10) + 'T04:59:00Z';
const purchase = { amount: 'S/\u00a01.234,50', currency: 'PEN', merchant: 'Café Sol', occurredAt: transactionAt };

function createEndpoint() {
    let state = { applePayKeys: { [account]: digest(token) }, categories: ['Comida'], expenses: [] };
    let conflict;
    let writes = 0;
    const route = loadModule('app/api/apple-pay/route.ts', {
        '@/lib/applePay': helpers,
        '@/lib/ledgerDatabase': {
            ledgerDatabaseConfigured: () => true,
            async ledgerDatabase(path, options) {
                if (path) return Response.json(state.applePayKeys[account] ?? null);
                if (options.method === 'PUT') {
                    assert.ok(options.headers['If-Match']);
                    if (conflict) {
                        conflict(state);
                        conflict = null;
                        return Response.json(null, { status: 412 });
                    }
                    state = JSON.parse(options.body);
                    writes++;
                }
                return Response.json(state, { headers: { etag: '"state-version"' } });
            },
        },
    });
    return {
        post: (body = purchase, key = token) => route.POST(new Request('http://localhost/api/apple-pay', {
            method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body),
        })),
        get state() { return state; },
        get writes() { return writes; },
        onConflict: fn => { conflict = fn; },
    };
}

test('an Apple Pay purchase is saved once, dated in Lima and assigned an existing category', async () => {
    const endpoint = createEndpoint();
    endpoint.state.expenses.push({ id: 'manual', date: '2026-01-01', description: 'CAFÉ SOL', category: 'Comida', amount: 10 });
    const first = await endpoint.post();
    assert.equal(first.status, 201);
    const [manualExpense, importedExpense] = endpoint.state.expenses;
    assert.equal(manualExpense.id, 'manual');
    assert.equal(importedExpense.category, 'Comida');
    assert.equal(importedExpense.wallet, 'applepay');
    assert.equal(importedExpense.amount, 1234.5);
    assert.equal(importedExpense.date, new Date(Date.parse(transactionAt) - 5 * 3600000).toISOString().slice(0, 10));
    const duplicate = await endpoint.post();
    assert.equal((await duplicate.json()).duplicate, true);
    endpoint.state.expenses.pop();
    assert.equal((await (await endpoint.post()).json()).duplicate, true);
    assert.equal(endpoint.writes, 1);
});

test('a Firebase conflict preserves a simultaneous manual change and registers a new merchant for review', async () => {
    const endpoint = createEndpoint();
    endpoint.state.card = { limit: 500 };
    endpoint.state.cardTxns = [{ id: 'previous-card-txn' }];
    endpoint.onConflict(state => {
        state.deposits = [{ id: 'new-deposit', amount: 42 }];
        state.cardTxns.push({ id: 'new-card-txn' });
        state.cardSync = { readerVersion: 3 };
    });
    assert.equal((await endpoint.post()).status, 201);
    assert.equal(endpoint.state.deposits[0].id, 'new-deposit');
    assert.deepEqual(endpoint.state.card, { limit: 500 });
    assert.deepEqual(endpoint.state.cardTxns.map(row => row.id), ['previous-card-txn', 'new-card-txn']);
    assert.deepEqual(endpoint.state.cardSync, { readerVersion: 3 });
    assert.equal(endpoint.state.expenses[0].category, 'Por clasificar');
    assert.deepEqual(endpoint.state.categories, ['Comida', 'Por clasificar']);
});

test('revocation, a wrong key and malformed amounts cannot create a record', async () => {
    const endpoint = createEndpoint();
    assert.equal((await endpoint.post(purchase, token.replace(/a$/, 'c'))).status, 401);
    for (const amount of ['US$ 18.50', '-18.5', '0', '18.504']) {
        assert.equal((await endpoint.post({ ...purchase, amount })).status, 400);
    }
    assert.equal((await endpoint.post({ ...purchase, currency: 'USD' })).status, 400);
    endpoint.onConflict(state => { delete state.applePayKeys[account]; });
    assert.equal((await endpoint.post()).status, 401);
    assert.equal(endpoint.writes, 0);
});

test('Apple Pay replies with a message the shortcut shows as a notification', async () => {
    const endpoint = createEndpoint();
    const saved = await (await endpoint.post()).json();
    assert.match(saved.message, /^Guardado en Conta Medina: S\/ 1234\.50/);
    assert.match((await (await endpoint.post()).json()).message, /^Ya estaba guardado/);
    const rejected = await (await endpoint.post({ ...purchase, amount: 'US$ 2.50' })).json();
    assert.match(rejected.message, /^No se guardó: importe/);
    const wrongKey = await (await endpoint.post(purchase, token.replace(/a$/, 'c'))).json();
    assert.equal(wrongKey.message, wrongKey.error);
});

test('Apple Pay accepts the amount and date formats the iPhone can send', () => {
    const now = Date.parse('2026-12-17T19:54:00Z');
    const read = body => helpers.readApplePayPayment({ currency: 'PEN', merchant: 'Estacionamiento', occurredAt: '2026-12-17T14:50:31-05:00', ...body }, now);
    for (const amount of ['S/ 2.50', 'S/2.50', 'S/. 2.50', 'PEN 2.50', '2.50 PEN', '2,50', 'S/\u00a02.50', '2.5', 2.5]) {
        assert.equal(read({ amount }).payment?.amount, 2.5, String(amount));
    }
    for (const occurredAt of ['2026-12-17T14:50:31-05:00', '2026-12-17T14:50-05:00', '2026-12-17T14:50:31-0500', '2026-12-17 14:50:31']) {
        assert.equal(read({ amount: '2.50', occurredAt }).payment?.timestamp, Date.parse('2026-12-17T14:50:' + (occurredAt.includes(':31') ? '31' : '00') + '-05:00'), occurredAt);
    }
    // Sin fecha legible se usa la hora del servidor; la moneda puede faltar.
    assert.equal(read({ amount: '2.50', occurredAt: '17 dic 2026' }).payment.timestamp, now);
    assert.equal(read({ amount: '2.50', currency: undefined }).payment.amount, 2.5);
    for (const amount of ['US$ 2.50', '$2.50', '-2.50', '2.504', '']) assert.equal(read({ amount }).payment, null, amount);
    assert.match(read({ amount: '2.50', currency: 'USD' }).reason, /soles/);
    assert.match(read({ amount: '2.50', occurredAt: '2026-01-01T10:00:00Z' }).reason, /fecha/);
});

test('only a signed-in user can generate a key and Firebase receives only its hash', async () => {
    const calls = [];
    const route = loadModule('app/api/apple-pay/key/route.ts', {
        '@/lib/applePay': helpers,
        '@/lib/verifyToken': { verifyEmailUser: async header => header ? { sub: 'test-user', email: 'test@example.test' } : null },
        '@/lib/ledgerDatabase': {
            ledgerDatabaseConfigured: () => true,
            ledgerDatabase: async (...args) => { calls.push(args); return Response.json(null); },
        },
    });
    const url = 'http://localhost/api/apple-pay/key';
    assert.equal((await route.POST(new Request(url, { method: 'POST' }))).status, 401);
    const headers = { authorization: 'Bearer firebase-user-id-token' };
    const result = await route.POST(new Request(url, { method: 'POST', headers }));
    const { key } = await result.json();
    assert.equal(helpers.readApplePayKey(`Bearer ${key}`).account, account);
    assert.deepEqual(calls[0], [`/applePayKeys/${account}`, { method: 'PUT', body: JSON.stringify(digest(key)) }, 'firebase-user-id-token']);
    assert.equal((await route.DELETE(new Request(url, { method: 'DELETE', headers }))).status, 200);
    assert.equal(calls[1][1].method, 'DELETE');
});

test('a browser save retains a concurrent import and can still edit or delete a known import', () => {
    const source = fs.readFileSync('public/app.js', 'utf8');
    const context = vm.createContext({});
    vm.runInContext(source.slice(source.indexOf('function isImportedExpense('), source.indexOf('function applyLedgerSnapshot(')), context);
    const first = { id: 'ap_old', source: 'apple-pay', category: 'Por clasificar' };
    const added = { id: 'yp_new', source: 'yape-shortcut', category: 'Comida' };
    const edited = { ...first, category: 'Comida' };
    const known = context.importedExpenseVersions([first]);
    const manual = { id: 'manual' };
    const merge = (local, remote) => Array.from(context.mergeImportedExpenses(local, remote, known).expenses);
    assert.deepEqual(merge([manual, edited], [first, added]), [manual, edited, added]);
    assert.deepEqual(merge([manual], [first, added]), [manual, added]);
    assert.deepEqual(merge([manual, first], [edited, added]), [manual, edited, added]);
    assert.deepEqual(merge([manual, first], [added]), [manual, added]);
    const privatePhoto = '/api/comprobantes/yape~1~receipt-token';
    const olderYape = { ...added, imageUrls: [] };
    const localEdit = { ...olderYape, description: 'Almuerzo' };
    const remotePhoto = { ...olderYape, imageUrls: [privatePhoto] };
    const knownYape = context.importedExpenseVersions([olderYape]);
    const [retained] = context.mergeImportedExpenses([localEdit], [remotePhoto], knownYape).expenses;
    assert.equal(retained.description, 'Almuerzo');
    assert.deepEqual(Array.from(retained.imageUrls), [privatePhoto]);
});
