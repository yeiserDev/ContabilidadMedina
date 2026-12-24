/* Pagos fijos: descubre qué se paga todos los meses, qué ya se pagó este mes y
   qué falta. Los cálculos (FixedMath) no tocan el DOM y se prueban en
   tests/fixed.test.cjs; no hay ninguna lista guardada, se deduce de los gastos.
   Lo único que se guarda es lo que el usuario quita (`fixedPays.hidden`) y lo
   que agrega a mano (`reminders`, los recordatorios de siempre). */
(() => {
    'use strict';

    /* ---------- Cálculos puros ---------- */
    const DAY = 86_400_000;
    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    // Palabras que no dicen QUÉ se pagó: verbos, enlaces, billeteras y fechas.
    const EMPTY = new Set(['pago', 'pagos', 'pagar', 'pague', 'pagado', 'gasto', 'gastos', 'compra', 'recibo', 'factura', 'mes', 'mensual', 'mensualidad', 'del', 'las', 'los', 'por', 'para', 'con', 'una', 'uno',
        'yape', 'yapeo', 'plin', 'transferencia', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'set', 'setiembre', 'oct', 'nov', 'dic', ...MESES]);
    // Servicios que casi siempre son mensuales: bastan dos meses para reconocerlos.
    const SERVICES = new Set(['internet', 'luz', 'agua', 'gas', 'cable', 'telefono', 'celular', 'claro', 'movistar', 'entel', 'bitel', 'win', 'alquiler', 'gimnasio', 'gym', 'smartfit', 'colegio', 'universidad', 'pension',
        'seguro', 'netflix', 'spotify', 'disney', 'hbo', 'prime', 'youtube', 'icloud', 'chatgpt', 'claude', 'suscripcion', 'contador', 'mantenimiento']);
    // Lo de todos los días: aunque se repita, no es un pago que haya que esperar.
    const DAILY = new Set(['almuerzo', 'cena', 'desayuno', 'comida', 'menu', 'pollo', 'pizza', 'cafe', 'snack', 'pan', 'mercado', 'supermercado', 'bodega', 'tienda', 'taxi', 'bus', 'pasaje', 'pasajes', 'uber', 'gasolina',
        'petroleo', 'combustible', 'grifo', 'peaje', 'farmacia', 'ropa', 'regalo', 'salida', 'transporte', 'personal']);
    const words = s => [...new Set(norm(s).split(' ').filter(w => w.length > 2 && !/^\d+$/.test(w) && !EMPTY.has(w)))];
    // "Alquiler - Yape a Persona" → "Alquiler"; "Yape a Persona" → sin nota.
    const noteOf = d => { const s = String(d || ''); return /^\s*(yape|plin)\s+a\s/i.test(s) ? '' : s.split(/\s+-\s+(?:yape|plin)\s+a\s/i)[0]; };

    const pad = n => String(n).padStart(2, '0');
    const monthNo = d => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1;
    const dueIn = (m, day) => { const y = Math.floor(m / 12), mm = m % 12; return `${y}-${pad(mm + 1)}-${pad(Math.min(day, new Date(Date.UTC(y, mm + 1, 0)).getUTCDate()))}`; };
    const gapDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
    const median = a => { const s = [...a].sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
    const round2 = n => Math.round(n * 100) / 100;
    // El 31 y el 1 son vecinos: la distancia entre días da la vuelta al mes.
    const dayGap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 30.4 - Math.min(d, 30.4)); };
    /** Mes al que corresponde un pago: el del vencimiento más cercano (el 30 puede ser el pago del 1). */
    function monthOf(date, day) {
        const m = monthNo(date);
        return [m - 1, m, m + 1].reduce((best, k) => Math.abs(gapDays(dueIn(k, day), date)) < Math.abs(gapDays(dueIn(best, day), date)) ? k : best, m);
    }

    /** Gastos, depósitos y consumos de la tarjeta en una sola forma. Un consumo que
     *  también está como gasto (Apple Pay con esa tarjeta) no se cuenta dos veces. */
    function ledger(expenses, deposits, cardTxns) {
        const ok = x => x && x.date && +x.amount > 0;
        const list = (expenses || []).filter(ok).map((x, i) => ({ id: x.id, type: 'expense', order: i, date: x.date, amount: +x.amount, currency: 'PEN', description: x.description || '', label: window.expenseName?.(x), category: x.category || '', wallet: x.wallet || 'efectivo' }));
        const twin = (d, amount) => list.some(e => e.type === 'expense' && Math.abs(e.amount - amount) < .005 && Math.abs(gapDays(e.date, d)) <= 2 && /applepay|scotiabank/.test(e.wallet));
        const card = (cardTxns || []).filter(t => ok(t) && t.kind === 'consumo' && t.status !== 'review' && !(t.currency !== 'USD' && twin(t.date, +t.amount)))
            .map((t, i) => ({ id: t.id, type: 'card', order: i, date: t.date, amount: +t.amount, currency: t.currency === 'USD' ? 'USD' : 'PEN', description: t.merchant || '', category: 'Tarjeta', wallet: 'scotiabank' }));
        const dep = (deposits || []).filter(ok).map((x, i) => ({ id: x.id, type: 'deposit', order: i, date: x.date, amount: +x.amount, currency: 'PEN', description: x.description || `Depósito ${x.type || ''}`.trim(), category: '', wallet: '' }));
        return [...list, ...card, ...dep];
    }

    /** Todas las formas de agrupar un gasto; gana la que mejor explique un pago mensual. */
    function keysOf(x) {
        const out = [], full = words(x.description), note = words(noteOf(x.description));
        note.filter(w => SERVICES.has(w)).forEach(w => out.push('s:' + w));
        if (note.length) out.push('n:' + [...note].sort().join(' '));
        if (full.length) out.push('d:' + [...full].sort().join(' '));
        if (x.category && !/por clasificar|diario|tarjeta/i.test(x.category)) out.push('c:' + norm(x.category));
        return out.filter(k => !k.slice(2).split(' ').every(w => DAILY.has(w))).map(k => k + '|' + (x.currency || 'PEN'));
    }

    function readGroup(key, list, now) {
        // Lo de todos los días se descarta antes de mirar fechas y montos.
        if (list.length > 1.25 * (new Set(list.map(r => r.date.slice(0, 7))).size + 2)) return null;
        const rows = [...list].sort((a, b) => a.date.localeCompare(b.date));
        const days = rows.map(r => +r.date.slice(8));
        const day = days.reduce((best, d) => { const cost = c => days.reduce((s, x) => s + dayGap(x, c), 0); return cost(d) < cost(best) ? d : best; }, days[0]);
        const months = [...new Set(rows.map(r => monthOf(r.date, day)))].sort((a, b) => a - b);
        const service = /^s:/.test(key) || words(key.slice(2).split('|')[0]).some(w => SERVICES.has(w));
        const span = months[months.length - 1] - months[0] + 1;
        const typical = median(rows.map(r => r.amount));
        if (months.length < (service ? 2 : 3) || rows.length / months.length > 1.25 || months.length / span < .6) return null;
        if (months[months.length - 1] < now - 1 || typical < 5) return null; // dejó de pagarse
        if (rows.filter(r => dayGap(+r.date.slice(8), day) <= 7).length < rows.length * .75) return null;
        // El último puede haber subido bastante: justo eso es lo que hay que avisar.
        if (rows.filter((r, i) => Math.abs(r.amount - typical) <= typical * (i === rows.length - 1 && r.amount > typical ? 1 : .4)).length < rows.length * .75) return null;
        return { key, rows, day, months: months.length };
    }

    /** El monto que toca y si el último cambió frente a lo de siempre. */
    function amounts(rows) {
        const last = rows[rows.length - 1].amount, before = rows.slice(0, -1).slice(-5).map(r => r.amount);
        if (!before.length) return { amount: last, approx: false, change: 0 };
        const usual = median(before);
        const steady = before.every(a => Math.abs(a - usual) <= usual * .05);
        const diff = round2(last - usual);
        if (steady) return { amount: last, approx: false, change: Math.abs(diff) >= Math.max(1, usual * .05) ? diff : 0 };
        return { amount: round2(median(rows.slice(-3).map(r => r.amount))), approx: true, change: diff > usual * .3 ? diff : 0 };
    }

    function pretty(text) {
        const s = String(text || '').replace(/\s+(del|de este)\s+mes\b/i, '').replace(/^\s*pago\s+(de\s+(la\s+|el\s+)?|del\s+)?/i, '')
            .split(/\s+/).filter(w => !MESES.includes(norm(w)) && norm(w) !== 'setiembre' && !/^20\d\d$/.test(w)).join(' ').replace(/\s+(de|del|-|·)$/i, '').replace(/^[-·\s]+/, '').trim();
        const calm = s && s === s.toUpperCase() ? s.toLowerCase() : s;
        return calm ? calm[0].toUpperCase() + calm.slice(1) : '';
    }

    /**
     * items: { id, type, date, amount, currency, description, category, wallet }.
     * Devuelve los pagos fijos con su estado en el mes de `today`.
     */
    function detect(items, reminders, hidden, today) {
        const now = monthNo(today), off = new Set(hidden || []);
        const list = items.filter(x => x && x.type !== 'deposit' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date <= today && x.amount > 0 && now - monthNo(x.date) <= 12);
        const groups = new Map();
        for (const x of list) for (const k of keysOf(x)) groups.set(k, [...(groups.get(k) || []), x]);
        const rank = k => 'sndc'.indexOf(k[0]);
        const found = [...groups].map(([k, rows]) => readGroup(k, rows, now)).filter(Boolean)
            // El rubro va al final: el alquiler y una compra para la casa pueden compartirlo.
            .sort((a, b) => (a.key[0] === 'c') - (b.key[0] === 'c') || b.months - a.months || rank(a.key) - rank(b.key));
        const used = new Set(), out = [];
        for (const g of found) {
            if (g.rows.some(r => used.has(r))) {
                const left = readGroup(g.key, g.rows.filter(r => !used.has(r)), now);
                if (g.key[0] !== 'c' || !left) continue;
                Object.assign(g, left);
            }
            g.rows.forEach(r => used.add(r));
            if (off.has(g.key)) continue;
            const last = g.rows[g.rows.length - 1];
            const note = pretty(noteOf(last.description));
            const word = g.key.slice(2).split('|')[0];
            const name = g.key[0] === 'c' ? last.category : g.key[0] === 's' && (!note || note.length > 26) ? pretty(word) : note || pretty(last.description);
            out.push({ key: g.key, name, day: g.day, rows: g.rows, last, ...amounts(g.rows) });
        }
        // Los agregados a mano: se unen al detectado que hable de lo mismo.
        for (const r of reminders || []) {
            // Los tres de ejemplo que traía la app no los puso el usuario.
            if (/^r[123]$/.test(r.id) && (r.amount == null || r.amount === '')) continue;
            const mine = words(r.desc);
            const day = r.repeat === 'fin' ? 31 : Math.min(31, Math.max(1, +r.day || 1));
            const says = x => { const w = words(`${x.description} ${x.category}`); return mine.length && mine.every(m => w.includes(m)); };
            const same = out.find(p => !p.reminder && says({ description: p.name + ' ' + p.key.slice(2).split('|')[0], category: '' }));
            const amount = r.amount != null && r.amount !== '' ? +r.amount : null;
            if (same) { Object.assign(same, { reminder: r, name: r.desc, day }, amount !== null && { amount, approx: false }); continue; }
            const rows = list.filter(x => !used.has(x) && says(x) && Math.abs(gapDays(dueIn(monthOf(x.date, day), day), x.date)) <= 12).sort((a, b) => a.date.localeCompare(b.date));
            out.push({ key: 'r:' + r.id, name: r.desc, day, rows, last: rows[rows.length - 1] || null, reminder: r,
                ...(amount !== null ? { amount, approx: false, change: 0 } : rows.length ? amounts(rows) : { amount: null, approx: false, change: 0 }) });
        }
        return out.map(p => {
            const paid = [...p.rows].reverse().find(r => monthOf(r.date, p.day) === now) || null;
            const due = dueIn(now, p.day);
            return { ...p, currency: p.last?.currency || 'PEN', due, days: gapDays(today, due), paid, next: dueIn(now + 1, p.day) };
        }).sort((a, b) => !!a.paid - !!b.paid || (a.paid ? b.paid.date.localeCompare(a.paid.date) : a.due.localeCompare(b.due)));
    }

    /** Totales del mes en soles; lo que está en dólares se pasa con `rate`. */
    function totals(list, rate) {
        const pen = (n, c) => (c === 'USD' ? n * (rate || 3.75) : n);
        const t = { paid: 0, pending: 0, paidCount: 0, count: list.length, unknown: 0 };
        for (const p of list) {
            if (p.paid) { t.paid += pen(p.paid.amount, p.currency); t.paidCount++; }
            else if (p.amount != null) t.pending += pen(p.amount, p.currency);
            else t.unknown++;
        }
        t.paid = round2(t.paid); t.pending = round2(t.pending);
        return t;
    }

    window.FixedMath = { ledger, detect, totals, monthOf, words, norm, noteOf };
    if (typeof document === 'undefined' || !document.getElementById('fixedModal')) return;

    /* ---------- Pantalla ---------- */
    const $ = id => document.getElementById(id);
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const icon = name => { const i = el('span', 'material-symbols-outlined', name); i.setAttribute('aria-hidden', 'true'); return i; };
    const cash = (n, c) => (c === 'USD' ? 'US' + money(n).replace('S/', '$') : money(n));
    const shortDate = s => `${+s.slice(8)} ${MESES[+s.slice(5, 7) - 1].slice(0, 3)}`;
    let open = null, pays = [];

    const when = p => (p.paid ? `Pagado el ${shortDate(p.paid.date)}` : p.days < 0 ? `Tocaba el ${shortDate(p.due)}` : p.days === 0 ? 'Toca hoy' : p.days === 1 ? 'Toca mañana' : p.days <= 7 ? `Toca en ${p.days} días` : `Toca el ${shortDate(p.due)}`);
    const price = p => (p.paid ? cash(p.paid.amount, p.currency) : p.amount == null ? 'Sin monto' : (p.approx ? '≈ ' : '') + cash(p.amount, p.currency));
    const changed = p => (p.change ? `${p.change > 0 ? 'Subió' : 'Bajó'} ${cash(Math.abs(p.change), p.currency)}` : '');

    /** Una fila como las de «Últimos movimientos». */
    function row(p) {
        const b = el('button', 'mrow fx-row' + (p.paid ? ' is-paid' : p.days < 0 ? ' is-late' : ''));
        b.type = 'button';
        const ic = el('span', 'mrow-ic'), tx = el('span', 'mrow-tx'), small = el('small');
        if (p.paid) ic.append(icon('check'));
        else if (p.last) ic.innerHTML = window.getWalletIcon(p.last.wallet, 22);
        else ic.append(icon('event_repeat'));
        ic.setAttribute('aria-hidden', 'true');
        small.append(el('span', 'fx-when', when(p)));
        if (changed(p)) small.append(el('span', 'fx-chg' + (p.change < 0 ? ' is-down' : ''), changed(p)));
        tx.append(el('b', '', p.name), small);
        b.append(ic, tx, el('span', 'mrow-amt fx-money', price(p)));
        return b;
    }

    function bar(t) {
        const all = t.paid + t.pending, track = el('span', 'fx-bar'), fill = el('i');
        fill.style.width = (all ? Math.round(t.paid / all * 100) : t.count && t.paidCount === t.count ? 100 : 0) + '%';
        track.append(fill);
        return track;
    }

    /** Resumen corto del inicio (y del panel derecho en computadora). */
    function renderCards(t) {
        document.querySelectorAll('[data-fixed]').forEach(box => {
            const head = el('div', 'fx-hd'), all = el('button', 'mrecent-all', pays.length ? 'Ver todos' : 'Agregar');
            all.type = 'button';
            all.setAttribute('aria-label', pays.length ? 'Ver todos los pagos fijos' : 'Agregar un pago fijo');
            all.onclick = () => (pays.length ? show() : addPay());
            head.append(el('h2', '', 'Pagos fijos'), all);
            box.replaceChildren(head);
            if (!pays.length) { box.append(el('p', 'fx-none', 'Cuando pagues algo cada mes, como internet o luz, aparecerá aquí solo.')); return; }
            const line = el('div', 'fx-line'), left = el('span');
            const waiting = pays.filter(p => !p.paid);
            if (waiting.length) left.append('Falta ', el('b', 'fx-money', money(t.pending)), t.unknown ? ` y ${t.unknown} sin monto` : '');
            else left.append(el('b', '', 'Todo pagado este mes'));
            line.append(left, el('span', '', `${t.paidCount} de ${t.count} pagados`));
            box.append(line, bar(t));
            waiting.slice(0, 2).forEach(p => { const r = row(p); r.onclick = () => show(p.key); box.append(r); });
        });
    }

    function detail(p) {
        const box = el('div', 'fx-more'), past = p.rows.slice(-6), acts = el('div', 'fx-acts');
        if (past.length > 1) {
            const top = Math.max(...past.map(r => r.amount)), chart = el('div', 'fx-hist');
            chart.setAttribute('role', 'img');
            chart.setAttribute('aria-label', 'Lo que pagaste: ' + past.map(r => `${shortDate(r.date)}, ${cash(r.amount, p.currency)}`).join('; '));
            past.forEach((r, i) => {
                const col = el('span'), pole = el('i');
                pole.style.height = Math.max(10, r.amount / top * 100) + '%';
                const hold = el('span', 'fx-pole'); hold.append(pole);
                col.append(el('b', 'fx-money', String(Math.round(r.amount * 100) / 100)), hold, el('small', '', MESES[((monthOf(r.date, p.day) % 12) + 12) % 12].slice(0, 3)));
                if (i === past.length - 1) col.className = 'is-last';
                chart.append(col);
            });
            box.append(chart);
        }
        const button = (text, cls, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; acts.append(b); };
        if (!p.paid && p.currency === 'PEN') button('Registrar', 'fx-main', () => {
            closeM('fixedModal');
            openNewExpense({ amount: p.amount || '', description: p.last?.description || p.name, wallet: p.last?.wallet || 'bcp', category: p.last?.category });
        });
        if (p.last && p.last.type === 'expense') button(p.paid ? 'Ver el pago' : 'Ver último', '', () => window.viewRecord('expense', (p.paid || p.last).id));
        if (p.reminder) button('Eliminar', 'fx-off', () => window.deleteReminder(p.reminder.id));
        else button('No es fijo', 'fx-off', requireAuth(() => {
            fixedPays = { ...fixedPays, hidden: [...new Set([...(fixedPays.hidden || []), p.key])] };
            open = null; persist(); render(); toast(`«${p.name}» ya no aparecerá`);
        }));
        box.append(acts);
        return box;
    }

    function renderSheet(t) {
        const body = $('fixedBody');
        const sum = el('div', 'fx-sum'), waiting = pays.filter(p => !p.paid), done = pays.filter(p => p.paid);
        const mes = MESES[+today().slice(5, 7) - 1];
        if (pays.length) {
            sum.append(el('span', '', waiting.length ? `Te falta pagar en ${mes}` : `Pagos de ${mes}`), el('strong', waiting.length ? 'fx-money' : '', waiting.length ? money(t.pending) : 'Todo pagado'), bar(t));
            const foot = el('div', 'fx-line');
            const paid = el('span'); paid.append('Pagado ', el('b', 'fx-money', money(t.paid)));
            foot.append(paid, el('span', '', `${t.paidCount} de ${t.count}`));
            sum.append(foot);
            const usd = pays.some(p => p.currency === 'USD'), rate = +card?.fxRate || 3.75;
            if (usd) sum.append(el('small', '', `Los dólares se suman a ${money(rate)} cada uno.`));
            if (t.unknown) sum.append(el('small', '', t.unknown === 1 ? 'Hay 1 sin monto, que no suma.' : `Hay ${t.unknown} sin monto, que no suman.`));
        } else sum.append(el('p', 'fx-none', 'Todavía no hay pagos que se repitan cada mes. Aparecen solos después de dos o tres meses, o puedes agregar uno.'));
        body.replaceChildren(sum);
        const section = (title, list) => {
            if (!list.length) return;
            const box = el('section', 'fx-group');
            box.append(el('h3', '', title));
            for (const p of list) {
                const r = row(p), on = open === p.key;
                r.setAttribute('aria-expanded', String(on));
                r.dataset.key = p.key;
                r.onclick = () => { open = on ? null : p.key; renderSheet(t); body.querySelector(`[data-key="${CSS.escape(p.key)}"]`)?.focus({ preventScroll: true }); };
                box.append(r);
                if (on) box.append(detail(p));
            }
            body.append(box);
        };
        section('Por pagar', waiting);
        section('Ya pagados', done);
        const n = fixedPays.hidden?.length || 0;
        if (n) {
            const back = el('button', 'fx-back', `Volver a mostrar los quitados (${n})`);
            back.type = 'button';
            back.onclick = requireAuth(() => { fixedPays = { ...fixedPays, hidden: [] }; persist(); render(); });
            body.append(back);
        }
    }

    function render() {
        pays = detect(ledger(expenses, [], cardTxns), reminders, fixedPays.hidden, today());
        const t = totals(pays, +card?.fxRate);
        renderCards(t);
        renderSheet(t);
    }
    function show(key) {
        open = key || null;
        render();
        $('fixedBody').scrollTop = 0;
        openM('fixedModal');
        if (key) requestAnimationFrame(() => $('fixedBody').querySelector('[aria-expanded="true"]')?.scrollIntoView({ block: 'nearest' }));
    }
    const addPay = requireAuth(() => {
        $('reminderModalTitle').textContent = 'Nuevo pago fijo';
        ['reminderDesc', 'reminderDay', 'reminderAmount'].forEach(id => { $(id).value = ''; });
        $('reminderRepeat').value = 'mensual';
        openM('reminderModal');
    });
    $('fixedAdd').addEventListener('click', addPay);
    window.renderFixed = render;
    window.showFixed = show;
    window.fixedRow = row;
    window.fixedNow = () => ({ pays, totals: totals(pays, +card?.fxRate) });
    render();
})();
