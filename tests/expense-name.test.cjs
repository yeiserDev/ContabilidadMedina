const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('public/app.js', 'utf8');
const context = vm.createContext({ window: {} });
vm.runInContext(source.slice(source.indexOf('const paymentKinds'), source.indexOf('const symbolIcon')), context);
const name = context.window.expenseName;

test('un pago importado sin editar dice qué fue y a quién', () => {
    const cases = [
        [{ wallet: 'yape', description: 'Persona Pru*', yapeRecipient: 'persona pru*' }, 'Yapeo - Persona Pru*'],
        [{ wallet: 'plin', description: 'Persona Ñandú', bankRecipient: 'persona ñandú' }, 'Plin - Persona Ñandú'],
        [{ wallet: 'bcp', description: 'TIENDA DEMO', bankRecipient: 'tienda demo' }, 'BCP - TIENDA DEMO'],
        // Lo que escribió el usuario, o la nota del yapeo, se respeta.
        [{ wallet: 'yape', description: 'Gaseosa', yapeRecipient: 'persona pru*' }, 'Gaseosa'],
        [{ wallet: 'yape', description: 'Gaseosa Persona Pru*', yapeRecipient: 'persona pru*' }, 'Gaseosa Persona Pru*'],
        [{ wallet: 'yape', description: 'Persona Pru*' }, 'Persona Pru*'],
        // Pasado a otro medio de pago: ya no es un yapeo.
        [{ wallet: 'efectivo', description: 'Persona Pru*', yapeRecipient: 'persona pru*' }, 'Persona Pru*'],
        [{ wallet: 'applepay', description: 'Tienda Demo' }, 'Tienda Demo'],
        [{ wallet: 'yape' }, ''],
    ];
    for (const generic of ['Yapeo', 'Transferencia BCP', 'Cargo BCP', 'Pago con Plin', 'Transferencia entre mis cuentas BCP'])
        cases.push([{ wallet: generic === 'Yapeo' ? 'yape' : /Plin/.test(generic) ? 'plin' : 'bcp', description: generic, yapeRecipient: generic.toLowerCase() }, generic]);
    for (const [expense, expected] of cases) assert.equal(name(expense), expected);
});
