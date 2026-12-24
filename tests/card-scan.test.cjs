const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, mocks = {}) {
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    new Function('require', 'exports', 'module', code)(id => mocks[id] || require(id), module.exports, module);
    return module.exports;
}
const emails = load('lib/cardEmails.ts');
const lib = load('lib/cardScan.ts', { './cardEmails': emails });
const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync('public/card.js', 'utf8'), context);
const M = context.window.CardMath;
const plain = v => JSON.parse(JSON.stringify(v));

test('dates are read as the bank app shows them', () => {
    const d = t => lib.screenDate(t, '2026-12-24');
    assert.equal(d('Hoy'), '2026-12-24');
    assert.equal(d('Ayer, 10:44 p. m.'), '2026-12-23');
    assert.equal(d('23 dic.'), '2026-12-23');
    assert.equal(d('23 dic., 10:44 pm'), '2026-12-23');
    assert.equal(d('Miércoles 23 de diciembre'), '2026-12-23');
    assert.equal(d('02 set 2026'), '2026-09-02');
    assert.equal(d('23/12/2026'), '2026-12-23');
    assert.equal(d('23/12/26'), '2026-12-23');
    assert.equal(d('2026-12-01'), '2026-12-01');
    // Sin año nunca queda en el futuro.
    assert.equal(lib.screenDate('30 dic', '2027-01-02'), '2026-12-30');
    for (const bad of ['', null, '31 feb', '45 dic', 'pronto', '25/12/2026']) assert.equal(d(bad), null, String(bad));
});

const raw = {
    product: 'credit_card', last4: '1234', debtPen: 310.5, debtUsd: 20, monthPen: null, monthUsd: null, available: 707.2, availableCurrency: 'USD',
    movements: [
        { date: 'Hoy', merchant: 'GRIFO  DEMO', amount: -120, currency: 'PEN', kind: 'consumo', pending: true },
        { date: '22 dic', merchant: null, amount: 150, currency: 'PEN', kind: 'pago', pending: false },
        { date: null, merchant: 'CORTADA', amount: 10, currency: 'PEN', kind: 'consumo', pending: false },
        { date: '21 dic', merchant: 'SIN MONTO', amount: null, currency: 'PEN', kind: 'consumo', pending: false },
    ],
};
test('a screenshot is validated and incomplete rows are reported, never invented', () => {
    const r = lib.normalizeCardScan(raw, '2026-12-24');
    assert.deepEqual(r.debt, { PEN: 310.5, USD: 20 });
    assert.equal(r.month, null); assert.equal(r.unread, 2);
    assert.deepEqual(r.movements.map(m => [m.date, m.merchant, m.amount, m.kind, m.pending]), [
        ['2026-12-24', 'GRIFO DEMO', 120, 'consumo', true], ['2026-12-22', 'Pago a la tarjeta', 150, 'pago', false]]);
    assert.equal(lib.normalizeCardScan({ ...raw, product: 'other' }, '2026-12-24').isCard, false);
    assert.deepEqual(plain(lib.normalizeCardScan(null, '2026-12-24')), { isCard: true, last4: null, debt: null, month: null, available: null, movements: [], unread: 0 });
});

const buy = (date, merchant, amount, more = {}) => ({ kind: 'consumo', currency: 'PEN', date, merchant, amount, ...more });
test('overlapping screenshots are joined and equal purchases on the same screen are kept', () => {
    const a = buy('2026-12-20', 'CAFE DEMO', 5), b = buy('2026-12-19', 'GRIFO DEMO', 80);
    const merged = M.mergeScan([], [[a, a, b], [b, buy('2026-12-18', 'LUZ DEMO', 60)]]);
    assert.deepEqual(plain(merged.map(m => [m.merchant, m.amount])), [['CAFE DEMO', 5], ['CAFE DEMO', 5], ['GRIFO DEMO', 80], ['LUZ DEMO', 60]]);
});
test('already registered movements are recognised once each', () => {
    const known = [
        buy('2026-12-18', 'cafecito', 5, { id: 'mano', source: 'manual' }),
        { id: 'correo', source: 'email', kind: 'pago', currency: 'PEN', amount: 150, date: '2026-12-22', merchant: 'Pago a la tarjeta' },
        buy('2026-12-10', 'BUS DEMO', 3, { id: 'antes', source: 'scan' }),
        buy('2026-12-15', 'HOTEL DEMO', 200, { id: 'proceso', source: 'scan', pending: true }),
    ];
    const got = M.mergeScan(known, [[
        buy('2026-12-20', 'CAFE DEMO', 5), buy('2026-12-20', 'CAFE DEMO', 5),
        { kind: 'pago', currency: 'PEN', amount: 150, date: '2026-12-22', merchant: 'Pago a la tarjeta' },
        buy('2026-12-11', 'BUS DEMO', 3), buy('2026-12-10', 'BUS DEMO', 3), buy('2026-12-10', 'OTRO DEMO', 3),
        buy('2026-12-17', 'HOTEL DEMO', 200), { ...buy('2026-12-18', 'X', 5), currency: 'USD' },
    ]]);
    const ids = got.map(m => `${m.date} ${m.merchant} ${m.match ? m.match.id : '-'}`).sort();
    assert.deepEqual(plain(ids), [
        '2026-12-10 BUS DEMO antes', '2026-12-10 OTRO DEMO -', '2026-12-11 BUS DEMO -', '2026-12-17 HOTEL DEMO proceso', '2026-12-18 X -',
        '2026-12-20 CAFE DEMO -', '2026-12-20 CAFE DEMO mano', '2026-12-22 Pago a la tarjeta correo']);
});
test('a purchase typed the same day after copying the debt adds to it', () => {
    const s = { lineCurrency: 'USD', fxRate: 4, anchor: { date: '2026-12-24', PEN: 0, USD: 100, at: 1000 } };
    const t = more => buy('2026-12-24', 'X', 40, more);
    assert.equal(M.usedInLine([t({ source: 'manual', at: 2000 })], s), 110);
    assert.equal(M.usedInLine([t({ source: 'manual', at: 500 }), t({ source: 'scan' }), t({ source: 'manual' })], s), 100);
});

const jpeg = 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255, 217]).toString('base64');
async function run({ authorized = true, key = 'k', image = jpeg, status = 200, finish = 'STOP', output = raw } = {}) {
    const env = process.env.GEMINI_API_KEY, originalFetch = global.fetch, originalWarn = console.warn;
    process.env.GEMINI_API_KEY = key; console.warn = () => {};
    let request = null;
    global.fetch = async (url, o) => { request = JSON.parse(o.body); return new Response(JSON.stringify({ candidates: [{ finishReason: finish, content: { parts: [{ text: JSON.stringify(output) }] } }] }), { status }); };
    try {
        const route = load('app/api/card-scan/route.ts', {
            '@/lib/verifyToken': { verifyEmailUser: async () => authorized ? { sub: 'u' } : null },
            '@/lib/cors': { corsHeaders: () => ({}) }, '@/lib/cardEmails': emails, '@/lib/cardScan': lib,
        });
        const res = await route.POST(new Request('http://localhost/api/card-scan', { method: 'POST', body: JSON.stringify({ image }) }));
        return { status: res.status, data: await res.json(), request };
    } finally {
        global.fetch = originalFetch; console.warn = originalWarn;
        if (env === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = env;
    }
}
test('the reader needs a session, a key and a real image before calling the provider', async () => {
    for (const [o, code] of [[{ authorized: false }, 401], [{ key: '' }, 503], [{ image: 'data:image/png;base64,AAAA' }, 400], [{ image: 'data:image/jpeg;base64,AAAA' }, 400], [{ image: 'x'.repeat(4_300_000) }, 413]]) {
        const r = await run(o); assert.equal(r.status, code); assert.equal(r.request, null);
    }
});
test('the reader returns the validated card data and explains provider failures', async () => {
    const ok = await run();
    assert.equal(ok.status, 200); assert.equal(ok.data.movements.length, 2); assert.deepEqual(ok.data.debt, { PEN: 310.5, USD: 20 });
    assert.equal(ok.request.contents[0].parts[1].inlineData.mimeType, 'image/jpeg');
    assert.equal((await run({ status: 429 })).data.code, 'PROVIDER_QUOTA');
    assert.equal((await run({ status: 400 })).status, 502);
    assert.equal((await run({ finish: 'MAX_TOKENS' })).status, 422);
});
