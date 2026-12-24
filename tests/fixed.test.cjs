const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync('public/fixed.js', 'utf8'), context);
const F = context.window.FixedMath;
const plain = v => JSON.parse(JSON.stringify(v));
let n = 0;
const g = (date, amount, description, category = 'Varios', more = {}) => ({ id: 'g' + n++, type: 'expense', date, amount, description, category, wallet: 'yape', currency: 'PEN', ...more });
const short = list => plain(list.map(p => [p.name, p.paid ? 'pagado' : 'falta', p.amount, p.due]));
const TODAY = '2026-12-24';

test('a payment repeated every month is found and its state this month is known', () => {
    const list = F.detect([
        g('2026-09-03', 90, 'Pago de internet setiembre'), g('2026-10-02', 90, 'INTERNET octubre'), g('2026-11-03', 90, 'Internet - Yape a Empresa Demo'), g('2026-12-03', 99, 'internet'),
        g('2026-09-28', 350, 'Alquiler - Yape a Persona Uno'), g('2026-10-28', 350, 'Alquiler - Yape a Persona Uno'), g('2026-11-27', 350, 'Alquiler - Yape a Persona Uno'),
    ], [], [], TODAY);
    assert.deepEqual(short(list), [['Alquiler', 'falta', 350, '2026-12-28'], ['Internet', 'pagado', 99, '2026-12-03']]);
    assert.equal(list[0].days, 4); assert.equal(list[1].change, 9); assert.equal(list[1].next, '2027-01-03');
});
test('everyday spending, one-off purchases and stopped payments are not fixed', () => {
    const items = [];
    for (let m = 9; m <= 12; m++) for (const d of ['04', '11', '18', '22']) items.push(g(`2026-${String(m).padStart(2, '0')}-${d}`, 12, 'Cena - Yape a Persona Dos', 'Comida'));
    items.push(g('2026-10-05', 800, 'Llantas'), g('2026-12-05', 40, 'Regalo'));
    ['2026-06-10', '2026-07-10', '2026-08-10'].forEach(d => items.push(g(d, 60, 'Gimnasio')));       // ya no se paga
    ['2026-09-02', '2026-10-15', '2026-11-28'].forEach(d => items.push(g(d, 50, 'Taxi aeropuerto'))); // sin día fijo
    ['2026-10-12', '2026-11-12', '2026-12-12'].forEach((d, i) => items.push(g(d, [20, 300, 90][i], 'Ferreteria demo'))); // sin monto parecido
    assert.deepEqual(short(F.detect(items, [], [], TODAY)), []);
});
test('known services need two months, others three', () => {
    const two = name => [g('2026-11-10', 45, name), g('2026-12-10', 45, name)];
    assert.deepEqual(short(F.detect(two('Netflix'), [], [], TODAY)), [['Netflix', 'pagado', 45, '2026-12-10']]);
    assert.deepEqual(short(F.detect(two('Cosa rara'), [], [], TODAY)), []);
});
test('a category with one payment a month counts even if the descriptions change', () => {
    const list = F.detect([g('2026-10-15', 110, 'recibo a1', 'Luz'), g('2026-11-16', 125, 'enel demo', 'Luz'), g('2026-12-14', 180, 'otro texto', 'Luz')], [], [], TODAY);
    assert.deepEqual(plain(list.map(p => [p.name, p.approx, p.amount, p.change])), [['Luz', true, 125, 62.5]]);
});
test('a payment made on the 30th covers the month that starts the next day', () => {
    const rows = [g('2026-10-01', 200, 'Colegio demo'), g('2026-10-31', 200, 'Colegio demo'), g('2026-12-01', 200, 'Colegio demo'), g('2026-12-30', 200, 'Colegio demo')];
    const jan = F.detect(rows, [], [], '2027-01-02');
    assert.equal(jan[0].paid.date, '2026-12-30'); assert.equal(jan[0].due, '2027-01-01');
    assert.equal(F.detect(rows.slice(0, 3), [], [], TODAY)[0].paid.date, '2026-12-01');
});
test('what the user hides stays hidden, and dollars are kept apart', () => {
    const items = ['2026-10-08', '2026-11-08', '2026-12-08'].map(d => g(d, 9.99, 'STREAMING DEMO', 'Tarjeta', { currency: 'USD', type: 'card' }));
    const [one] = F.detect(items, [], [], TODAY);
    assert.equal(one.currency, 'USD'); assert.equal(one.name, 'Streaming demo');
    assert.deepEqual(plain(F.totals([one], 4)), { paid: 39.96, pending: 0, paidCount: 1, count: 1, unknown: 0 });
    assert.equal(F.detect(items, [], [one.key], TODAY).length, 0);
});
test('manual payments join the detected one, find their expense and skip unused samples', () => {
    const items = [g('2026-10-15', 40, 'Agua demo'), g('2026-11-15', 40, 'Agua demo'), g('2026-12-04', 500, 'cuota banco')];
    const list = F.detect(items, [{ id: 'x1', desc: 'Agua', day: 20, repeat: 'mensual', amount: 42 }, { id: 'x3', desc: 'Pagar banco', day: 3, repeat: 'mensual' },
        { id: 'r2', desc: 'Pagar luz', day: 1, repeat: 'inicio' }, { id: 'x2', desc: 'Cochera', day: 31, repeat: 'fin' }], [], TODAY);
    assert.deepEqual(short(list), [['Agua', 'falta', 42, '2026-12-20'], ['Cochera', 'falta', null, '2026-12-31'], ['Pagar banco', 'pagado', 500, '2026-12-03']]);
    assert.equal(F.totals(list).unknown, 1);
});
test('one shape for everything, and an Apple Pay purchase is not counted twice', () => {
    const list = F.ledger([{ id: 'e', date: TODAY, amount: '20', wallet: 'applepay', description: 'Tienda' }], [{ id: 'd', date: TODAY, amount: 5, type: 'semanal' }],
        [{ id: 'c1', date: '2026-12-23', amount: 20, currency: 'PEN', kind: 'consumo', merchant: 'TIENDA' }, { id: 'c2', date: TODAY, amount: 3, currency: 'USD', kind: 'consumo', merchant: 'APP' },
            { id: 'c3', date: TODAY, amount: 9, kind: 'pago' }, { id: 'c4', date: TODAY, amount: 9, kind: 'consumo', status: 'review' }]);
    assert.deepEqual(plain(list.map(x => [x.id, x.type, x.amount, x.currency])), [['e', 'expense', 20, 'PEN'], ['c2', 'card', 3, 'USD'], ['d', 'deposit', 5, 'PEN']]);
});
test('a purchase in the same category is never taken as the rent', () => {
    const rent = ['2026-09-28', '2026-10-28', '2026-11-28'].map(d => g(d, 350, 'Alquiler', 'Casa'));
    assert.deepEqual(short(F.detect([...rent, g('2026-12-23', 86.4, 'Ferreteria', 'Casa')], [], [], TODAY)), [['Alquiler', 'falta', 350, '2026-12-28']]);
    const daily = ['2026-10-17', '2026-11-17', '2026-12-17'].flatMap(d => [g(d, 25, 'Almuerzo', 'Comida'), g(d, 15, 'Taxi', 'Pasajes')]);
    assert.deepEqual(short(F.detect(daily, [], [], TODAY)), []);
});
