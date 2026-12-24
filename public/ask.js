/* Pregúntale a tu cuenta: entiende una pregunta en español y la responde con los
   movimientos guardados. Todo se calcula en el teléfono con reglas (AskMath):
   nada sale de la app y ninguna cifra se inventa. Si no entiende, lo dice.
   Las reglas no tocan el DOM y se prueban en tests/ask.test.cjs. */
(() => {
    'use strict';

    /* ---------- Entender la pregunta ---------- */
    const DAY = 86_400_000;
    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const SHORT = { ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, set: 8, setiembre: 8, oct: 9, nov: 10, dic: 11 };
    const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/(\d)[.,](\d)/g, '$1.$2').replace(/[^a-z0-9. ]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
    const pad = n => String(n).padStart(2, '0');
    const iso = t => new Date(t).toISOString().slice(0, 10);
    const at = s => Date.parse(s + 'T00:00:00Z');
    const plus = (s, n) => iso(at(s) + n * DAY);
    const monthRange = (y, m) => { const d = new Date(Date.UTC(y, m, 1)); return { from: iso(+d), to: iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)) }; };
    const monthName = (y, m, today) => MESES[m] + (y === +today.slice(0, 4) ? '' : ` de ${y}`);
    // Singular aproximado, para que «pasajes» encuentre «pasaje».
    const stem = w => (w.length > 4 ? w.replace(/(?<=[^aeiou])es$|s$/, '') : w);

    // Palabras de la pregunta que no nombran un rubro, una persona ni una tienda.
    const FILL = new Set(('a al algo ahora alguna alguno algun aun cada casi como con contra cosa cosas cual cuales cuando cuanta cuantas cuanto cuantos cuenta dame de decir del desde dia dias dime donde durante e el ella ellos en entre era es esa ese eso esta estan estas este esto estos fue fueron ha haber habia han hasta hay he hice hicieron hizo hoy la las le les lo los mas me mes meses mi mis mucho muy nada ni no nos o otra otro para pero plata dinero plazo por porque primer primera pues que quien quienes quiero saber se segun semana semanas ser si sido sin sobre solo son soles sol su sus tal tambien tan tanto te tengo tenia tiene toda todas todavia todo todos total totales tu tus un una unas uno unos veces vez ver y ya yo'
        + ' ano anos anterior pasado pasada actual ultimo ultima ultimos ultimas proximo ayer antier anteayer ciclo quincena favor bro porfa oye hola gaste gasto gastos gastar gastado gastando gastamos gaste pague pago pagos pagar pagado pagamos compre compra compras comprar comprado yapee yapeos yapeo yapeado plinee plineo mande envie enviado transferi transferencia transferencias deposito depositos deposite depositado depositaron ingreso ingresos ingrese recibi recibido entraron entro cobre gane ganancias movimiento movimientos registro registros registre lista listame muestra muestrame mostrar busca buscar encuentra promedio diario diariamente mensual semanal comparado comparacion compara comparar vs versus frente respecto diferencia mayor menor mayores menores grande grandes caro cara caros caras alto altos pequeno barato maximo minimo top rubro rubros categoria categorias billetera billeteras metodo banco bancos usando mediante traves hecho hechos hacer hizo suma sumame dolar dolares saldo queda disponible quedan sobra tenemos importe monto montos arriba debajo igual exacto s exactamente aproximadamente va van llevo llevamos llevan voy ir mejor peor tipo sin excepto salvo principio principios fin fines').split(' '));

    // Otras formas de decir lo mismo que un rubro o una descripción guardada.
    const SAME = [['comida', 'comidas', 'comer', 'almuerzo', 'cena', 'desayuno', 'alimentacion', 'alimentos', 'restaurante'], ['pasaje', 'pasajes', 'transporte', 'taxi', 'bus', 'movilidad', 'uber'],
        ['gasolina', 'petroleo', 'combustible', 'grifo'], ['mercado', 'supermercado', 'viveres'], ['farmacia', 'medicina', 'medicinas', 'salud', 'botica'], ['luz', 'electricidad'], ['celular', 'telefono', 'recarga'],
        ['ropa', 'zapatos', 'zapatillas'], ['universidad', 'uni', 'estudios'], ['streaming', 'suscripciones', 'suscripcion'], ['personal', 'yei', 'yeiser']].map(a => a.map(stem));

    function readPeriod(q, ctx) {
        const t = ctx.today, y = +t.slice(0, 4), m = +t.slice(5, 7) - 1, day = new Date(at(t)).getUTCDay();
        const monday = plus(t, -((day + 6) % 7));
        const uses = [];
        const has = re => { const hit = q.match(re); if (hit) uses.push(hit[0]); return hit; };
        const wrap = p => ({ ...p, uses });
        const cap = r => ({ ...r, to: r.to > t ? t : r.to });
        const names = Object.keys(SHORT).concat(MESES).sort((a, b) => b.length - a.length).join('|');
        const mi = w => (w in SHORT ? SHORT[w] : MESES.indexOf(w));
        let hit;
        // «del 5 al 12 de noviembre», «el 3 de mayo»
        if ((hit = has(new RegExp(`\\b(?:entre )?(?:del|el|desde el)? ?(\\d{1,2}) (?:al?|y|hasta el|y el) (\\d{1,2})(?: de)? (${names})\\b(?: (?:del? )?(20\\d\\d))?`)))) {
            const mm = mi(hit[3]), yy = hit[4] ? +hit[4] : mm > m ? y - 1 : y, end = +monthRange(yy, mm).to.slice(8);
            return wrap({ from: `${yy}-${pad(mm + 1)}-${pad(Math.min(+hit[1] || 1, end))}`, to: `${yy}-${pad(mm + 1)}-${pad(Math.min(+hit[2] || 1, end))}`, text: `del ${+hit[1]} al ${+hit[2]} de ${monthName(yy, mm, t)}` });
        }
        if ((hit = has(new RegExp(`\\b(\\d{1,2}) (?:de )?(${names})\\b(?: (?:del? )?(20\\d\\d))?`))) && +hit[1] >= 1 && +hit[1] <= 31) {
            const mm = mi(hit[2]), dd = pad(Math.min(+hit[1], 31)); let yy = hit[3] ? +hit[3] : y;
            if (!hit[3] && `${yy}-${pad(mm + 1)}-${dd}` > t) yy--;
            const d = `${yy}-${pad(mm + 1)}-${dd}`;
            return wrap({ from: d, to: d, text: `el ${+hit[1]} de ${monthName(yy, mm, t)}` });
        }
        if ((hit = has(/\b(anteayer|antier|ayer|hoy)\b/))) { const n = { hoy: 0, ayer: 1 }[hit[1]] ?? 2, d = plus(t, -n); return wrap({ from: d, to: d, text: hit[1] === 'antier' ? 'anteayer' : hit[1], prev: { from: plus(d, -1), to: plus(d, -1), text: 'el día anterior' } }); }
        if ((hit = has(/\bultimos? (\d{1,3}) (dias?|semanas?|meses|mes)\b/)) || (hit = has(/\b(\d{1,3}) ultim[oa]s (dias?|semanas?|meses|mes)\b/))) {
            const n = Math.min(+hit[1] || 1, 400), unit = hit[2][0];
            if (unit === 'm') { const a = monthRange(y, m - n + 1); return wrap({ from: a.from, to: t, text: `en los últimos ${n} meses` }); }
            const span = unit === 's' ? n * 7 : n;
            return wrap({ from: plus(t, 1 - span), to: t, text: `en los últimos ${n} ${unit === 's' ? 'semanas' : 'días'}`.replace('últimos ' + n + ' semanas', 'últimas ' + n + ' semanas').replace('en los últimas', 'en las últimas'), prev: { from: plus(t, 1 - span * 2), to: plus(t, -span), text: 'el período anterior' } });
        }
        if ((hit = has(/\bultimas? (\d{1,3}) semanas?\b/))) { const n = Math.min(+hit[1] || 1, 60); return wrap({ from: plus(t, 1 - n * 7), to: t, text: `en las últimas ${n} semanas` }); }
        if (has(/\b(semana pasada|semana anterior|ultima semana)\b/)) return wrap({ from: plus(monday, -7), to: plus(monday, -1), text: 'la semana pasada', prev: { from: plus(monday, -14), to: plus(monday, -8), text: 'la semana anterior' } });
        if (has(/\b(?:esta|la|una) semana\b(?: actual)?/)) return wrap({ from: monday, to: t, text: 'esta semana', prev: { from: plus(monday, -7), to: plus(t, -7), text: 'la semana pasada a estas alturas' } });
        if (has(/\bfin de semana\b/)) { const sat = plus(monday, day === 0 || day === 6 ? 5 : -2); return wrap({ from: sat, to: plus(sat, 1) > t ? t : plus(sat, 1), text: 'el fin de semana' }); }
        if ((hit = has(new RegExp(`\\b(?:desde|a partir de) (${names})\\b(?: (?:del? )?(20\\d\\d))?`)))) { const mm = mi(hit[1]), yy = hit[2] ? +hit[2] : mm > m ? y - 1 : y; return wrap({ from: monthRange(yy, mm).from, to: t, text: `desde ${monthName(yy, mm, t)}` }); }
        const list = [...q.matchAll(new RegExp(`\\b(${names})\\b(?: (?:del? )?(20\\d\\d))?`, 'g'))];
        if (list.length) {
            list.forEach(l => uses.push(l[0]));
            const [a, b] = list.slice(0, 2).map(l => { const mm = mi(l[1]), yy = l[2] ? +l[2] : mm > m ? y - 1 : y; return { ...cap(monthRange(yy, mm)), text: 'en ' + monthName(yy, mm, t), y: yy, m: mm }; });
            const before = monthRange(a.y, a.m - 1);
            return wrap({ ...a, two: b || null, prev: { ...before, text: 'en ' + MESES[(a.m + 11) % 12] } });
        }
        if (has(/\b(mes pasado|mes anterior|ultimo mes)\b/)) return wrap({ ...monthRange(y, m - 1), text: `en ${MESES[(m + 11) % 12]}`, prev: { ...monthRange(y, m - 2), text: `en ${MESES[(m + 10) % 12]}` } });
        if (has(/\bante ?pasado\b/)) return wrap({ ...monthRange(y, m - 2), text: `en ${MESES[(m + 10) % 12]}` });
        if (has(/\b(ano pasado|ano anterior)\b/)) return wrap({ from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, text: `en ${y - 1}` });
        if (has(/\b(?:este|en el|del) ano\b/)) return wrap({ from: `${y}-01-01`, to: t, text: 'este año', prev: { from: `${y - 1}-01-01`, to: `${y - 1}${t.slice(4)}`, text: `en ${y - 1} a esta fecha` } });
        if ((hit = has(/\b(?:en |del? )(20\d\d)\b/))) return wrap({ from: `${hit[1]}-01-01`, to: `${hit[1]}-12-31` > t ? t : `${hit[1]}-12-31`, text: `en ${hit[1]}` });
        if (ctx.cycles?.length && (hit = has(/\bciclo (pasado|anterior)\b/)) && ctx.cycles[1]) return wrap({ ...ctx.cycles[1], text: 'en el ciclo pasado' });
        if (ctx.cycles?.length && has(/\b(?:este|el|mi) ciclo\b(?: actual)?/)) return wrap({ from: ctx.cycles[0].from, to: t, text: 'en este ciclo', prev: ctx.cycles[1] && { ...ctx.cycles[1], text: 'en el ciclo pasado' } });
        if ((hit = has(new RegExp(`\\b(?:el |este )?(${DIAS.join('|')})(?: pasado)?\\b`)))) { const back = (day - DIAS.indexOf(hit[1]) + 7) % 7, d = plus(t, -back); return wrap({ from: d, to: d, text: `el ${hit[1].replace('miercoles', 'miércoles').replace('sabado', 'sábado')}` }); }
        const thisMonth = () => { const last = monthRange(y, m - 1), to = `${last.to.slice(0, 8)}${pad(Math.min(+t.slice(8), +last.to.slice(8)))}`; return { from: monthRange(y, m).from, to: t, text: 'este mes', prev: { from: last.from, to, text: `en ${MESES[(m + 11) % 12]} a esta fecha` } }; };
        if (has(/\b(?:este|en el|del) mes\b(?: actual)?/)) return wrap(thisMonth());
        return { ...thisMonth(), uses, implied: true };
    }

    const WALLET_WORDS = { yape: /\byape(e|o|os|ado|ar)?\b/, plin: /\bplin(ee|eo)?\b/, applepay: /\bapple ?pay\b/, bcp: /\bbcp\b/, interbank: /\binterbank\b/, bbva: /\bbbva\b/, scotiabank: /\bscotia(bank)?\b/,
        nacion: /\bbanco de la nacion\b|\bbn\b/, banbif: /\bbanbif\b/, pichincha: /\bpichincha\b/, mibanco: /\bmibanco\b/, cajahuancayo: /\bcaja huancayo\b/, cajaarequipa: /\bcaja arequipa\b/, efectivo: /\befectivo\b/ };

    /**
     * ctx: { today, items, cycles }. items: { id, type:'expense'|'deposit'|'card', date, amount, currency, description, category, wallet }.
     * Devuelve null si la pregunta no se entiende; nunca adivina.
     */
    function ask(question, ctx) {
        // La coma une temas igual que la «y», salvo en los decimales.
        const q = norm(String(question ?? '').replace(/,(?!\d)/g, ' y '));
        if (!q) return null;
        const compare = /\b(compar\w*|vs|versus|frente a|respecto|(?:mas|menos|igual) que|(?:mas|menos) .*que (?:el|la|en|ayer|los|antes)|diferencia)\b/.test(q);
        let period = readPeriod(q, ctx);
        const heard = period.uses;
        if (compare && !period.two) {
            // «más que el mes pasado» pregunta por ESTE mes: se compara a la misma altura.
            const now = /\b(mes pasado|mes anterior|ultimo mes)\b/.test(q) ? 'este mes' : /\b(semana pasada|semana anterior|ultima semana)\b/.test(q) ? 'esta semana' : /\bayer\b/.test(q) ? 'hoy' : '';
            if (now) period = { ...readPeriod(now, ctx), uses: [...heard, now] };
            else if (period.m !== undefined && /\b(que en|este mes|que el de)\b/.test(q)) period = { ...readPeriod('este mes', ctx), two: period, uses: [...heard, 'este mes'] };
        }
        let rest = ` ${q} `;
        period.uses.forEach(u => { rest = rest.replace(u, ' '); });

        const loans = /\b(prest(e|amo|amos|ado)|deben|debe|debo|deuda|deudas)\b/.test(q);
        const balance = /\b(saldo|disponible|me queda|cuanto queda|cuanto tengo|me sobra)\b/.test(q);
        if (/\b(faltan?|toca|tengo que|debo|queda por) (por )?pagar\b|\bpagos? (fijos?|pendientes?)\b|\bpendientes?\b/.test(q)) return { kind: 'fixed' };
        if (loans && !/\b(gaste|gasto|gastos)\b/.test(q)) return { kind: 'loans', theyOwe: /\b(me deben?|preste|debe)\b/.test(q) };
        if (balance && !/\b(gast|deposit|yape|pague)/.test(q)) return { kind: 'balance' };

        if (/\b(ahorr\w*|balance|neto)\b/.test(q)) {
            const rows = ctx.items.filter(x => x.date >= period.from && x.date <= period.to), out = sums(rows.filter(x => x.type === 'expense')), inn = sums(rows.filter(x => x.type === 'deposit'));
            return { kind: 'net', period: { from: period.from, to: period.to, text: period.text }, income: inn.pen, spent: out.pen, net: Math.round((inn.pen - out.pen) * 100) / 100, rows: [] };
        }

        const income = /\b(deposit\w*|ingres\w*|recibi\w*|entraron|entro|cobre|gane)\b/.test(q) && !/\b(gast|pagu|compr)\w*/.test(q);
        const cardOnly = /\b(tarjeta|credito)\b/.test(q);
        const wallet = Object.keys(WALLET_WORDS).find(w => WALLET_WORDS[w].test(rest)) || null;
        if (wallet) rest = rest.replace(WALLET_WORDS[wallet], ' ');
        rest = rest.replace(/\b(tarjeta|credito)\b/g, ' ');

        // Montos: «más de 50», «menos de 20», «entre 10 y 30», «de 45.90».
        let min = null, max = null, hit;
        const num = '(?:s ?)?(\\d+(?:\\.\\d+)?)';
        if ((hit = rest.match(new RegExp(`\\bentre ${num} y ${num}\\b`)))) { min = +hit[1]; max = +hit[2]; }
        else if ((hit = rest.match(new RegExp(`\\b(?:mas de|mayor(?:es)? (?:a|de|que)|sobre|arriba de|desde) ${num}\\b`)))) min = +hit[1] + .005;
        else if ((hit = rest.match(new RegExp(`\\b(?:menos de|menor(?:es)? (?:a|de|que)|hasta|debajo de) ${num}\\b`)))) max = +hit[1] - .005;
        else if ((hit = rest.match(/\b(\d+(?:\.\d+)?)\b/))) { min = +hit[1] - .005; max = +hit[1] + .005; }
        if (hit) rest = rest.replace(hit[0], ' ');

        const by = /\b(que|cual) (?:fue el )?mes\b.*\b(mas|mayor)\b/.test(q) ? 'month' : /\b(que|cual) (?:fue el )?dia\b.*\b(mas|mayor)\b/.test(q) ? 'day' : 'category';
        const unit = /\b(al mes|por mes|mensual(?:mente)?|cada mes)\b/.test(q) ? 'month' : /\b(a la semana|por semana|semanal(?:mente)?|cada semana)\b/.test(q) ? 'week' : 'day';
        const intent = by !== 'category' ? 'groups' : /\b(en que|a donde|donde|rubros?|categorias?|distribu\w*)\b/.test(q) && !/\bcuant/.test(q) ? 'groups'
            : /\b(quien|quienes)\b/.test(q) ? 'people'
            : unit !== 'day' || /\bpromedio|\bpor dia\b|\bal dia\b|\bdiariamente\b|\bcada dia\b/.test(q) ? 'average'
            : compare ? 'compare'
            : /\b(cuando|ultima vez)\b/.test(q) || /^(mi |el |cual fue (mi |el )?)?ultim[oa]\b/.test(q) ? 'last'
            : /\b(mayor|mas (grande|car[oa]|alto)|maximo|mas gaste|mas grandes|mas altos|top)\b/.test(q) && min === null ? 'top'
            : /\bcuant[oa]s (veces|gastos|movimientos|pagos|compras|yapeos|depositos)\b/.test(q) ? 'count'
            : 'total';
        const known = intent !== 'total' || income || cardOnly || wallet || min !== null || max !== null || !period.implied || /\b(cuant\w*|gast\w*|pagu\w*|pagos?|compr\w*|total|suma\w*|movimientos?)\b/.test(q);

        // Lo que sobra es el tema: rubro, persona o tienda. Cada palabra tiene que
        // existir en los datos; si no, se dice cuál no se encontró.
        const type = income ? 'deposit' : cardOnly ? 'card' : 'expense';
        const pool = ctx.items.filter(x => (type === 'expense' ? x.type !== 'deposit' : x.type === type) && (!wallet || x.wallet === wallet));
        const text = x => (x._t ??= ' ' + norm(`${x.description || ''} ${x.category || ''}`).split(' ').map(stem).join(' ') + ' ');
        const hits = (x, w) => text(x).includes(' ' + w + (w.length < 4 ? ' ' : ''));
        const same = w => SAME.find(g => g.includes(w)) || [w];
        const cats = [...new Set(pool.map(x => x.category).filter(Boolean))];
        const catOf = w => { const list = cats.filter(c => norm(c).split(' ').map(stem).includes(w)); return list.length ? list : null; };
        /** Cómo reconocer una palabra en un movimiento, o null si no aparece en ninguno. */
        const testOf = raw => {
            const w = stem(raw);
            // El nombre de un rubro significa ese rubro completo, igual que en los gráficos.
            const own = catOf(w);
            if (own) return x => own.includes(x.category);
            // Si no es un rubro pero sale en las descripciones, manda la descripción.
            const near = !pool.some(x => hits(x, w)) && same(w).map(catOf).find(Boolean);
            if (near) return x => near.includes(x.category) || same(w).some(s => hits(x, s));
            const alt = pool.some(x => hits(x, w)) ? [w] : same(w).filter(s => pool.some(x => hits(x, s)));
            return alt.length ? x => alt.some(s => hits(x, s)) : null;
        };
        const topic = w => w && !/^\d/.test(w) && w.length > 1 && !FILL.has(w);
        const missing = [], ignored = [], used = [], without = [], skip = [];
        rest = rest.replace(/\b(?:sin|excepto|salvo)(?: (?:contar|el|la|los|las|en|lo|de))* (\w+)/g, (all, raw) => {
            const f = topic(raw) && testOf(raw);
            if (f) { skip.push(f); without.push(raw); }
            return f ? ' ' : all;
        });
        // «comida y pasajes» suma los dos; «taxi trabajo» pide las dos palabras juntas.
        const groups = [];
        for (const part of rest.split(/ (?:y|e|o|u) /)) {
            const list = part.split(' ').filter(Boolean), tests = [];
            let after = false, lost = false;
            for (const raw of list) {
                if (/^(en|de|del|a|al|con|para|por)$/.test(raw)) { after = true; continue; }
                if (!topic(raw) && !(after && raw.length > 3 && catOf(stem(raw)))) { if (!/^(el|la|los|las|mi|mis|un|una)$/.test(raw)) after = false; continue; }
                const f = testOf(raw);
                if (f) { tests.push(f); used.push(raw); } else if (after || !known) { missing.push(raw); lost = true; } else ignored.push(raw);
            }
            if (tests.length && !lost) groups.push(tests);
        }
        if (missing.length && !groups.length) return known || missing.length === 1 ? { kind: 'nothing', missing } : null;
        if (!known && !groups.length) return null;

        const about = x => (!groups.length || groups.some(t => t.every(f => f(x)))) && !skip.some(f => f(x)) && (min === null || x.amount >= min) && (max === null || x.amount <= max);
        // Sin fecha y con un tema concreto, se busca en todo lo guardado.
        const always = { from: '0000', to: '9999', text: 'en todo lo registrado' };
        let all = period.implied && (groups.length > 0 || min !== null || max !== null || intent === 'last' || by === 'month' || (intent === 'average' && unit !== 'day'));
        if (period.implied && !all && (wallet || cardOnly) && !pool.some(x => about(x) && x.date >= period.from && x.date <= period.to)) all = true;
        const range = all ? always : period;
        const within = (x, r) => x.date >= r.from && x.date <= r.to;
        // «en noviembre y octubre», sin comparar: se suman los dos meses.
        const both = period.two && !compare ? period.two : null;
        if (both) range.text = `en ${both.text.slice(3)} y ${range.text.slice(3)}`;
        const rows = pool.filter(x => about(x) && (within(x, range) || (both && within(x, both)))).sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order);
        const out = { kind: intent, by, unit, type, wallet, terms: used, without, missing, ignored, min, max, period: { from: range.from, to: range.to, text: range.text }, rows, ...split(rows) };

        if (intent === 'average') {
            const first = all ? rows[rows.length - 1]?.date || ctx.today : range.from, end = range.to > ctx.today ? ctx.today : range.to;
            out.days = Math.max(1, Math.round((at(end) - at(first)) / DAY) + 1);
            out.parts = Math.max(1, out.days / { day: 1, week: 7, month: 30.4 }[unit]);
            out.each = Math.round(out.pen / out.parts * 100) / 100;
        }
        if (intent === 'compare') { const r = period.two || period.prev; if (r) out.other = { text: r.text, ...split(pool.filter(x => about(x) && within(x, r))) }; }
        if (intent === 'top') out.rows = rows.filter(x => out.card.count === 0 || x.type !== 'card').sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date));
        if (intent === 'groups' || intent === 'people') out.groups = groupBy(rows.some(x => x.type !== 'card') ? rows.filter(x => x.type !== 'card') : rows, x => (intent === 'people' ? personOf(x) : by === 'month' ? x.date.slice(0, 7) : by === 'day' ? x.date : x.category || 'Sin rubro'));
        return out;
    }

    const cents = x => Math.round((+x.amount || 0) * 100);
    const add = (rows, c) => rows.reduce((s, x) => s + ((x.currency || 'PEN') === c ? cents(x) : 0), 0) / 100;
    const sums = rows => ({ count: rows.length, pen: add(rows, 'PEN'), usd: add(rows, 'USD') });
    // Los consumos de la tarjeta no salen de la cuenta: van en su propio total.
    const split = rows => { const own = rows.filter(x => x.type !== 'card'); return own.length || !rows.length ? { ...sums(own), card: sums(rows.filter(x => x.type === 'card')) } : { ...sums(rows), card: sums([]) }; };
    /** «Nota - Yape a Persona» → la persona; sin eso, la descripción. */
    const personOf = x => { const s = String(x.description || ''); return (s.match(/(?:yape|plin)\s+a\s+(.+)$/i)?.[1] || s).trim() || x.category || 'Sin nombre'; };
    function groupBy(rows, key) {
        const map = new Map();
        for (const x of rows) { const k = norm(key(x)), g = map.get(k) || { name: key(x), rows: [] }; g.rows.push(x); map.set(k, g); }
        return [...map.values()].map(g => ({ ...g, ...sums(g.rows) })).sort((a, b) => b.pen - a.pen || b.usd - a.usd || b.count - a.count);
    }

    /** La respuesta en palabras. `f` pone el formato: { money, day, wallet }. */
    function say(r, f, question) {
        const words = String(question || '').split(/[^\p{L}\p{N}#]+/u);
        const said = w => words.find(x => norm(x) === w) || w;
        const cap = s => s && s[0].toUpperCase() + s.slice(1);
        const cash = s => [s.pen || !s.usd ? f.money(s.pen) : '', s.usd ? 'US' + f.money(s.usd).replace('S/', '$') : ''].filter(Boolean).join(' + ');
        const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;
        const list = a => a.map(w => `«${said(w)}»`).join(' ni ');
        if (r.kind === 'nothing') return { title: 'No lo encontré', value: '', sub: `No hay ningún movimiento con ${list(r.missing)}.`, notes: [] };
        if (r.kind === 'net') return { title: `${r.net < 0 ? 'Gastaste más de lo que entró' : 'Te quedó'} ${r.period.text}`, value: f.money(Math.abs(r.net)), tone: r.net < 0 ? 'bad' : 'good', sub: `Entró ${f.money(r.income)} y salió ${f.money(r.spent)}.`, notes: [] };
        const topic = r.terms.length ? cap(r.terms.map(said).join(' y ')) : r.type === 'deposit' ? 'Depósitos' : r.type === 'card' ? 'Consumos con la tarjeta' : 'Gastos';
        const range = r.min !== null && r.max !== null ? (r.max - r.min < .02 ? ` de ${f.money(r.min + .005)}` : ` entre ${f.money(r.min)} y ${f.money(r.max)}`) : r.min !== null ? ` de más de ${f.money(r.min - .005)}` : r.max !== null ? ` de menos de ${f.money(r.max + .005)}` : '';
        const head = topic + (r.without.length ? ` sin ${r.without.map(said).join(' ni ')}` : '') + (r.wallet ? ` con ${f.wallet(r.wallet)}` : '') + range;
        const out = { title: `${head}, ${r.period.text}`, value: cash(r), sub: plural(r.count, 'movimiento'), notes: [] };
        const top = r.rows[0], g = r.groups?.[0];
        if (!r.rows.length && r.kind !== 'compare') out.sub = 'No hay movimientos.';
        else if (r.kind === 'count') Object.assign(out, { value: plural(r.count, r.type === 'deposit' ? 'depósito' : 'movimiento'), sub: `${cash(r)} en total` });
        else if (r.kind === 'average') Object.assign(out, { value: f.money(r.each), sub: `en promedio ${{ day: 'al día', week: 'a la semana', month: 'al mes' }[r.unit]} · ${cash(r)} en ${plural(r.days, 'día')}` });
        else if (r.kind === 'last') Object.assign(out, { title: `Lo último: ${top.label || top.description || top.category}`, value: cap(f.day(top.date)), sub: `${cash(split([top]))}${r.count > 1 ? ` · ${plural(r.count, 'movimiento')} en total` : ''}` });
        else if (r.kind === 'top') Object.assign(out, { title: `Lo más alto en ${head.toLowerCase()}, ${r.period.text}`, value: cash(split([top])), sub: `${top.label || top.description || top.category} · ${f.day(top.date)}` });
        else if (g) {
            const name = groupName(r, g, f), share = r.pen ? Math.round(g.pen / r.pen * 100) : 0;
            Object.assign(out, { title: `${r.kind === 'people' ? 'A quien más le pagaste' : r.by === 'month' ? 'El mes en que más gastaste' : r.by === 'day' ? 'El día en que más gastaste' : 'En lo que más gastaste'}, ${r.period.text}`, value: name, sub: cash(g) + (share && r.groups.length > 1 ? `, el ${share} % de ${cash(r)}` : '') });
        } else if (r.kind === 'compare' && r.other) {
            const d = Math.round((r.pen - r.other.pen) * 100) / 100;
            Object.assign(out, { sub: d === 0 ? `Igual que ${r.other.text}.` : `${f.money(Math.abs(d))} ${d > 0 ? 'más' : 'menos'} que ${r.other.text}.`, tone: r.type === 'deposit' ? '' : d > 0 ? 'bad' : d < 0 ? 'good' : '' });
        } else if (r.count > 1) out.sub += ` · ${f.money(Math.round((r.pen || r.usd) / r.count * 100) / 100).replace('S/', r.pen ? 'S/' : 'US$')} en promedio`;
        if (r.card?.count) out.notes.push(`Aparte, ${cash(r.card)} con la tarjeta de crédito.`);
        if (r.missing.length) out.notes.push(`No encontré ${list(r.missing)}: no está en este total.`);
        if (r.ignored.length) out.notes.push(`No tomé en cuenta ${list(r.ignored)}.`);
        return out;
    }
    const groupName = (r, g, f) => (r.by === 'month' ? MESES[+g.name.slice(5, 7) - 1].replace(/^./, c => c.toUpperCase()) + ' ' + g.name.slice(0, 4) : r.by === 'day' ? f.day(g.name) : g.name);

    window.AskMath = { say, ask, readPeriod, norm, stem };
    if (typeof document === 'undefined' || !document.getElementById('searchModal')) return;

    /* ---------- Pantalla ---------- */
    const $ = id => document.getElementById(id);
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const box = $('askBody'), input = $('askInput'), clear = $('askClear');
    const f = {
        money, wallet: id => window.getWalletName(id),
        day: s => { const n = Math.round((at(today()) - at(s)) / DAY); return n === 0 ? 'hoy' : n === 1 ? 'ayer' : `${+s.slice(8)} de ${monthName(+s.slice(0, 4), +s.slice(5, 7) - 1, today())}`; },
    };
    let shown = 12, picked = null, timer = 0, asked = '';

    function context() {
        const items = window.FixedMath.ledger(expenses, deposits, cardTxns);
        const local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        return { today: today(), items, cycles: getCycles().map(c => ({ from: local(c.start), to: local(c.end) })) };
    }
    /** Ejemplos hechos con los rubros del usuario, para que siempre tengan respuesta. */
    function examples(ctx) {
        const month = readPeriod('mes pasado', ctx), sum = {};
        ctx.items.filter(x => x.type === 'expense' && x.category && !/clasificar/i.test(x.category) && x.date >= month.from).forEach(x => { sum[x.category] = (sum[x.category] || 0) + 1; });
        const cat = Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0], last = ctx.items.some(x => x.date <= month.to);
        return [cat && `¿Cuánto gasté en ${cat.toLowerCase()} ${last ? month.text : 'este mes'}?`, '¿En qué gasté más este mes?', last && '¿Gasté más que el mes pasado?', '¿Cuánto me falta pagar?', '¿Cuál fue mi gasto más alto?', '¿Cuánto gasto al día?'].filter(Boolean);
    }
    function chips(title, ctx) {
        const wrap = el('div', 'ask-tips'), list = el('div', 'ask-chips');
        wrap.append(el('h3', '', title));
        examples(ctx).forEach(text => { const b = el('button', '', text); b.type = 'button'; b.onclick = () => { input.value = text; input.blur(); answer(true); }; list.append(b); });
        wrap.append(list);
        return wrap;
    }
    function row(x) {
        const b = el('button', 'mrow'), ic = el('span', 'mrow-ic' + (x.type === 'deposit' ? ' is-in' : '')), tx = el('span', 'mrow-tx');
        b.type = 'button';
        ic.setAttribute('aria-hidden', 'true');
        ic.innerHTML = x.type === 'deposit' ? '<span class="material-symbols-outlined">arrow_downward</span>' : window.getWalletIcon(x.wallet, 22);
        const day = f.day(x.date);
        tx.append(el('b', '', (x.label || x.description).trim() || x.category || 'Sin descripción'), el('small', '', [day[0].toUpperCase() + day.slice(1), x.category || (x.type === 'deposit' ? 'Depósito' : '')].filter(Boolean).join(' · ')));
        b.append(ic, tx, el('span', 'mrow-amt' + (x.type === 'deposit' ? ' is-in' : ''), (x.type === 'deposit' ? '+' : '-') + (x.currency === 'USD' ? 'US' + money(x.amount).replace('S/', '$') : money(x.amount))));
        if (x.type === 'card') b.disabled = true; else b.onclick = () => window.viewRecord(x.type, x.id);
        return b;
    }
    function rowsOf(rows, title) {
        const wrap = el('div', 'ask-rows');
        if (title) wrap.append(el('h3', '', title));
        rows.slice(0, shown).forEach(x => wrap.append(row(x)));
        if (rows.length > shown) { const more = el('button', 'ask-more', `Ver más (${rows.length - shown})`); more.type = 'button'; more.onclick = () => { shown += 40; paint(); }; wrap.append(more); }
        return wrap;
    }
    function bars(list) {
        const wrap = el('div', 'ask-bars'), top = Math.max(...list.map(x => x.value), .01);
        list.forEach(x => {
            const b = el(x.pick ? 'button' : 'div', 'ask-bar' + (x.on ? ' is-on' : '')), track = el('span', 'ask-track'), fill = el('i');
            fill.style.width = Math.max(x.value ? 2 : 0, x.value / top * 100) + '%';
            track.append(fill);
            b.append(el('span', 'ask-bar-n', x.name), el('span', 'ask-bar-v', money(x.value)), track);
            if (x.pick) { b.type = 'button'; b.setAttribute('aria-pressed', String(!!x.on)); b.onclick = x.pick; }
            wrap.append(b);
        });
        return wrap;
    }
    function card(a) {
        const c = el('div', 'ask-ans' + (a.tone ? ' is-' + a.tone : ''));
        c.append(el('span', 'ask-t', a.title));
        if (a.value) c.append(el('strong', a.value.length > 15 ? 'is-long' : '', a.value));
        if (a.sub) c.append(el('span', 'ask-s', a.sub));
        (a.notes || []).forEach(n => c.append(el('small', '', n)));
        return c;
    }

    let last = null;
    function paint() {
        const { r, q, ctx } = last, out = [];
        if (!q) out.push(chips('Prueba con', ctx));
        else if (r?.kind === 'balance') out.push(card({ title: 'Disponible en tu cuenta', value: money(totalBal()) }));
        else if (r?.kind === 'loans') {
            const by = {};
            loans.forEach(l => { const left = +l.amount - (l.devolutions || []).reduce((s, d) => s + +d.amount, 0); if (left > .004) by[l.person] = (by[l.person] || 0) + left; });
            const list = Object.entries(by).sort((a, b) => b[1] - a[1]);
            out.push(card({ title: 'Te falta devolver', value: money(list.reduce((s, x) => s + x[1], 0)), sub: list.length ? `A ${list.length === 1 ? list[0][0] : list.length + ' personas'}.` : 'No tienes préstamos pendientes.', notes: r.theyOwe ? ['Aquí solo se registra lo que te prestaron a ti.'] : [] }));
            if (list.length > 1) out.push(bars(list.map(([name, value]) => ({ name, value }))));
        } else if (r?.kind === 'fixed') {
            const { pays, totals: t } = window.fixedNow(), wait = pays.filter(p => !p.paid);
            out.push(card({ title: 'Te falta pagar este mes', value: money(t.pending), sub: !pays.length ? 'Todavía no hay pagos fijos.' : wait.length ? `${wait.length} de ${pays.length} pagos fijos.` : 'Ya pagaste todos tus pagos fijos.', notes: t.unknown ? [`${t.unknown} sin monto, que no suma${t.unknown > 1 ? 'n' : ''}.`] : [] }));
            const wrap = el('div', 'ask-rows');
            wait.forEach(p => { const b = window.fixedRow(p); b.onclick = () => { closeM('searchModal'); window.showFixed(p.key); }; wrap.append(b); });
            out.push(wrap);
        } else if (!r || r.kind === 'nothing') {
            // Lo de antes: cualquier trozo de texto que aparezca en un movimiento.
            const n = norm(q), found = n.length > 1 ? ctx.items.filter(x => norm(`${x.description} ${x.category}`).includes(n)).sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order) : [];
            if (found.length) out.push(rowsOf(found, `Movimientos con «${q}»`));
            else {
                out.push(card(r ? say(r, f, q) : { title: 'No entendí la pregunta', sub: 'Pregunta por un rubro, una persona, una tienda, un monto o una fecha.' }));
                out.push(chips('Prueba con', ctx));
            }
        } else {
            out.push(card(say(r, f, q)));
            if (r.groups?.length) {
                const g = r.groups.find(x => x.name === picked);
                if (r.groups.length > 1) out.push(bars(r.groups.slice(0, 6).map(x => ({ name: groupName(r, x, f), value: x.pen || x.usd, on: x === g, pick: () => { picked = x === g ? null : x.name; shown = 12; paint(); } }))));
                out.push(rowsOf((g || r).rows, g ? groupName(r, g, f) : 'Movimientos'));
            } else {
                if (r.kind === 'compare' && r.other) out.push(bars([{ name: r.period.text.replace(/^en /, '').replace(/^./, c => c.toUpperCase()), value: r.pen, on: true }, { name: r.other.text.replace(/^en /, '').replace(/^./, c => c.toUpperCase()), value: r.other.pen }]));
                if (r.rows.length) out.push(rowsOf(r.kind === 'top' ? r.rows.slice(0, 5) : r.rows, r.kind === 'top' ? 'Los más altos' : 'Movimientos'));
            }
        }
        box.replaceChildren(...out);
    }

    /** Mientras se escribe no se dice «no encontré»: la palabra puede estar a medias. */
    function answer(sure) {
        clearTimeout(timer);
        const q = input.value.trim(), ctx = context(), r = q ? ask(q, ctx) : null;
        clear.hidden = !input.value;
        if (!sure && q && (!r || r.kind === 'nothing')) { timer = setTimeout(() => answer(true), 900); return; }
        const fresh = q !== asked;
        asked = q; last = { r, q, ctx };
        if (fresh) { shown = 12; picked = null; }
        paint();
        if (fresh) { box.parentElement.scrollTop = 0; box.classList.remove('is-new'); void box.offsetWidth; box.classList.add('is-new'); }
    }
    input.addEventListener('input', () => { clear.hidden = !input.value; clearTimeout(timer); timer = setTimeout(() => answer(!input.value), input.value ? 350 : 0); });
    $('askForm').addEventListener('submit', e => { e.preventDefault(); input.blur(); answer(true); });
    clear.addEventListener('click', () => { input.value = ''; answer(true); input.focus(); });
    window.openAsk = () => { openM('searchModal'); answer(true); setTimeout(() => { if (!input.value) input.focus({ preventScroll: true }); }, 100); };
    // Si un movimiento cambia con la ventana abierta, la respuesta también.
    window.renderAsk = () => { if ($('searchModal').classList.contains('active')) answer(true); };
    $('hdrSearchBtn').addEventListener('click', window.openAsk);
})();
