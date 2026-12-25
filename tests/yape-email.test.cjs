const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {};
    new Function('require', 'exports', outputText)(name => dependencies[name] ?? require(name), exports);
    return exports;
}

const yapeExpenses = load('lib/yapeExpenses.ts', {
    './cardEmails': load('lib/cardEmails.ts'),
});
const { appendYapeExpenses } = yapeExpenses;
const incoming = { emailId: 'gmail-simulated', operationId: 'test-operation', date: '2026-12-13', amount: 22.5, recipient: 'Café Sol' };

test('saving a verified yapeo preserves the rest of the ledger and reuses a known Yape category', () => {
    const previousExpense = { id: 'manual', date: '2026-12-11', category: 'Comida', description: 'CAFÉ SOL', wallet: 'yape' };
    const applePayExpense = { id: 'ap_previous', date: '2026-12-12', category: 'Paseos', description: 'Café Sol', wallet: 'applepay' };
    const card = { limit: 500 };
    const result = appendYapeExpenses({ expenses: [previousExpense, applePayExpense], categories: ['Comida', 'Paseos'], card }, [incoming]);
    assert.equal(result.imported, 1);
    assert.deepEqual(result.data.expenses.slice(0, 2), [previousExpense, applePayExpense]);
    assert.equal(result.data.card, card);
    const last = result.data.expenses.at(-1);
    assert.equal(last.wallet, 'yape');
    assert.equal(last.source, 'yape-email');
    assert.equal(last.category, 'Comida');
    assert.equal(last.amount, 22.5);
    assert.equal(last.date, incoming.date);
    assert.ok(!JSON.stringify(result.data).includes(incoming.emailId));
    assert.ok(!JSON.stringify(result.data).includes(incoming.operationId));
});

test('retries and copies of an email do not restore an explicitly deleted yapeo', () => {
    const result = appendYapeExpenses({}, [incoming, incoming, { ...incoming, emailId: 'another-email' }]);
    assert.equal(result.imported, 1);
    assert.equal(result.data.expenses[0].category, 'Por clasificar');
    const afterDeletion = { ...result.data, expenses: [] };
    assert.deepEqual(appendYapeExpenses(afterDeletion, [incoming, { ...incoming, emailId: 'another-email' }]), { imported: 0, updated: 0, categorized: 0, data: null });
    assert.equal(appendYapeExpenses(afterDeletion, [{ ...incoming, emailId: 'new-message', operationId: 'another-payment' }]).imported, 1);
});

test('invalid amounts, malformed dates and blank recipient data never reach the history', () => {
    const invalid = [
        { ...incoming, amount: 0 },
        { ...incoming, amount: 1.001 },
        { ...incoming, date: '2026-02-30' },
        { ...incoming, recipient: '' },
    ];
    assert.deepEqual(appendYapeExpenses({}, invalid), { imported: 0, updated: 0, categorized: 0, data: null });
});

test('a Yape note becomes the description and suggests a category from Account history', () => {
    const history = { id: 'previous-expense', date: '2026-12-10', description: 'Almuerzo de trabajo', category: 'Comida' };
    const previous = { id: 'yape-to-same-contact', date: '2026-12-11', description: 'Café Sol', wallet: 'yape', category: 'Paseos' };
    const categories = ['Comida', 'Paseos', 'Transporte'];
    const result = appendYapeExpenses({ expenses: [history, previous], categories }, [
        { ...incoming, note: 'Almuerzo' },
        { ...incoming, emailId: 'second', operationId: 'another-operation', note: 'Transpórte del lunes' },
    ]);
    const [first, second] = result.data.expenses.slice(-2);
    assert.equal(first.description, 'Almuerzo');
    assert.equal(first.category, 'Comida');
    assert.equal(first.yapeRecipient, 'café sol');
    assert.equal(second.description, 'Transpórte del lunes');
    assert.equal(second.category, 'Transporte');
});

test('sharing a note enriches the existing Yape import across padded IDs and preserves manual edits and deletions', () => {
    const gmail = { ...incoming, operationId: '1234567', amount: 18 };
    const receipt = { ...gmail, emailId: undefined, operationId: '01234567', amount: 18, note: 'Transporte' };
    delete receipt.emailId;
    const initial = appendYapeExpenses({ categories: ['Transporte', 'Comida'], cardTxns: [{ id: 'card-txn' }] }, [gmail]).data;
    const existing = initial.expenses[0];
    const enriched = appendYapeExpenses(initial, [receipt, receipt]);
    assert.equal(enriched.imported, 0);
    assert.equal(enriched.updated, 1);
    assert.equal(enriched.data.expenses.length, 1);
    assert.equal(enriched.data.expenses[0].id, existing.id);
    assert.equal(enriched.data.expenses[0].description, 'Transporte');
    assert.equal(enriched.data.expenses[0].category, 'Transporte');
    assert.deepEqual(enriched.data.cardTxns, [{ id: 'card-txn' }]);
    assert.equal(appendYapeExpenses({ ...initial, expenses: [] }, [receipt]).data, null);
    assert.equal(appendYapeExpenses({ ...initial, expenses: [{ ...existing, description: 'Mi nota manual', category: 'Comida' }] }, [receipt]).data, null);
    assert.equal(appendYapeExpenses(initial, [{ ...receipt, amount: 19 }]).data, null);
    const manualRubric = appendYapeExpenses({ ...initial, expenses: [{ ...existing, category: 'Comida' }] }, [receipt]);
    assert.equal(manualRubric.data.expenses[0].category, 'Comida');
    assert.equal(appendYapeExpenses(enriched.data, [gmail]).data, null);
    const sharedFirst = appendYapeExpenses({}, [receipt]).data;
    assert.equal(appendYapeExpenses(sharedFirst, [gmail]).data, null);
});
const { htmlToText } = load('lib/cardEmails.ts');
const { parseSentYapeEmail } = load('lib/yapeEmailParser.ts', {'./cardEmails': load('lib/cardEmails.ts')});
const sender = 'notificaciones@yape.pe';
const confirmedEmail = {
    from: `YAPE Notificaciones <${sender}>`,
    subject: 'Por tu seguridad, te notificaremos por cada yapeo que realices',
    id: 'test-gmail-msg',
    receivedDate: '2026-12-14',
    receivedAt: 1797226020000,
    authenticationResults: 'mx.google.com; dkim=pass header.i=@yape.pe;\n dmarc=pass (p=reject) header.from=yape.pe',
    text: htmlToText(`<h1>¡Acabas de yapear exitosamente!</h1>
        <p>Monto de yapeo* <span>S/</span><span>15.50</span></p>
        <table>
        <tr><td>Yapero</td><td>Cliente de prueba</td></tr>
        <tr><td>Tu número de celular</td><td>XXXXXXXXX123</td></tr>
        <tr><td>Fecha y Hora de la operación</td><td>13 diciembre 2026 - 11:49 p. m.</td></tr>
        <tr><td>Celular del Beneficiario</td><td>XXXXXXXXX456</td></tr>
        <tr><td>Nombre del Beneficiario</td><td>Tienda de prueba</td></tr>
        <tr><td>N&ordm; de operación</td><td>0000123</td></tr>
        </table>`),
};

test('parses the observed sent-payment template and uses its operation date in Lima', () => {
    assert.deepEqual(parseSentYapeEmail(confirmedEmail, sender), {
        emailId: confirmedEmail.id, amount: 15.5, recipient: 'Tienda de prueba',
        operationId: '0000123', date: '2026-12-13',
    });
    assert.equal(parseSentYapeEmail({ ...confirmedEmail, subject: '¡Acabas de yapear exitosamente!' }, sender).amount, 15.5);
});

test('uses an explicit transaction note in email and ignores the footer text', () => {
    const note = 'Movilidad al trabajo';
    const operation = 'Nº de operación | 0000123';
    const text = confirmedEmail.text.replace(operation, `Mensaje | ${note}\n${operation}`);
    const payment = parseSentYapeEmail({ ...confirmedEmail, text }, sender);
    assert.equal(payment.note, note);
    assert.equal(payment.recipient, 'Tienda de prueba');
    const footer = confirmedEmail.text + '\nNota: Si no reconoces el yapeo, revisa tus movimientos.';
    assert.equal(parseSentYapeEmail({ ...confirmedEmail, text: footer }, sender).note, undefined);
});

test('incoming, forwarded, unauthenticated, and incomplete messages are rejected', () => {
    for (const changes of [
        { subject: 'Acabas de recibir un yapeo' },
        { subject: 'Fwd: Acabas de yapear exitosamente' },
        { from: 'Yape <fake@yape.pe>' },
        { authenticationResults: 'mx.google.com; dmarc=fail header.from=yape.pe' },
        { authenticationResults: 'mx.google.com; dmarc=pass header.from=fake.test' },
        { text: confirmedEmail.text.replace('Acabas de yapear exitosamente', 'Acabas de recibir un yapeo') },
        { text: confirmedEmail.text.replace('13 diciembre', '31 noviembre') },
        { text: confirmedEmail.text.replace('S/ 15.50', 'US$ 15.50') },
        { text: confirmedEmail.text.replace('0000123', '') },
    ]) assert.equal(parseSentYapeEmail({ ...confirmedEmail, ...changes }, sender), null);
});

test('Gmail and Firebase synchronization is safe to retry after a concurrent ledger write', async () => {
    const at = Date.now() - 60000;
    const message = { ...confirmedEmail, receivedAt: at };
    const requestQueries = [];
    const manualDeposit = { id: 'depo', amount: 50 };
    let ledger = { expenses: [], cardTxns: [{ id: 'existing-card' }] };
    let firstWrite = true;
    const { syncYapeEmails } = load('lib/syncYapeEmails.ts', {
        './gmail': {
            gmailAddress: async () => 'account@example.test',
            listMessageIds: async q => { requestQueries.push(q); return [message.id]; },
            getEmail: async () => message,
        },
        './yapeEmailParser': load('lib/yapeEmailParser.ts', { './cardEmails': load('lib/cardEmails.ts') }),
        './yapeExpenses': { appendYapeExpenses },
        './ledgerDatabase': {
            async ledgerDatabase(path, options) {
                if (path) return Response.json(ledger.yapeEmailReadUntil ?? null);
                if (options.method === 'PUT') {
                    if (firstWrite) {
                        firstWrite = false;
                        ledger.deposits = [manualDeposit];
                        return Response.json(null, { status: 412 });
                    }
                    ledger = JSON.parse(options.body);
                }
                return Response.json(ledger, { headers: { etag: '"ledger"' } });
            },
        },
    });
    const result = await syncYapeEmails(sender, 'account@example.test', at - 60000, true);
    assert.equal(result.imported, 1);
    assert.match(requestQueries[0], /from:notificaciones@yape\.pe \{subject:"Acabas de yapear exitosamente"/);
    assert.deepEqual(ledger.deposits, [manualDeposit]);
    assert.deepEqual(ledger.cardTxns, [{ id: 'existing-card' }]);
    assert.equal((await syncYapeEmails(sender, 'account@example.test', at - 60000, false)).checked, false);
    assert.equal((await syncYapeEmails(sender, 'account@example.test', at - 60000, true)).imported, 0);
});

test('a Gmail authorization for another account cannot read messages or write expenses', async () => {
    const module = load('lib/syncYapeEmails.ts', {
        './gmail': {
            gmailAddress: async () => 'different@example.test',
            listMessageIds: async () => { throw new Error('Mailbox must be checked before reading mail'); },
        },
        './yapeEmailParser': {},
        './yapeExpenses': { appendYapeExpenses },
        './ledgerDatabase': {
            async ledgerDatabase(path) {
                assert.equal(path, '/yapeEmailReadUntil');
                return Response.json(null);
            },
        },
    });
    await assert.rejects(module.syncYapeEmails(sender, 'account@example.test', Date.now() - 60000, true), module.YapeMailboxMismatch);
});

test('the shared Gmail OAuth client keeps independent refresh tokens for Tarjeta and Yape', async () => {
    const previous = { ...process.env };
    try {
        process.env.GMAIL_CLIENT_ID = 'gmail-client';
        process.env.GMAIL_CLIENT_SECRET = 'gmail-secret';
        process.env.GMAIL_REFRESH_TOKEN = 'card-test-token';
        process.env.YAPE_GMAIL_REFRESH_TOKEN = 'yape-test-token';
        class OAuth2 {
            setCredentials(credentials) { this.credentials = credentials; }
        }
        const gmail = load('lib/gmail.ts', {
            './cardEmails': load('lib/cardEmails.ts'),
            googleapis: { google: {
                auth: { OAuth2 },
                gmail: ({ auth }) => ({
                    users: { getProfile: async () => ({ data: { emailAddress: auth.credentials.refresh_token + '@example.test' } }) },
                }),
            }},
        });
        assert.equal(await gmail.gmailAddress(), 'card-test-token@example.test');
        assert.equal(await gmail.gmailAddress('yape'), 'yape-test-token@example.test');
        assert.equal(await gmail.gmailAddress('card'), 'card-test-token@example.test');
    } finally {
        for (const name of ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'YAPE_GMAIL_REFRESH_TOKEN']) {
            if (previous[name] === undefined) delete process.env[name];
            else process.env[name] = previous[name];
        }
    }
});

const applePay = load('lib/applePay.ts');
const yapeOcr = load('lib/yapeOcr.ts');
const yapeShortcut = load('lib/yapeShortcut.ts', {
    './applePay': applePay, './cardEmails': load('lib/cardEmails.ts'), './yapeExpenses': yapeExpenses, './yapeOcr': yapeOcr,
});
const yapeEvidence = load('lib/yapeEvidence.ts');
const receipt = {
    header: '¡Yapeaste! Compartir\nS/ 2,50\nCafé Sol*\n14 dic. 2026',
    operation: 'Nro. de operación\n0000123',
};

test('recognizes outgoing constancias with an abbreviated month or a numeric date', () => {
    const expected = { amount: 2.5, recipient: 'Café Sol*', date: '2026-12-14', operationId: '0000123' };
    assert.deepEqual(yapeShortcut.parseYapeShortcutReceipt(receipt), { payment: expected });
    assert.deepEqual(yapeShortcut.parseYapeShortcutReceipt({
        header: '¡Yapeaste!\nCompartir\nS/\n2.50\nCafé Sol*\n14/12/2026',
        operation: 'N.° de operación: 0000123',
    }), { payment: expected });
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...receipt, header: receipt.header.replace('Yapeaste', 'Recibiste') }).error, /enviado/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...receipt, header: receipt.header.replace('14 dic.', '31 nov.') }).error, /fecha/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...receipt, operation: 'Código de seguridad: 123' }).error, /operación/);
});

test('reads a constancia from history with OCR fragments and reports the missing field', () => {
    const fromHistory = {
        direction: '¡Listo, yapeaste',
        amount: 'S/ 3',
        header: 'S/\n3\nNegocio de prueba*\n🗓 14 dic.\n2026',
        operation: '0 0 0 1 2 3 4 5',
    };
    assert.deepEqual(yapeShortcut.parseYapeShortcutReceipt(fromHistory), {
        payment: { amount: 3, recipient: 'Negocio de prueba*', date: '2026-12-14', operationId: '00012345' },
    });
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...fromHistory, direction: 'Yapeo recibido' }).error, /enviado/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...fromHistory, amount: '' }).error, /importe/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...fromHistory, header: '' }).error, /destinatario y la fecha/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...fromHistory, operation: '' }).error, /número de operación/);
});

test('a separated amount can be entered without changing the date, recipient or operation from the image', () => {
    const input = {
        version: '3', direction: '¡Yapeaste', amount: '3,50', recipient: 'Negocio de prueba*',
        date: '14 dic. 2026', operation: '00000123',
    };
    const expected = { amount: 3.5, recipient: input.recipient, date: '2026-12-14', operationId: '00000123' };
    assert.deepEqual(yapeShortcut.parseYapeShortcutReceipt(input), { payment: expected });
    assert.deepEqual(yapeShortcut.parseYapeShortcutReceipt({ ...input, date: '14/12/2026' }), { payment: expected });
    // El anuncio «S/10 DSCTO.» de Yape añade un segundo monto: vale el primero.
    assert.equal(yapeShortcut.parseYapeShortcutReceipt({ ...input, amount: '11\n10' }).payment.amount, 11);
    assert.equal(yapeShortcut.parseYapeShortcutReceipt({ ...input, operation: '00000123\n00000999' }).payment.operationId, '00000123');
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...input, amount: 'once' }).error, /importe/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...input, amount: '0' }).error, /mayor que cero/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...input, date: '31/11/2026' }).error, /fecha/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...input, operation: '123' }).error, /operación/);
    assert.match(yapeShortcut.parseYapeShortcutReceipt({ ...input, direction: 'Te yapearon' }).error, /enviado/);
    assert.equal(yapeShortcut.parseYapeShortcutReceipt({ ...input, version: '4', note: 'Almuerzo' }).payment.note, 'Almuerzo');
    assert.equal(yapeShortcut.parseYapeShortcutReceipt({ ...input, version: '4', note: '—' }).payment.note, undefined);
    assert.equal(yapeShortcut.parseYapeShortcutReceipt({ ...input, version: '4', amount: '1200,50' }).payment.amount, 1200.5);
});

const bcpTransfer = 'BCP\n¡Operación exitosa!\nS/ 50.00\nSábado 12 Diciembre 2026 - 05:26 am.\nEnviado a Persona de prueba\nYAPE\nComisión Gratis\nDesde Otra cuenta\nNúmero de operación 00123456';
const bcpOwn = 'Detalle de movimiento\nTransferencia entre mis\ncuentas BCP\nMonto recibido\nS/ 1,200.00\nDomingo, 13 diciembre 2026\nCanal Banca Móvil BCP\nNúmero de operación\n00234567';
const bcpCharge = 'APPLE.COM/BILL\nMonto enviado\nS/ 12.20\nDomingo, 13 diciembre 2026\nNémero de operaciön\n00012345';

test('BCP recognizes the transfer confirmation screen without a readable logo or commission', () => {
    const screen = [
        '¡Transferencia exitosa!', 'S/ 1,200.00', 'Martes, 15 Diciembre 2026 - 04:46 p.m.',
        'Descargar Compartir', 'Desde', 'Cuenta origen', '**** 1111',
        'Enviado a', 'Cuenta de viaje', '**** 2222', 'Número de operación', '00123456',
        'Realizar otra transferencia', 'Ir al inicio',
    ].join('\n');
    const parse = bcpText => yapeShortcut.parseBcpShortcutReceipt({ bcpText, category: 'Viajes' });
    assert.deepEqual(parse(screen).payment, {
        amount: 1200, date: '2026-12-15', operationId: '00123456', recipient: 'Cuenta de viaje',
        category: 'Viajes', bank: 'bcp',
    });
    assert.equal(parse(screen.replace('Enviado a\n', 'Enviado a ')).payment.recipient, 'Cuenta de viaje');
    for (const field of ['exitosa', 'Desde', 'Enviado a', '00123456']) {
        assert.ok(parse(screen.replace(field, '')).error);
    }
    assert.ok(parse(screen.replace('S/', 'US$')).error);
    assert.ok(parse(screen.replace('S/', 'Monto recibido\nS/')).error);
});

test('BCP reads the new confirmation with "Enviar a" and the amount after the date', () => {
    const parse = bcpText => yapeShortcut.parseBcpShortcutReceipt({ bcpText, category: 'Petróleo' });
    // Constancia descargada: fecha arriba y el monto debajo.
    const receipt = ['BCP', '¡Transferencia exitosa!', 'Jueves, 17 diciembre 2026 - 07:10 a.m.', 'S/1,200.00',
        'Desde', 'Cuenta Ahorro Soles **** 1111', 'Enviar a', 'Cuenta Ahorro Soles **** 2222',
        'Número de operación', '00123456'].join('\n');
    // Pantalla del app: el monto lleva la etiqueta "Monto transferido".
    const screen = ['¡Transferencia exitosa!', 'Jueves, 17 diciembre 2026 - 07:10 a.m.', 'Descargar Compartir',
        'Monto transferido', 'S/ 1,200.00', 'Desde', 'Cuenta Ahorro Soles **** 1111', 'Enviar a',
        'Cuenta Ahorro Soles **** 2222', 'Número de operación', '00123456', 'Finalizar', 'Ir a Operaciones'].join('\n');
    for (const text of [receipt, screen]) {
        assert.deepEqual(parse(text).payment, {
            amount: 1200, date: '2026-12-17', operationId: '00123456', recipient: 'Cuenta Ahorro Soles',
            category: 'Petróleo', bank: 'bcp',
        });
    }
    assert.ok(parse(screen.replace('S/ 1,200.00', 'US$ 1,200.00')).error);
    assert.ok(parse(screen.replace('Enviar a', '')).error);
    // La comprobación del iPhone (plantilla del atajo) también acepta "Enviar a".
    const py = require('node:fs').readFileSync('scripts/build-yape-shortcut.py', 'utf8');
    assert.match(py, /bcp\\b\|transferencia\|operaci/);
});

test('BCP accepts completed outgoing transfers and intentional expenses from transfers between own accounts', () => {
    const parse = (bcpText, category = 'Petróleo') => yapeShortcut.parseBcpShortcutReceipt({ bcpText, category });
    assert.deepEqual(parse(bcpTransfer).payment, {
        amount: 50, date: '2026-12-12', operationId: '00123456', recipient: 'Persona de prueba', category: 'Petróleo', bank: 'bcp',
    });
    assert.deepEqual(parse(bcpOwn).payment, {
        amount: 1200, date: '2026-12-13', operationId: '00234567', recipient: 'Transferencia entre mis cuentas BCP',
        category: 'Petróleo', bank: 'bcp',
    });
    assert.match(parse(bcpOwn, '').error, /rubro/);
    assert.match(parse(bcpOwn.replace('Transferencia entre mis\ncuentas BCP', 'Transferencia recibida BCP')).error, /completada/);
    assert.match(parse(bcpOwn.replace('S/', 'US$')).error, /soles/);
    assert.match(parse(bcpTransfer.replace('exitosa', 'pendiente')).error, /completada/);
    assert.match(parse(bcpTransfer.replace('00123456', '')).error, /operación/);
    assert.equal(parse(bcpTransfer.replace('BCP\n', '').replace('Comisión', 'Comisiön')).payment.amount, 50);
    assert.equal(parse(bcpTransfer.replace('Número de operación 00123456',
        'Némero de operaciön\nPersona de prueba\n* ***\nYAPE\nGratis\nCuenta propia\n9999\n00123456')).payment.operationId, '00123456');
    assert.equal(parse(bcpOwn.replace('Número de operación\n', 'Némero de operaciån\nBanca Móvil BCP\n')).payment.operationId, '00234567');
    assert.deepEqual(parse(bcpCharge, 'Suscripciones').payment, {
        amount: 12.2, date: '2026-12-13', operationId: '00012345', recipient: 'APPLE.COM/BILL',
        category: 'Suscripciones', bank: 'bcp',
    });
    assert.equal(parse('BCP\n' + bcpCharge.replace('APPLE.COM/BILL', 'CLAUDE.AI SUBSCRIPTION')).payment.recipient, 'CLAUDE.AI SUBSCRIPTION');
    assert.match(parse(bcpCharge.replace('Monto enviado', 'Monto recibido')).error, /constancia/);
    assert.match(parse(bcpCharge.replace('APPLE.COM/BILL', 'Detalle de movimiento')).error, /constancia/);
    assert.match(parse(bcpCharge.replace('00012345', '')).error, /operación/);
});

test('the Yape shortcut uses its own key and shares duplicate detection with Gmail', async () => {
    const account = applePay.digest('test-user');
    const key = `cm_yp1.${account}.${'a'.repeat(43)}`;
    let ledger = {
        yapeShortcutKeys: { [account]: applePay.digest(key) },
        categories: ['Por clasificar', 'Comida', 'Transporte', 'Transporte'],
        cardTxns: [{ id: 'existing-card' }],
    };
    let writes = 0;
    const { GET, POST } = load('app/api/yape-shortcut/route.ts', {
        '@/lib/applePay': applePay,
        '@/lib/drive': {},
        '@/lib/yapeExpenses': yapeExpenses,
        '@/lib/yapeEvidence': yapeEvidence,
        '@/lib/yapeShortcut': yapeShortcut,
        '@/lib/yapeOcr': yapeOcr,
        '@/lib/ledgerDatabase': {
            ledgerDatabaseConfigured: () => true,
            async ledgerDatabase(path, options) {
                if (path === '/categories') return Response.json(ledger.categories);
                if (path) return Response.json(ledger.yapeShortcutKeys[account] ?? null);
                if (options.method === 'PUT') {
                    assert.equal(options.headers['If-Match'], '"ledger"');
                    ledger = JSON.parse(options.body);
                    writes++;
                }
                return Response.json(ledger, { headers: { etag: '"ledger"' } });
            },
        },
    });
    const share = (body = receipt, token = key) => POST(new Request('http://localhost/api/yape-shortcut', {
        method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body),
    }));
    const list = (token = key) => GET(new Request('http://localhost/api/yape-shortcut', {
        headers: { authorization: `Bearer ${token}` },
    }));
    assert.equal((await list(key.replace('cm_yp1', 'cm_ap1'))).status, 401);
    const listResponse = await list();
    assert.equal(listResponse.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await listResponse.json(), { categories: ['Automático', 'Comida', 'Transporte'] });
    assert.equal((await share(receipt, key.replace('cm_yp1', 'cm_ap1'))).status, 401);
    assert.equal((await share({ ...receipt, header: receipt.header.replace('Yapeaste', 'Te yapearon') })).status, 400);
    assert.equal((await share({
        version: '3', direction: '¡Yapeaste', amount: '2,50', recipient: 'Café Sol*',
        date: '14 dic. 2026', operation: '0000123',
    })).status, 201);
    assert.deepEqual(ledger.cardTxns, [{ id: 'existing-card' }]);
    assert.equal(ledger.expenses[0].source, 'yape-shortcut');
    assert.equal(ledger.expenses[0].wallet, 'yape');
    assert.equal(ledger.expenses[0].amount, 2.5);
    assert.equal((await share()).status, 200);
    assert.equal(writes, 1);
    const equivalentEmail = { ...yapeShortcut.parseYapeShortcutReceipt(receipt).payment, emailId: 'same-operation-from-gmail' };
    assert.equal(appendYapeExpenses(ledger, [equivalentEmail]).imported, 0);
    const addNote = await share({
        version: '4', direction: '¡Yapeaste', amount: '2,50', recipient: 'Café Sol*',
        date: '14 dic. 2026', operation: '0000123', note: 'Almuerzo',
    });
    assert.equal(addNote.status, 200);
    assert.match((await addNote.json()).message, /Nota añadida/);
    assert.equal(ledger.expenses.length, 1);
    assert.equal(ledger.expenses[0].description, 'Almuerzo');
    assert.equal((await share({
        version: '4', direction: '¡Yapeaste', amount: '12.00', recipient: 'Café Sol*',
        date: '14 dic. 2026', operation: '0000456', note: 'Transporte',
    })).status, 201);
    assert.equal((await share({
        version: '4', direction: '¡Yapeaste', amount: '10.00', recipient: 'Café Sol*',
        date: '14 dic. 2026', operation: '0000457',
    })).status, 201);
    assert.equal(ledger.expenses.at(-1).amount, 10);
    assert.equal(ledger.expenses.at(-1).description, 'Café Sol*');
    const withRubric = {
        version: '5', direction: '¡Yapeaste', amount: '12.00', recipient: 'Otro negocio*',
        date: '14 dic. 2026', operation: '0000458', note: 'Transporte de prueba', category: 'Comida',
    };
    assert.equal((await share({ ...withRubric, category: '' })).status, 400);
    assert.equal((await share({ ...withRubric, category: 'Rubro eliminado' })).status, 409);
    assert.equal((await share(withRubric)).status, 201);
    assert.equal(ledger.expenses.at(-1).category, 'Comida');
    assert.equal(ledger.expenses.at(-1).description, 'Transporte de prueba');
    const retry = { ...withRubric, amount: '2.50', operation: '0000123', note: '', category: 'Transporte' };
    const update = await share(retry);
    assert.equal(update.status, 200);
    assert.match((await update.json()).message, /Rubro guardado/);
    assert.equal(ledger.expenses[0].category, 'Transporte');
    assert.equal(ledger.expenses[0].description, 'Almuerzo');
    assert.equal((await share({ ...retry, category: 'Comida' })).status, 200);
    assert.equal(ledger.expenses[0].category, 'Transporte');
    assert.equal(ledger.expenses.length, 4);
    assert.equal(writes, 6);
    assert.deepEqual(ledger.cardTxns, [{ id: 'existing-card' }]);
    delete ledger.yapeShortcutKeys[account];
    assert.equal((await share()).status, 401);
    assert.equal((await list()).status, 401);
});

test('a Yape image attaches once and only authorized accounts can view it', async t => {
    const originalAllowlist = process.env.CARD_ALLOWED_EMAILS;
    const originalViewers = process.env.YAPE_EVIDENCE_ALLOWED_EMAILS;
    process.env.CARD_ALLOWED_EMAILS = 'owner@example.test, alternate@example.test';
    process.env.YAPE_EVIDENCE_ALLOWED_EMAILS = 'reader@example.test';
    t.after(() => {
        if (originalAllowlist === undefined) delete process.env.CARD_ALLOWED_EMAILS;
        else process.env.CARD_ALLOWED_EMAILS = originalAllowlist;
        if (originalViewers === undefined) delete process.env.YAPE_EVIDENCE_ALLOWED_EMAILS;
        else process.env.YAPE_EVIDENCE_ALLOWED_EMAILS = originalViewers;
    });
    const owner = 'receipt-owner';
    const account = applePay.digest(owner);
    const key = `cm_yp1.${account}.${'a'.repeat(43)}`;
    const storedId = 'private-drive-file-id';
    const jpeg = Buffer.from('ffd8ffe000044a46ffd9', 'hex');
    let driveImage = jpeg;
    let ledger = { yapeShortcutKeys: { [account]: applePay.digest(key) }, categories: ['Comida', 'Otros'] };
    let retryWrite = false;
    let failUpload = false;
    let uploadCount = 0;
    let fetchCount = 0;
    const deleted = [];
    const files = [];
    const drive = {
        async uploadImage(image, mime, name, properties) {
            assert.deepEqual(image, jpeg);
            assert.equal(mime, 'image/jpeg');
            uploadCount++;
            if (failUpload) throw new Error('Drive unavailable');
            files.push({ id: storedId, name, owner: properties.yapeOwner });
            return storedId;
        },
        async findYapeReceipt(prefix) {
            return files.find(file => file.name.startsWith(prefix)) ?? null;
        },
        async fetchImage(fileId) {
            assert.equal(fileId, storedId);
            fetchCount++;
            return { data: driveImage, mimeType: 'image/jpeg' };
        },
        async deleteImage(fileId) { deleted.push(fileId); },
    };
    const { POST } = load('app/api/yape-shortcut/route.ts', {
        '@/lib/applePay': applePay,
        '@/lib/drive': drive,
        '@/lib/yapeExpenses': yapeExpenses,
        '@/lib/yapeEvidence': yapeEvidence,
        '@/lib/yapeShortcut': yapeShortcut,
        '@/lib/yapeOcr': yapeOcr,
        '@/lib/ledgerDatabase': {
            ledgerDatabaseConfigured: () => true,
            async ledgerDatabase(path, options) {
                if (path) return Response.json(ledger.yapeShortcutKeys[account]);
                if (options.method === 'PUT') {
                    if (retryWrite) {
                        retryWrite = false;
                        return new Response(null, { status: 412 });
                    }
                    ledger = JSON.parse(options.body);
                }
                return Response.json(ledger, { headers: { etag: '"ledger"' } });
            },
        },
    });
    const send = body => POST(new Request('http://localhost/api/yape-shortcut', {
        method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body),
    }));
    const original = {
        direction: '¡Yapeaste', amount: '12.00', recipient: 'Negocio*', date: '14 dic. 2026',
        operation: '0000234', category: 'Comida', version: '5',
    };
    assert.equal((await send(original)).status, 201);
    const evidence = { ...original, category: 'Otros', version: '6', image: jpeg.toString('base64') };
    assert.equal((await send({ ...evidence, image: 'invalid' })).status, 400);
    retryWrite = true;
    const attached = await send(evidence);
    assert.equal(attached.status, 200);
    assert.match((await attached.json()).message, /Comprobante añadido/);
    assert.equal(ledger.expenses.length, 1);
    assert.equal(ledger.expenses[0].category, 'Comida');
    assert.equal(uploadCount, 1);
    assert.deepEqual(deleted, []);
    const [url] = ledger.expenses[0].imageUrls;
    assert.ok(!url.includes(storedId));
    assert.equal((await send(evidence)).status, 200);
    assert.equal(uploadCount, 1);
    failUpload = true;
    assert.equal((await send({ ...evidence, operation: '0000235' })).status, 503);
    assert.equal(ledger.expenses.length, 1);
    failUpload = false;
    assert.equal((await send({ ...evidence, operation: '0000235' })).status, 201);
    assert.equal(ledger.expenses.at(-1).imageUrls.length, 1);
    const bcp = { version: '7', bcpText: bcpCharge, category: 'Otros', image: jpeg.toString('base64') };
    const bcpResult = await send(bcp);
    assert.equal(bcpResult.status, 201);
    assert.equal(ledger.expenses.at(-1).amount, 12.2);
    assert.equal(ledger.expenses.at(-1).description, 'APPLE.COM/BILL');
    assert.equal(ledger.expenses.at(-1).wallet, 'bcp');
    assert.equal(ledger.expenses.at(-1).source, 'bcp-shortcut');
    assert.equal(ledger.expenses.at(-1).imageUrls.length, 1);
    const duplicate = await send({ ...bcp, bcpText: bcpCharge.replace('00012345', '12345') });
    assert.equal(duplicate.status, 200);
    assert.equal(ledger.expenses.length, 3);
    // Un yapeo que el atajo mandó por la rama BCP se guarda como Yape, con su comprobante.
    const yapeViaBcp = ['iYapeaste!', 'S/ 7.50', 'Negocio*', '15 dic. 2026', 'Nro. de operación', '0000999'].join('\n');
    const viaBcp = await send({ ...bcp, bcpText: yapeViaBcp });
    assert.equal(viaBcp.status, 201);
    assert.equal(ledger.expenses.at(-1).amount, 7.5);
    assert.equal(ledger.expenses.at(-1).wallet, 'yape');
    assert.equal(ledger.expenses.at(-1).source, 'yape-shortcut');
    assert.equal(ledger.expenses.at(-1).imageUrls.length, 1);
    ledger.expenses.pop();
    // «Automático»: sin historial queda por clasificar; con historial repite el rubro.
    const count = ledger.expenses.length;
    const plinText = op => ['Pagaste con Plin', 'Persona Prue***', 'S/ 5.00', '15 dic. 2026', 'N° de operación', op].join('\n');
    const unknown = await send({ ...bcp, bcpText: plinText('1111111'), category: 'Automático' });
    assert.equal(unknown.status, 201);
    assert.match((await unknown.json()).message, /Por clasificar.*Elige su rubro/);
    assert.equal(ledger.expenses.at(-1).category, 'Por clasificar');
    // El usuario lo clasifica y cambia la descripción en la app.
    Object.assign(ledger.expenses.at(-1), { category: 'Comida', description: 'Almuerzo editado' });
    const known = await send({ ...bcp, bcpText: plinText('2222222'), category: 'Automático' });
    assert.match((await known.json()).message, /guardado en Comida/);
    assert.equal(ledger.expenses.at(-1).category, 'Comida');
    assert.ok(!ledger.categories.includes('Automático'));
    ledger.expenses.length = count;
    // Atajo de un solo gesto (versión 8): guarda solo si está seguro del rubro; si no, pregunta sin guardar.
    const oneTap = (text, category) => send({ version: '8', text, image: jpeg.toString('base64'), ...(category ? { category } : {}) });
    const yapeText = (name, op) => ['¡Yapeaste!  Compartir', 'S/ 11', name, '23 dic. 2026 | 1:42 p.m.', 'CÓDIGO DE SEGURIDAD', '8 5 2',
        'DATOS DE LA TRANSACCIÓN', 'Nro. de operación', op, 'Nuevo Yapeo', 'Más en Yape Nuevo', 'S/10 DSCTO.'].join('\n');
    const screen = async response => { const url = new URL((await response.json()).url); assert.equal(url.pathname, '/guardado.html'); return Object.fromEntries(new URLSearchParams(url.hash.slice(1))); };
    const uploads = uploadCount;
    const ask = await oneTap(yapeText('Vecina Nue*', '3333331'));
    assert.equal(ask.status, 200);
    assert.deepEqual(await ask.json(), { message: '¿Rubro para S/ 11.00 · Yapeo - Vecina Nue?', categories: ['Comida', 'Otros', 'Por clasificar'] });
    assert.equal(ledger.expenses.length, count);
    assert.equal(uploadCount, uploads);
    const chosen = await oneTap(yapeText('Vecina Nue*', '3333331'), 'Comida');
    assert.equal(chosen.status, 201);
    assert.deepEqual(await chosen.json(), { message: '✅ S/ 11.00 · Yapeo - Vecina Nue\nGuardado en Comida' });
    assert.equal(ledger.expenses.at(-1).imageUrls.length, 1);
    const direct = await oneTap(plinText('4444441').replace('Persona Prue', 'Vecina Nue'));
    assert.deepEqual([direct.status, await direct.json()], [201, { message: '✅ S/ 5.00 · Plin - Vecina Nue\nGuardado en Comida' }]);
    assert.equal(ledger.expenses.at(-1).wallet, 'plin');
    const repeated = await oneTap(plinText('4444441').replace('Persona Prue', 'Vecina Nue'));
    const again = await repeated.json();
    const day = ledger.expenses.at(-1).date;
    assert.deepEqual(again, { message: `S/ 5.00 · Plin - Vecina Nue\nYa estaba en Comida, ${day.slice(8)}/${day.slice(5, 7)}` });
    // Si el monto se cambió a mano en la app, dice con cuál está guardado.
    ledger.expenses.at(-1).amount = 6;
    assert.match((await (await oneTap(plinText('4444441').replace('Persona Prue', 'Vecina Nue'))).json()).message, /^S\/ 6\.00 .*\nYa estaba en Comida/);
    // Borrado en la app: pregunta y, si se confirma con un rubro, lo vuelve a guardar una sola vez.
    ledger.expenses.pop();
    const before = [ledger.expenses.length, uploadCount];
    const gone = await (await oneTap(plinText('4444441').replace('Persona Prue', 'Vecina Nue'))).json();
    assert.match(gone.message, /no está en tu historial/);
    assert.ok(gone.categories.includes('Comida'));
    assert.deepEqual([ledger.expenses.length, uploadCount], before);
    for (const status of [201, 200]) {
        assert.equal((await oneTap(plinText('4444441').replace('Persona Prue', 'Vecina Nue'), 'Comida')).status, status);
        assert.equal(ledger.expenses.length, before[0] + 1);
    }
    // Con rubros distintos en sus últimos pagos vuelve a preguntar, y se puede dejar para después.
    assert.equal((await oneTap(yapeText('Vecina Nue*', '3333332'), 'Otros')).status, 201);
    assert.ok((await (await oneTap(yapeText('Vecina Nue*', '3333333'))).json()).categories);
    assert.equal((await oneTap(yapeText('Vecina Nue*', '3333333'), 'Por clasificar')).status, 201);
    assert.equal(ledger.expenses.at(-1).category, 'Por clasificar');
    assert.ok((await (await oneTap(yapeText('Vecina Nue*', '3333333'))).json()).categories, 'uno por clasificar vuelve a preguntar');
    const categorized = await oneTap(yapeText('Vecina Nue*', '3333333'), 'Comida');
    assert.equal(categorized.status, 200);
    assert.deepEqual(await categorized.json(), { message: '✅ S/ 11.00 · Yapeo - Vecina Nue\nRubro actualizado: Comida' });
    assert.equal(ledger.expenses.at(-1).category, 'Comida');
    assert.equal((await oneTap(yapeText('Vecina Nue*', '3333334'), 'Inventado')).status, 409);
    const strange = await oneTap('Hola\nesto no es una constancia');
    assert.equal(strange.status, 400);
    assert.equal((await screen(strange.clone())).e, 'error');
    assert.match((await strange.json()).message, /No reconocí la constancia/);
    ledger.expenses.length = count;

    const proxy = load('app/api/comprobantes/[id]/route.ts', {
        sharp: { default: require('sharp') },
        '@/lib/applePay': applePay,
        '@/lib/drive': drive,
        '@/lib/yapeEvidence': yapeEvidence,
        '@/lib/yapeShortcut': yapeShortcut,
        '@/lib/verifyToken': { verifyEmailUser: async authorization => authorization
            ? { sub: authorization, email: `${authorization}@example.test` } : null },
    });
    const params = { params: Promise.resolve({ id: url.split('/').at(-1) }) };
    const request = sub => new Request(`http://localhost${url}`, sub ? { headers: { authorization: sub } } : {});
    assert.equal((await proxy.GET(request(), params)).status, 401);
    assert.equal((await proxy.GET(request('another-user'), params)).status, 403);
    assert.equal(fetchCount, 0);
    const photo = await proxy.GET(request(owner), params);
    assert.match(photo.headers.get('Cache-Control'), /private, no-store/);
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), jpeg);
    const alternate = await proxy.GET(request('alternate'), params);
    assert.equal(alternate.status, 200);
    assert.deepEqual(Buffer.from(await alternate.arrayBuffer()), jpeg);
    assert.equal((await proxy.DELETE(request('alternate'), params)).status, 404);
    const historic = 'yape~1~' + 'a'.repeat(82);
    files.push({ id: storedId, name: yapeEvidence.yapeEvidenceFilePrefix(historic) + 'original.jpg' });
    assert.equal((await proxy.GET(request('alternate'), { params: Promise.resolve({ id: historic }) })).status, 200);
    assert.equal((await proxy.GET(request('reader'), params)).status, 200);
    assert.equal((await proxy.GET(request('reader'), { params: Promise.resolve({ id: historic }) })).status, 200);
    assert.equal((await proxy.DELETE(request('reader'), params)).status, 404);
    assert.equal(yapeShortcut.isAllowedYapeAccount('reader@example.test'), false);
    const sharp = require('sharp');
    driveImage = await sharp({ create: { width: 1200, height: 2400, channels: 3, background: '#fff' } }).jpeg().toBuffer();
    const previewRequest = sub => new Request(`http://localhost${url}?preview=1`, sub ? { headers: { authorization: sub } } : {});
    assert.equal((await proxy.GET(previewRequest(), params)).status, 401);
    const preview = await proxy.GET(previewRequest(owner), params);
    assert.equal(preview.headers.get('Content-Type'), 'image/webp');
    assert.match(preview.headers.get('Cache-Control'), /private, no-store/);
    const previewBytes = Buffer.from(await preview.arrayBuffer());
    assert.ok(previewBytes.length < driveImage.length);
    const dimensions = await sharp(previewBytes).metadata();
    assert.deepEqual([dimensions.width, dimensions.height], [480, 960]);
    const originalPhoto = await proxy.GET(request(owner), params);
    assert.deepEqual(Buffer.from(await originalPhoto.arrayBuffer()), driveImage);
    assert.equal((await proxy.DELETE(request(owner), params)).status, 200);
    assert.deepEqual(deleted, [storedId]);
});

test('the mobile app refreshes an expired session before decoding a private receipt for display', async () => {
    const source = fs.readFileSync('public/app.js', 'utf8');
    const http = [];
    const context = vm.createContext({
        fetch: async (url, options) => {
            http.push({ url, token: options.headers.Authorization, cache: options.cache });
            return http.length === 1 ? new Response(null, { status: 401 })
                : new Response('photo', { headers: { 'Content-Type': 'image/jpeg' } });
        },
        FileReader: class {
            async readAsDataURL(blob) {
                assert.equal(await blob.text(), 'photo');
                this.result = 'data:image/jpeg;base64,cGhvdG8=';
                this.onload();
            }
        },
    });
    vm.runInContext(source.slice(source.indexOf('async function fetchPrivateYapeReceipt('), source.indexOf('function setReceiptImage(')), context);
    const url = '/api/comprobantes/yape~1~private-photo';
    const result = await context.fetchPrivateYapeReceipt(url, { getIdToken: async refresh => refresh ? 'renewed' : 'old' });
    assert.equal(result, 'data:image/jpeg;base64,cGhvdG8=');
    assert.deepEqual(http, [
        { url, token: 'Bearer old', cache: 'no-store' },
        { url, token: 'Bearer renewed', cache: 'no-store' },
    ]);
});

test('the service worker leaves private Yape receipts and authenticated GETs out of its cache', () => {
    const events = {};
    const origin = 'https://example.test';
    vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
        self: { location: { origin }, addEventListener: (name, listener) => { events[name] = listener; } },
        URL,
    });
    for (const request of [
        new Request(`${origin}/api/comprobantes/yape~1~private-photo`),
        new Request(`${origin}/api/comprobantes/yape~2~private-photo`),
        new Request(`${origin}/Guardar%20gasto.shortcut?v=3`),
        new Request(`${origin}/guardado.html`),
        new Request(`${origin}/api/comprobantes/any-photo`, { headers: { Authorization: 'Bearer session' } }),
    ]) {
        events.fetch({ request, respondWith: () => assert.fail('Private requests should go directly to the network') });
    }
    const page = fs.readFileSync('public/index.html', 'utf8');
    const appScript = page.match(/src="(app\.js\?v=\d+)"/)[1];
    assert.ok(fs.readFileSync('public/sw.js', 'utf8').includes(appScript));
});

test('recent visible private receipts are prefetched once and reused when the detail opens', async () => {
    const source = fs.readFileSync('public/app.js', 'utf8');
    const calls = [];
    const user = { uid: 'signed-in-user' };
    const url = i => `/api/comprobantes/yape~2~receipt-${i}`;
    const expenses = [{ imageUrls: [url(1), url(2), url(3), url(4)] }];
    const context = vm.createContext({
        window: {}, currentUser: user, expenses,
        document: { visibilityState: 'visible' },
        dayExps: () => expenses,
        isPrivateYapeReceipt: value => value?.startsWith('/api/comprobantes/yape~'),
        requestIdleCallback: callback => callback(),
    });
    vm.runInContext(source.slice(source.indexOf('const preloadedReceiptUrls'), source.indexOf('// ====== DAILY VIEW ======')), context);
    context.fetchPrivateYapeReceipt = async (preview, account) => { calls.push([preview, account.uid]); return 'preview'; };
    context.window.preloadRecentReceipts(['2026-12-14']);
    assert.equal(await context.fetchReceiptPreview(url(1), user), 'preview');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [1, 2, 3, 4].map(i => [url(i) + '?preview=1', user.uid]));
    context.currentUser = null;
    context.window.preloadRecentReceipts(['2026-12-14']);
    assert.equal(calls.length, 4);
});

test('pausing Yape email stops both scheduled and foreground imports before accessing Gmail', async () => {
    const variables = {
        YAPE_EMAIL_SYNC_ENABLED: 'false',
        CRON_SECRET: 'fake-cron',
        CARD_ALLOWED_EMAILS: 'account@example.test',
        YAPE_EMAIL_MAILBOX: 'mailbox@example.test',
        YAPE_EMAIL_SENDER: 'notificaciones@yape.pe',
        YAPE_EMAIL_START_AT: '2026-12-13T00:00:00Z',
    };
    const before = Object.fromEntries(Object.keys(variables).map(key => [key, process.env[key]]));
    try {
        Object.assign(process.env, variables);
        const route = load('app/api/yape-emails/route.ts', {
            '@/lib/ledgerDatabase': { ledgerDatabaseConfigured: () => true },
            '@/lib/syncYapeEmails': { syncYapeEmails: async () => { throw Error('Gmail must not be queried'); } },
            '@/lib/verifyToken': { verifyEmailUser: async () => ({ email: variables.CARD_ALLOWED_EMAILS }) },
        });
        const url = 'http://localhost/api/yape-emails';
        const scheduled = await route.GET(new Request(url, { headers: { authorization: 'Bearer fake-cron' } }));
        const foreground = await route.POST(new Request(url, { method: 'POST', headers: { authorization: 'Bearer fake-session' } }));
        assert.equal(scheduled.status, 200);
        assert.equal(foreground.status, 200);
        assert.deepEqual(await scheduled.json(), { enabled: false });
        assert.deepEqual(await foreground.json(), { enabled: false });
    } finally {
        for (const [name, value] of Object.entries(before)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
});

test('Plin de Scotiabank: lee «Pagaste con Plin» sin año y con el número de operación con puntos', () => {
    const text = ['Constancia', 'plin', 'Pagaste con Plin', 'Persona Prue***', 'S/ 28.00', 'Fecha y hora',
        '19 dic., 09:17 a. m.', 'Origen', 'Cta. Free', '*** ***1111', 'Destino', '*** *** 222', 'Yape',
        'Comisión', 'Gratis', 'N° de operación', '123.456.789.0123', 'Enviamos el detalle de la operación a:'].join('\n');
    const fields = { version: '7', bcpText: text, category: 'Viajes' };
    assert.equal(yapeShortcut.isPlinShortcutReceipt(fields), true);
    assert.equal(yapeShortcut.isPlinShortcutReceipt({ bcpText: bcpTransfer }), false);
    assert.deepEqual(yapeShortcut.parsePlinShortcutReceipt(fields, new Date('2026-12-19T15:00:00Z')).payment, {
        amount: 28, date: '2026-12-19', operationId: '1234567890123', recipient: 'Persona Prue',
        category: 'Viajes', bank: 'plin',
    });
    // Leída en enero, una constancia de diciembre es del año anterior.
    assert.equal(yapeShortcut.parsePlinShortcutReceipt(fields, new Date('2027-01-02T15:00:00Z')).payment.date, '2026-12-19');
    assert.match(yapeShortcut.parsePlinShortcutReceipt({ ...fields, category: '' }).error, /rubro/);
    assert.match(yapeShortcut.parsePlinShortcutReceipt({ ...fields, bcpText: text.replace('N° de operación', '') }).error, /operación/);
});

test('Plin se guarda con el método Plin y no se duplica', () => {
    const payment = { amount: 28, date: '2026-12-19', operationId: '1234567890123', recipient: 'Persona Prue', category: 'Viajes', bank: 'plin' };
    const first = appendYapeExpenses({ categories: ['Viajes'] }, [payment]);
    assert.equal(first.imported, 1);
    const row = first.data.expenses[0];
    assert.equal(row.wallet, 'plin');
    assert.equal(row.source, 'plin-shortcut');
    assert.match(row.id, /^pl_/);
    assert.equal(appendYapeExpenses(first.data, [payment]).data, null);
});


test('las expresiones del servidor son las mismas del atajo', () => {
    const out = require('node:child_process').execFileSync('python3', ['-I', '-c',
        'import json,runpy;m=runpy.run_path("scripts/build-yape-shortcut.py",run_name="x");'
        + 'print(json.dumps({k:m[k] for k in ["OUTGOING","CURRENCY","DATE","END_OF_NOTE","SHARE_LABEL","OPERATION_LABEL"]}))'], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(out), { ...yapeOcr.PY });
});

test('un yapeo que el atajo manda por la rama BCP («iYapeaste» del OCR) se lee como Yape', () => {
    const text = ['iYapeaste!', 'Compartir', 'S/ 28.50', 'Negocio de prueba*', '19 dic. 2026 - 09:17 a. m.',
        'Almuerzo', 'CÓDIGO DE SEGURIDAD', '123', 'Datos de la transacción', 'Nro. de operación', '00012345'].join('\n');
    assert.equal(yapeOcr.looksLikeYapeReceipt(text), true);
    assert.equal(yapeOcr.looksLikeYapeReceipt(bcpTransfer), false);
    const fields = yapeOcr.readYapeOcr(text);
    assert.equal(fields.amount, '28.50');
    assert.equal(fields.operation, '00012345');
    assert.deepEqual(yapeShortcut.parseYapeShortcutReceipt({ version: '6', ...fields, category: 'Viajes' }).payment, {
        amount: 28.5, recipient: 'Negocio de prueba*', date: '2026-12-19', operationId: '00012345', note: 'Almuerzo', category: 'Viajes',
    });
    assert.equal(yapeOcr.readYapeOcr(text.replace('S/ 28.50', 'S/ 1,200.00')).amount, '1200.00');
    assert.equal(yapeOcr.looksLikeYapeReceipt(text.replace('iYapeaste!', 'Pago enviado')), true);
    // Formatos de monto que el OCR deforma.
    const amountOf = line => yapeOcr.readYapeOcr(yapeOcr.yapeOcrText(text.replace('S/ 28.50', line))).amount;
    assert.equal(amountOf('S/ 28 50'), '28.50');
    assert.equal(amountOf('S/ 28⁵⁰'), '28.50');
    assert.equal(amountOf('$/ 28.50'), '28.50');
    assert.equal(amountOf('S/ 2 8.50'), '28.50');
    assert.equal(amountOf('S/ 28'), '28');
    assert.equal(yapeOcr.ocrShape('S/ 28.50 Café'), 'a/ 99.99 aaaa');
});

test('el rubro automático reconoce a la misma persona entre Yape, Plin y BCP', () => {
    const history = { id: 'a', date: '2026-12-10', amount: 5, category: 'Viajes', wallet: 'yape', description: 'Pasaje', yapeRecipient: 'persona prue*' };
    const base = { amount: 28, date: '2026-12-19', recipient: 'Persona Prue', bank: 'plin' };
    const category = (ledger, payment) => appendYapeExpenses({ categories: ['Viajes', 'Comida'], ...ledger }, [payment]).category;
    assert.equal(category({ expenses: [history] }, { ...base, operationId: '1234567' }), 'Viajes');
    assert.equal(category({ expenses: [history] }, { ...base, operationId: '1234567', category: 'Comida' }), 'Comida');
    assert.equal(category({ expenses: [history] }, { ...base, operationId: '1234567', recipient: 'Otra Persona' }), 'Por clasificar');
    // Un nombre genérico no identifica a nadie.
    const generic = { ...history, wallet: 'bcp', yapeRecipient: undefined, bankRecipient: 'cargo bcp', description: 'Cargo BCP' };
    assert.equal(category({ expenses: [generic] }, { ...base, bank: 'bcp', operationId: '1234567', recipient: 'Cargo BCP' }), 'Por clasificar');
});

test('el atajo de un solo gesto enlaza bien sus acciones y no trae ninguna clave', () => {
    const flow = JSON.parse(require('node:child_process').execFileSync('python3', ['-I', '-c',
        'import json,runpy;print(json.dumps(runpy.run_path("scripts/build-one-tap-shortcut.py",run_name="x")["workflow"]()))'], { encoding: 'utf8' }));
    const actions = flow.WFWorkflowActions;
    const seen = new Set();
    for (const { WFWorkflowActionParameters: parameters } of actions) {
        const used = [...JSON.stringify(parameters).matchAll(/"OutputUUID": ?"([^"]+)"/g)].map(match => match[1]);
        assert.ok(used.every(id => seen.has(id)), 'solo usa resultados de acciones anteriores');
        if (parameters.UUID) seen.add(parameters.UUID);
    }
    const question = flow.WFWorkflowImportQuestions[0];
    assert.equal(actions[question.ActionIndex].WFWorkflowActionParameters.WFTextActionText, 'PEGA_AQUI_LA_CLAVE_DE_GUARDAR_EN_CUENTA');
    assert.ok(!/cm_yp1\./.test(JSON.stringify(flow)));
    const depth = actions.map(a => a.WFWorkflowActionParameters.WFControlFlowMode).filter(mode => mode !== undefined);
    assert.deepEqual(depth, [0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2]);
});

test('el monto es el de la constancia aunque el OCR lea mal «S/» y haya ofertas debajo', () => {
    const ads = ['Nuevo Yapeo', 'Necesito ayuda', 'Más en Yape', 'Nuevo', 'TAI LOY', 'S/50 DSCTO.', 'S/ 89.90', 'Desde S/ 29.90'];
    const yape = (line, extra = []) => ['09:39', 'S/', 'yape', ...extra, '¡Yapeaste!', 'Compartir', line, 'Tienda Pru*', '23 dic. 2026 | 8:40 p.m.',
        'CÓDIGO DE SEGURIDAD', '2', '5', '0', 'DATOS DE LA TRANSACCIÓN', 'Nro. de operación', '00123456', ...ads].join('\n');
    const read = text => yapeShortcut.parseYapeShortcutReceipt({ version: '6', ...yapeOcr.readYapeOcr(yapeOcr.yapeOcrText(text)), category: 'Comida' });
    for (const line of ['S/ 12.50', 'S/12.50', 'S/\n12.50', '12.50', '$ 12.50', '$/ 12.50', '8/ 12.50', '8/12.50', 'S 12.50', 'SI12.50',
        'Sl 12.50', "S' 12.50", '§/ 12.50', 'S/ 12 50', 'S/ 12,50', 'S/ 12.5O', 'S/ 12⁵⁰', 'S/ 12.50 <']) {
        assert.equal(read(yape(line)).payment?.amount, 12.5, line);
        assert.equal(read(yape(line, ['S/10 DSCTO.'])).payment?.amount, 12.5, 'oferta arriba: ' + line);
    }
    assert.equal(read(yape('S/ 1,200.00')).payment.amount, 1200);
    // Sin monto legible se avisa: nunca se toma el del anuncio.
    for (const line of ['', 'S/', '¿?']) assert.match(read(yape(line)).error, /importe/);

    const bcp = line => ['BCP', '¡Transferencia exitosa!', line, 'Jueves, 17 diciembre 2026 - 07:10 a.m.', 'Desde', 'Cuenta 1111',
        'Enviado a', 'Cuenta de viaje', 'Número de operación', '00123456', ...ads].join('\n');
    const charge = line => ['TIENDA', 'Monto enviado', line, 'Domingo, 13 diciembre 2026', 'Número de operación', '00012345', ...ads].join('\n');
    const plin = line => ['Pagaste con Plin', 'Persona Prue***', line, '19 dic. 2026', 'N° de operación', '123.456.789', ...ads].join('\n');
    const readers = [
        text => yapeShortcut.parseBcpShortcutReceipt({ bcpText: bcp(text), category: 'Otros' }),
        text => yapeShortcut.parseBcpShortcutReceipt({ bcpText: charge(text), category: 'Otros' }),
        text => yapeShortcut.parsePlinShortcutReceipt({ bcpText: plin(text), category: 'Otros' }),
    ];
    for (const parse of readers) {
        for (const line of ['S/ 12.50', '$/ 12.50', 'SI 12.50', 'S/10 DSCTO.\nS/ 12.50']) assert.equal(parse(line).payment?.amount, 12.5, line);
        for (const line of ['', 'US$ 12.50', 'US$/ 12.50']) assert.match(parse(line).error, /monto/);
    }
    assert.equal(readers[2]('S/10 DSCTO.\nS/ 12.50').payment.recipient, 'Persona Prue');
});

test('el nombre y la fecha se leen aunque el OCR confunda los iconos de la constancia', () => {
    const rest = ['CÓDIGO DE SEGURIDAD', '2', '5', '0', 'DATOS DE LA TRANSACCIÓN', 'Nro. de celular', '*** *** 111',
        'Destino', 'Yape', 'Nro. de operación', '00123456', 'Nuevo Yapeo', 'Más en Yape', 'S/10 DSCTO.'];
    const read = (...middle) => yapeShortcut.parseYapeShortcutReceipt({ version: '6', category: 'Comida',
        ...yapeOcr.readYapeOcr(yapeOcr.yapeOcrText(['¡Yapeaste!', ...middle, ...rest].join('\n'))) });
    const names = ['Persona Pru*', 'Ana*', 'Tienda 24 S.A.C.', 'Compañía Ñandú*'];
    const amounts = ['S/ 12.50', '$ 12.50', '8/12.50', 'SI12.50', 'S/\n12.50'];
    const dates = ['23 dic. 2026 | 8:40 p.m.', '白 23 dic. 2026 | © 8:40 p.m.', '8 23 dic. 2026 | 8:40 p.m.', 'E3 23 dic. 2026', 'Cal 23 dic. 2026',
        '4\n23 dic. 2026', '8:40 p.m.\n23 dic. 2026', '1 | © 8:40 p.m.\n23 dic. 2026', '<\n23 dic. 2026', '23dic.2026 | 8:40 p.m.', '23 dic. 2O26', '23/12/2026'];
    for (const name of names) for (const amount of amounts) for (const date of dates) for (const middle of [
        ['Compartir', amount, name, date], [amount, 'Compartir', name, date], [name, amount, date],
    ]) {
        const { payment } = read(...middle);
        assert.deepEqual([payment?.amount, payment?.recipient, payment?.date, payment?.operationId], [12.5, name, '2026-12-23', '00123456'], middle.join(' ⏎ '));
    }
    assert.equal(read('Compartir', 'S/ 12.50 Persona Pru*', '23 dic. 2026').payment.recipient, 'Persona Pru*');
    const below = read('Compartir', 'S/ 12.50', '23 dic. 2026 | 8:40 p.m.', 'Persona Pru*').payment;
    assert.deepEqual([below.recipient, below.note], ['Persona Pru*', undefined]);
    assert.equal(read('Compartir', 'S/ 12.50', 'Persona Pru*', '23 dic. 2026 | 8:40 p.m.', 'Gaseosa').payment.note, 'Gaseosa');
    // Sin nombre legible no se pierde el pago, y ese nombre genérico nunca decide el rubro.
    const unnamed = read('Compartir', 'S/ 12.50', '23 dic. 2026').payment;
    assert.deepEqual([unnamed.amount, unnamed.recipient], [12.5, 'Yapeo']);
    const { category, ...details } = unnamed;
    const past = { id: 'yp_x', date: '2026-12-20', amount: 5, category: 'Comida', wallet: 'yape', description: 'Yapeo', yapeRecipient: 'yapeo' };
    assert.equal(appendYapeExpenses({ expenses: [past], categories: [category] }, [details]).needsCategory, true);
});
