const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync('public/ask.js', 'utf8'), context);
const { ask, say, readPeriod, norm } = context.window.AskMath;
const items = [
    ['2026-12-24', 18.5, 'Almuerzo - Yape a Persona Uno', 'Comida', 'yape'], ['2026-12-23', 7, 'Bus', 'Pasajes', 'efectivo'], ['2026-12-21', 30, 'Mercado demo', 'Comida', 'bcp'],
    ['2026-12-15', 12, 'Taxi al trabajo', 'Pasajes', 'yape'], ['2026-12-02', 99, 'Internet', 'Servicios', 'bcp'], ['2026-11-20', 50, 'Cena - Yape a Persona Uno', 'Comida', 'yape'],
    ['2026-11-05', 25.9, 'Mercado demo', 'Comida', 'bcp'], ['2026-11-02', 90, 'Internet', 'Servicios', 'bcp'], ['2026-10-10', 200, 'Zapatillas', 'Ropa', 'bbva'], ['2025-12-20', 60, 'Regalo', 'Varios', 'efectivo'],
    ['2026-12-20', 600, 'Semana', '', '', 'deposit'], ['2026-11-28', 500, 'Semana', '', '', 'deposit'], ['2026-12-10', 9.99, 'STREAMING DEMO', 'Tarjeta', 'scotiabank', 'card', 'USD'],
].map(([date, amount, description, category, wallet, type = 'expense', currency = 'PEN'], i) => ({ id: 'i' + i, order: i, type, date, amount, description, category, wallet, currency }));
const ctx = { today: '2026-12-24', items, cycles: [{ from: '2026-12-20', to: '2099-12-31' }, { from: '2026-11-28', to: '2026-12-19' }] };
const a = q => ask(q, ctx);
const brief = r => [r.kind, r.count, r.pen, r.period.text];

test('the question from the request: a category in a month', () => {
    assert.deepEqual(brief(a('¿cuánto gasté en comida en noviembre?')), ['total', 2, 75.9, 'en noviembre']);
    assert.deepEqual(brief(a('Cuanto gaste en COMIDAS en nov')), ['total', 2, 75.9, 'en noviembre']);
});
test('periods', () => {
    const p = q => { const r = readPeriod(norm(q), ctx); return [r.from, r.to]; };
    const cases = { hoy: ['2026-12-24', '2026-12-24'], ayer: ['2026-12-23', '2026-12-23'], 'esta semana': ['2026-12-21', '2026-12-24'], 'la semana pasada': ['2026-12-14', '2026-12-20'],
        'este mes': ['2026-12-01', '2026-12-24'], 'el mes pasado': ['2026-11-01', '2026-11-30'], 'en febrero': ['2026-02-01', '2026-02-28'], 'en diciembre de 2025': ['2025-12-01', '2025-12-31'],
        'del 5 al 12 de noviembre': ['2026-11-05', '2026-11-12'], 'el 3 de mayo': ['2026-05-03', '2026-05-03'], 'el 31 de diciembre': ['2025-12-31', '2025-12-31'], 'últimos 7 días': ['2026-12-18', '2026-12-24'],
        'las últimas 2 semanas': ['2026-12-11', '2026-12-24'], 'últimos 3 meses': ['2026-10-01', '2026-12-24'], 'este año': ['2026-01-01', '2026-12-24'], 'en 2025': ['2025-01-01', '2025-12-31'],
        'desde octubre': ['2026-10-01', '2026-12-24'], 'este ciclo': ['2026-12-20', '2026-12-24'], 'el lunes': ['2026-12-21', '2026-12-21'], 'el fin de semana': ['2026-12-19', '2026-12-20'] };
    for (const [q, want] of Object.entries(cases)) assert.deepEqual(p(q), want, q);
});
test('people, shops, payment methods and synonyms', () => {
    assert.deepEqual(brief(a('cuánto le yapeé a persona uno')), ['total', 2, 68.5, 'en todo lo registrado']);
    assert.deepEqual(brief(a('cuánto pagué con yape este mes')), ['total', 2, 30.5, 'este mes']);
    assert.deepEqual(brief(a('gastos con BCP en noviembre')), ['total', 2, 115.9, 'en noviembre']);
    assert.deepEqual(brief(a('cuánto gasté en transporte este mes')), ['total', 2, 19, 'este mes']);
    assert.deepEqual(brief(a('taxi')), ['total', 1, 12, 'en todo lo registrado']);
    assert.deepEqual(brief(a('gastos en mercado')).slice(0, 3), ['total', 2, 55.9]);
});
test('without a date it answers for this month, dollars apart', () => {
    const r = a('¿cuánto gasté?');
    assert.deepEqual(brief(r), ['total', 5, 166.5, 'este mes']); assert.deepEqual([r.usd, r.card.count, r.card.usd], [0, 1, 9.99]);
    assert.deepEqual([a('cuánto gasté con la tarjeta este mes').count, a('cuánto gasté con la tarjeta este mes').usd], [1, 9.99]);
});
test('deposits, highest, last, average, count and amounts', () => {
    assert.deepEqual(brief(a('¿cuánto deposité este mes?')), ['total', 1, 600, 'este mes']);
    assert.equal(a('¿cuál fue mi gasto más grande este mes?').rows[0].description, 'Internet');
    const last = a('¿cuándo fue la última vez que pagué internet?'); assert.deepEqual([last.kind, last.rows[0].date], ['last', '2026-12-02']);
    const av = a('promedio por día en noviembre'); assert.deepEqual([av.kind, av.days, av.pen], ['average', 30, 165.9]);
    const bus = a('cuántas veces tomé bus este mes'); assert.deepEqual([bus.kind, bus.count, bus.ignored.join()], ['count', 1, 'tome']);
    assert.deepEqual([a('cuántas veces gasté en comida este mes').kind, a('cuántas veces gasté en comida este mes').count], ['count', 2]);
    assert.deepEqual(a('gastos de más de 50 en noviembre').rows.map(r => r.amount).join(), '90');
    assert.equal(a('25.90').rows[0].description, 'Mercado demo');
    assert.equal(a('cuánto gasté entre 10 y 20 este mes').count, 2);
});
test('comparisons and rankings', () => {
    const c = a('compara comida en noviembre con diciembre'); assert.deepEqual([c.kind, c.pen, c.other.pen], ['compare', 75.9, 48.5]);
    const m = a('¿gasté más que el mes pasado?'); assert.deepEqual([m.kind, m.period.text, m.pen, m.other.text, m.other.pen], ['compare', 'este mes', 166.5, 'en noviembre a esta fecha', 165.9]);
    const w = a('gasté más en comida que en noviembre'); assert.deepEqual([w.period.text, w.pen, w.other.pen], ['este mes', 48.5, 75.9]);
    assert.deepEqual(Array.from(a('¿en qué gasté más este mes?').groups, g => g.name).slice(0, 3), ['Servicios', 'Comida', 'Pasajes']);
    assert.equal(a('¿a quién le pagué más este año?').groups[0].kind ?? a('¿a quién le pagué más este año?').kind, 'people');
});
test('several topics add up, «sin» leaves out, and what was not found is said', () => {
    assert.equal(a('cuánto gasté en comida y pasajes este mes').pen, 67.5);
    const two = a('cuánto gasté en noviembre y octubre'); assert.deepEqual([two.kind, two.pen, two.period.text], ['total', 365.9, 'en octubre y noviembre']);
    assert.equal(a('gastos sin comida este mes').pen, 118);
    const n = a('cuánto gasté en netflix y comida este mes'); assert.deepEqual([n.pen, n.missing.join()], [48.5, 'netflix']);
    assert.equal(a('cuánto llevo gastado esta semana').pen, 55.5);
    assert.equal(a('¿qué mes gasté más?').groups[0].name, '2026-10');
    const net = a('cuánto ahorré en noviembre'); assert.deepEqual([net.income, net.spent, net.net], [500, 165.9, 334.1]);
    assert.equal(a('cuánto me falta pagar').kind, 'fixed');
    const month = a('cuánto gasto al mes en internet'); assert.deepEqual([month.kind, month.unit, month.each > 95 && month.each < 120], ['average', 'month', true]);
});
test('balance and loans are other answers; the unknown is admitted', () => {
    assert.equal(a('¿cuánto me queda?').kind, 'balance'); assert.equal(a('¿quién me debe?').kind, 'loans');
    const no = a('cuánto gasté en unicornios'); assert.deepEqual([no.kind, no.missing.join()], ['nothing', 'unicornios']);
    assert.equal(a('cuéntame un chiste largo'), null); assert.equal(a('   '), null);
    assert.equal(a('cuánto gasté en ropa en noviembre').count, 0);
});
test('answers read naturally', () => {
    const f = { money: n => 'S/ ' + n.toFixed(2), day: d => d, wallet: w => w.toUpperCase() };
    const t = q => { const r = say(a(q), f, q); return [r.title, r.value, r.sub, ...r.notes].join(' | '); };
    assert.equal(t('¿Cuánto gasté en Comida en noviembre?'), 'Comida, en noviembre | S/ 75.90 | 2 movimientos · S/ 37.95 en promedio');
    assert.equal(t('¿cuánto gasté este mes?'), 'Gastos, este mes | S/ 166.50 | 5 movimientos · S/ 33.30 en promedio | Aparte, US$ 9.99 con la tarjeta de crédito.');
    assert.equal(t('¿en qué gasté más en noviembre?'), 'En lo que más gastaste, en noviembre | Servicios | S/ 90.00, el 54 % de S/ 165.90');
    assert.equal(t('compara comida en noviembre con diciembre'), 'Comida, en noviembre | S/ 75.90 | S/ 27.40 más que en diciembre.');
    assert.equal(t('cuánto gasté en unicornios'), 'No lo encontré |  | No hay ningún movimiento con «unicornios».');
    assert.equal(t('gastos con yape de más de 20'), 'Gastos con YAPE de más de S/ 20.00, en todo lo registrado | S/ 50.00 | 1 movimiento');
});
test('a category named like a filler word still works after «en»', () => {
    const r = ask('cuánto gasté en diario este mes', { ...ctx, items: [...items, { id: 'z', order: 99, type: 'expense', date: '2026-12-05', amount: 8, description: 'x', category: 'Diario', wallet: 'yape', currency: 'PEN' }] });
    assert.deepEqual([r.kind, r.pen], ['total', 8]);
});
