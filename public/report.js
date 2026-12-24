/* Reporte PDF: estado de cuenta por ciclo, por año o completo.
   La primera hoja resume y las siguientes detallan los movimientos. */
(() => {
    'use strict';
    const get = id => document.getElementById(id);
    const W = 210, H = 297, M = 14, RIGHT = W - M, BOTTOM = 279;
    const INK = [20, 23, 31], GRAY = [87, 93, 107], LINE = [226, 231, 239], SOFT = [241, 245, 248];
    const BRAND = [15, 73, 204], ORANGE = [240, 100, 15], GREEN = [21, 128, 61], WHITE = [255, 255, 255];
    const FONTS = { text: 'report-regular', bold: 'report-bold', title: 'report-title' };

    /* ---- Datos ---- */
    const amountOf = record => Number(record.amount) || 0;
    const sum = rows => rows.reduce((total, row) => total + amountOf(row), 0);
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    // Las fuentes no traen emojis: se quitan para no dejar huecos.
    const clean = value => String(value ?? '').replace(/[^\u0020-\u024F\u2010-\u2026\u20AC]/g, '').replace(/\s+/g, ' ').trim();
    const longDate = (iso, year = true) => { const d = d2(iso);return `${d.getDate()} de ${MES[d.getMonth()].toLowerCase()}${year ? ` de ${d.getFullYear()}` : ''}`; };
    const shortDate = iso => `${dayNum(iso)} ${monShort(iso).toLowerCase()}`;
    const isoOf = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

    function range(from, to) {
        if (from === to) return longDate(from);
        const a = d2(from), b = d2(to);
        if (a.getFullYear() !== b.getFullYear()) return `${longDate(from)} al ${longDate(to)}`;
        return `${a.getMonth() === b.getMonth() ? a.getDate() : longDate(from, false)} al ${longDate(to)}`;
    }

    function periods() {
        const dates = allDates(), now = today();
        if (!dates.length) return [];
        const last = dates.at(-1) > now ? dates.at(-1) : now;
        const cycles = getCycles();
        const cycle = cycles.find(item => item.id === get('monthFilter').value) || cycles[0];
        const year = get('summaryYear').value || now.slice(0, 4);
        const list = [];
        if (cycle) {
            const from = isoOf(cycle.start);
            const to = cycle.end.getFullYear() > 2090 ? last : isoOf(new Date(Math.max(cycle.start, cycle.end - 864e5 / 2)));
            list.push({ id: 'cycle', name: cycle === cycles[0] ? 'Ciclo actual' : 'Ciclo elegido', from, to });
        }
        list.push({ id: 'year', name: `Año ${year}`, from: `${year}-01-01`, to: year === now.slice(0, 4) ? (last.startsWith(year) ? last : now) : `${year}-12-31` });
        list.push({ id: 'all', name: 'Todo el historial', from: dates[0], to: last });
        return list;
    }

    function collect(period) {
        const inside = record => record.date >= period.from && record.date <= period.to;
        const income = deposits.filter(inside), spent = expenses.filter(inside);
        const group = (rows, keyOf) => {
            const map = new Map();
            rows.forEach(row => { const key = keyOf(row), item = map.get(key) || { key, total: 0, n: 0 };item.total += amountOf(row);item.n++;map.set(key, item); });
            return [...map.values()].sort((a, b) => b.total - a.total);
        };
        const months = new Map();
        [[income, 'income'], [spent, 'spent']].forEach(([rows, kind]) => rows.forEach(row => {
            const key = row.date.slice(0, 7), item = months.get(key) || { key, income: 0, spent: 0 };
            item[kind] += amountOf(row);months.set(key, item);
        }));
        const opening = balBefore(period.from), totalIn = sum(income), totalOut = sum(spent);
        // El promedio cuenta desde el primer registro, no desde el 1 de enero.
        const first = allDates()[0], since = first > period.from ? first : period.from;
        const until = period.to < today() ? period.to : today();
        return {
            income, spent, totalIn, totalOut, opening, closing: opening + totalIn - totalOut,
            days: Math.max(1, Math.round((d2(until) - d2(since)) / 864e5) + 1),
            categories: group(spent, row => row.category || 'Sin rubro'),
            wallets: group(spent, row => window.WALLET_IDS.includes(row.wallet) ? row.wallet : 'efectivo'),
            months: [...months.values()].sort((a, b) => a.key.localeCompare(b.key)),
            top: [...spent].sort((a, b) => amountOf(b) - amountOf(a)).slice(0, 5),
            rows: [...income.map((row, i) => ({ row, i, kind: 'in' })), ...spent.map((row, i) => ({ row, i, kind: 'out' }))]
                .sort((a, b) => b.row.date.localeCompare(a.row.date) || (a.kind === b.kind ? b.i - a.i : a.kind === 'out' ? -1 : 1))
        };
    }

    /* ---- Recursos ---- */
    let resources, ready = null;
    const base64 = async name => {
        const response = await fetch(`fonts/${name}.ttf`);
        if (!response.ok) throw new Error(name);
        const bytes = new Uint8Array(await response.arrayBuffer());
        let text = '';
        for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(text);
    };
    const canvasOf = (w, h) => { const canvas = document.createElement('canvas');canvas.width = w;canvas.height = h;return canvas; };
    async function logo(id) {
        const image = new Image();image.src = `logos/${id}.webp`;await image.decode();
        const canvas = canvasOf(120, 120), ctx = canvas.getContext('2d');
        ctx.beginPath();ctx.roundRect(0, 0, 120, 120, 30);ctx.clip();ctx.drawImage(image, 0, 0, 120, 120);
        return canvas.toDataURL('image/png');
    }
    // Se piden al abrir la hoja, para que el PDF salga en cuanto se toca el botón.
    function load() {
        resources ||= (async () => {
            const fonts = {};
            await Promise.all(Object.values(FONTS).map(async name => { fonts[name] = await base64(name); }));
            const logos = {};
            await Promise.all(window.WALLET_IDS.filter(id => id !== 'efectivo').map(async id => { try { logos[id] = await logo(id); } catch { /* Sin logo queda el nombre. */ } }));
            return ready = { fonts, logos };
        })().catch(error => { resources = null;throw error; });
        return resources;
    }

    // El mismo degradado de las cabeceras de la app (--mesh-bar), con las esquinas de abajo redondeadas.
    function heroImage(w, h) {
        const scale = 7, canvas = canvasOf(w * scale, h * scale), ctx = canvas.getContext('2d'), cw = canvas.width, ch = canvas.height;
        ctx.fillStyle = '#fff';ctx.fillRect(0, 0, cw, ch);
        ctx.beginPath();ctx.roundRect(0, -60, cw, ch + 60, 8 * scale);ctx.clip();
        ctx.fillStyle = '#011F5F';ctx.fillRect(0, 0, cw, ch);
        const glow = (x, y, rx, ry, rgb, stops) => {
            ctx.save();ctx.translate(x * cw, y * ch);ctx.scale(rx * cw, ry * ch);
            const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            stops.forEach(([at, alpha]) => fill.addColorStop(at, `rgba(${rgb},${alpha})`));
            ctx.fillStyle = fill;ctx.fillRect(-9, -9, 18, 18);ctx.restore();
        };
        glow(1.08, .6, .8, 1.7, '2,46,171', [[0, 1], [.24, 1], [.42, .84], [.62, .5], [.82, .17], [1, 0]]);
        glow(-.06, 1.18, .62, 1.5, '210,84,10', [[0, 1], [.16, .9], [.34, .68], [.56, .38], [.78, .13], [1, 0]]);
        const night = ctx.createLinearGradient(0, 0, 0, ch);
        night.addColorStop(0, 'rgba(10,26,74,1)');night.addColorStop(.75, 'rgba(10,26,74,0)');
        ctx.fillStyle = night;ctx.fillRect(0, 0, cw, ch);
        return canvas.toDataURL('image/jpeg', .93);
    }

    /* ---- Documento ---- */
    function build(period, { fonts, logos }) {
        const data = collect(period);
        const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
        Object.values(FONTS).forEach(name => { doc.addFileToVFS(`${name}.ttf`, fonts[name]);doc.addFont(`${name}.ttf`, name, 'normal'); });
        doc.setProperties({ title: `Reporte Conta Medina: ${range(period.from, period.to)}`, creator: 'Conta Medina' });
        const write = (text, x, y, { size = 9.5, font = 'text', color = INK, align = 'left' } = {}) => {
            doc.setFont(FONTS[font], 'normal');doc.setFontSize(size);doc.setTextColor(...color);doc.text(text, x, y, { align });
        };
        const widthOf = (text, size, font = 'text') => { doc.setFont(FONTS[font], 'normal');doc.setFontSize(size);return doc.getTextWidth(text); };
        const fit = (value, width, size, font) => {
            const text = clean(value);
            if (widthOf(text, size, font) <= width) return text;
            let low = 0, high = text.length;
            while (low < high) { const mid = Math.ceil((low + high) / 2);if (widthOf(`${text.slice(0, mid).trimEnd()}…`, size, font) <= width) low = mid; else high = mid - 1; }
            return `${text.slice(0, low).trimEnd()}…`;
        };
        const block = (x, y, w, h, r, color) => { doc.setFillColor(...color);doc.roundedRect(x, y, w, h, r, r, 'F'); };
        const rule = (x1, x2, y) => { doc.setDrawColor(...LINE);doc.setLineWidth(.2);doc.line(x1, y, x2, y); };
        const mark = (x, y, size, color) => {
            const u = size / 20;
            doc.setLineCap('round');doc.setLineJoin('round');doc.setLineWidth(3.4 * u);
            doc.setDrawColor(...color);doc.lines([[0, -11.4 * u], [5.6 * u, 4.9 * u], [5.4 * u, -4.7 * u]], x + 2 * u, y + 15.2 * u, [1, 1], 'S');
            doc.setDrawColor(...ORANGE);doc.line(x + 18 * u, y + 3 * u, x + 18 * u, y + 15.2 * u);
            doc.setLineCap('butt');doc.setLineJoin('miter');
        };
        const colorOf = name => {
            const hex = COLORS[Math.max(0, categories.indexOf(name)) % COLORS.length];
            return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
        };
        const share = value => {
            const part = data.totalOut ? value / data.totalOut * 100 : 0;
            return part > 0 && part < 1 ? '<1%' : `${Math.round(part)}%`;
        };
        const heading = (text, x, y) => write(text, x, y, { size: 13, font: 'title' });

        // Cabecera
        doc.addImage(heroImage(W, 62), 'JPEG', 0, 0, W, 62);
        mark(M, 11.4, 9, WHITE);
        write('Conta Medina', M + 12, 17.6, { size: 13, font: 'title', color: WHITE });
        write(`Emitido el ${longDate(today())}`, RIGHT, 17.4, { size: 9, color: WHITE, align: 'right' });
        write('Reporte de movimientos', M, 32.5, { size: 10.5, color: WHITE });
        const periodText = range(period.from, period.to);
        write(periodText, M, 41, { size: widthOf(periodText, 19, 'title') > RIGHT - M ? 15 : 19, font: 'title', color: WHITE });

        // Cuenta del período: saldo anterior + ingresos - gastos = saldo final
        doc.setDrawColor(...LINE);doc.setLineWidth(.25);doc.setFillColor(...WHITE);doc.roundedRect(M, 49, RIGHT - M, 27, 5, 5, 'FD');
        const column = (RIGHT - M) / 4;
        [['Tenías', data.opening, INK], ['Ingresó', data.totalIn, GREEN], ['Gastaste', data.totalOut, INK], ['Te queda', data.closing, data.closing < 0 ? [194, 47, 40] : BRAND]].forEach(([label, value, color], i) => {
            const x = M + column * i + 6;
            if (i) { doc.setDrawColor(...LINE);doc.setLineWidth(.2);doc.line(M + column * i, 55, M + column * i, 70); }
            write(label, x, 59, { size: 9.5, color: GRAY });
            let size = 15;const text = (value < 0 ? '-' : '') + money(Math.abs(value));
            while (size > 9 && widthOf(text, size, 'title') > column - 9) size -= .5;
            write(text, x, 67.5, { size, font: 'title', color });
        });

        // Tres datos en lenguaje simple
        const top = data.categories[0], biggest = data.top[0];
        const facts = data.totalOut ? [
            ['Gasto por día', money(data.totalOut / data.days), `Promedio de ${count(data.days, 'día', 'días')}`],
            ['Donde más gastaste', top.key, `${money(top.total)}, el ${share(top.total)}`],
            ['Tu gasto más alto', money(biggest.amount), `${clean(window.expenseName(biggest)) || clean(biggest.category)}, ${shortDate(biggest.date)}`]
        ] : [];
        let y = 88;
        if (facts.length) {
            const each = (RIGHT - M - 8) / 3;
            facts.forEach(([label, value, note], i) => {
                const x = M + i * (each + 4);
                block(x, 81, each, 23, 4, SOFT);
                write(label, x + 5, 87.6, { size: 9, color: GRAY });
                write(fit(value, each - 10, 12.5, 'title'), x + 5, 94.2, { size: 12.5, font: 'title' });
                write(fit(note, each - 10, 9), x + 5, 99.8, { size: 9, color: GRAY });
            });
            y = 116;
        }

        // Columna izquierda: en qué. Columna derecha: cómo y cuándo.
        const split = 121, start = y;let left = y, right = y;
        if (data.totalOut) {
            heading('En qué gastaste', M, y);
            let x = M;const full = split - M - 7;
            data.categories.forEach(item => { const w = full * item.total / data.totalOut;doc.setFillColor(...colorOf(item.key));doc.rect(x, y + 4, Math.max(.1, w - (w > 1 ? .5 : 0)), 3.4, 'F');x += w; });
            left = y + 14.5;
            const max = Math.floor((BOTTOM - left) / 7);
            const shown = data.categories.length > max ? data.categories.slice(0, max - 1) : data.categories;
            const rest = data.categories.slice(shown.length);
            const list = rest.length ? [...shown, { key: `Otros ${rest.length} rubros`, total: sum(rest.map(item => ({ amount: item.total }))), n: rest.reduce((n, item) => n + item.n, 0), rest: true }] : shown;
            const end = split - 7;
            list.forEach((item, i) => {
                if (i) rule(M + 5.5, end, left - 4.6);
                doc.setFillColor(...(item.rest ? GRAY : colorOf(item.key)));doc.circle(M + 1.4, left - 1.15, 1.25, 'F');
                const times = count(item.n, 'gasto', 'gastos'), name = fit(item.key, 42, 10);
                write(name, M + 5.5, left, { size: 10 });
                write(times, M + 5.5 + widthOf(name, 10) + 2.2, left, { size: 8.5, color: GRAY });
                write(money(item.total), end - 12, left, { size: 10, font: 'bold', align: 'right' });
                write(share(item.total), end, left, { size: 9, color: GRAY, align: 'right' });
                left += 7;
            });

            heading('Cómo pagaste', split, y);
            right = y + 9.5;
            data.wallets.forEach((item, i) => {
                if (i) rule(split + 9.5, RIGHT, right - 5.9);
                if (logos[item.key]) doc.addImage(logos[item.key], 'PNG', split, right - 4.4, 6.4, 6.4, item.key, 'FAST');
                else { block(split, right - 4.4, 6.4, 6.4, 1.6, [225, 243, 231]);write('S/', split + 3.2, right - .1, { size: 8, font: 'bold', color: GREEN, align: 'center' }); }
                write(fit(window.getWalletName(item.key), 26, 10), split + 9.5, right, { size: 10 });
                write(money(item.total), RIGHT - 10, right, { size: 10, font: 'bold', align: 'right' });
                write(share(item.total), RIGHT, right, { size: 9, color: GRAY, align: 'right' });
                right += 8.6;
            });
            right += 8;

            if (period.id !== 'cycle' && data.months.length > 1) {
                const space = BOTTOM - right - 8.5, months = data.months.slice(-Math.min(12, Math.max(1, Math.floor(space / 7.6))));
                const step = Math.min(10.5, space / months.length);
                if (months.length > 1) {
                    heading(months.length < data.months.length ? `Últimos ${months.length} meses` : 'Mes a mes', split, right);
                    [['Ingresó', BRAND, 22], ['Gastaste', ORANGE, 0]].forEach(([label, color, gap]) => {
                        const at = RIGHT - gap - widthOf(label, 8.5);
                        doc.setFillColor(...color);doc.circle(at - 2.2, right - 1.1, .9, 'F');write(label, at, right, { size: 8.5, color: GRAY });
                    });
                    right += 8.5;
                    const most = Math.max(...months.map(item => Math.max(item.income, item.spent)), 1), sameYear = months[0].key.slice(0, 4) === months.at(-1).key.slice(0, 4);
                    months.forEach(item => {
                        const [year, month] = item.key.split('-');
                        write(`${MES_S[month - 1]}${sameYear ? '' : ` ${year.slice(2)}`}`, split, right + 1.2, { size: 9, color: GRAY });
                        [[item.income, BRAND, -1.4], [item.spent, ORANGE, 2.2]].forEach(([value, color, dy]) => {
                            if (value) block(split + 13, right + dy - 1.2, Math.max(.8, 31 * value / most), 2.2, .4, color);
                            write(money(value), RIGHT, right + dy + .9, { size: 8, align: 'right' });
                        });
                        right += step;
                    });
                }
            } else if (data.top.length > 2 && right + 8 + data.top.length * 10 < BOTTOM) {
                heading('Tus gastos más altos', split, right);
                right += 9;
                data.top.forEach((row, i) => {
                    if (i) rule(split, RIGHT, right - 4.6);
                    write(fit(window.expenseName(row) || row.category, 45, 10), split, right, { size: 10 });
                    write(money(row.amount), RIGHT, right, { size: 10, font: 'bold', align: 'right' });
                    write(fit(`${shortDate(row.date)}, ${clean(row.category)}`, 60, 8.5), split, right + 3.9, { size: 8.5, color: GRAY });
                    right += 10.4;
                });
            }
        }

        // Movimientos: la fecha solo en el primero de cada día
        const cols = { date: M, text: M + 21, category: 104, wallet: 146 };
        const tableHead = () => {
            block(M, y, RIGHT - M, 8, 2.5, SOFT);
            [['Fecha', cols.date + 3], ['Descripción', cols.text], ['Rubro', cols.category], ['Pagaste con', cols.wallet]].forEach(([label, x]) => write(label, x, y + 5.3, { size: 8.5, color: GRAY }));
            write('Importe', RIGHT - 3, y + 5.3, { size: 8.5, color: GRAY, align: 'right' });
            y += 13.4;
        };
        const newPage = () => {
            doc.addPage();
            mark(M, 10.2, 6, BRAND);
            write('Conta Medina', M + 8, 14.4, { size: 10, font: 'title' });
            write(periodText, RIGHT, 14.2, { size: 9, color: GRAY, align: 'right' });
            rule(M, RIGHT, 19.5);
            y = 30;
        };
        y = data.totalOut ? Math.max(left, right, start) + 6 : y;
        if (y > BOTTOM - 60) newPage();
        heading('Movimientos', M, y);
        write(count(data.rows.length, 'movimiento', 'movimientos'), RIGHT, y, { size: 9, color: GRAY, align: 'right' });
        y += 5;tableHead();
        let previous = '';
        const severalYears = period.from.slice(0, 4) !== period.to.slice(0, 4);
        data.rows.forEach(({ row, kind }) => {
            if (y > BOTTOM) { newPage();y -= 5;tableHead();previous = ''; }
            const isNew = row.date !== previous, entry = kind === 'in';
            if (previous) rule(isNew ? M : cols.text, RIGHT, y - 4.6);
            if (isNew) write(`${shortDate(row.date)}${severalYears ? ` ${row.date.slice(2, 4)}` : ''}`, cols.date + 3, y, { size: 9.5, font: 'bold' });
            write(fit((entry ? row.description : window.expenseName(row)) || (entry ? `Depósito ${row.type || ''}` : row.category), cols.category - cols.text - 4, 9.5), cols.text, y);
            write(fit(entry ? 'Ingreso' : row.category, cols.wallet - cols.category - 4, 9), cols.category, y, { size: 9, color: GRAY });
            if (!entry) write(fit(window.getWalletName(row.wallet), 24, 9), cols.wallet, y, { size: 9, color: GRAY });
            write(`${entry ? '+' : '-'}${money(row.amount)}`, RIGHT - 3, y, { font: 'bold', color: entry ? GREEN : INK, align: 'right' });
            previous = row.date;y += 7;
        });
        if (y > BOTTOM - 4) newPage();
        block(M, y - 3.4, RIGHT - M, 10, 2.5, SOFT);
        write('Total', M + 3, y + 3, { font: 'bold' });
        write(`Ingresó ${money(data.totalIn)}`, 132, y + 3, { color: GREEN, font: 'bold', align: 'right' });
        write(`Gastaste ${money(data.totalOut)}`, RIGHT - 3, y + 3, { font: 'bold', align: 'right' });

        const pages = doc.internal.getNumberOfPages();
        for (let page = 1; page <= pages; page++) {
            doc.setPage(page);
            write('Reporte personal hecho con tus registros. No es un documento bancario.', M, H - 9, { size: 8, color: GRAY });
            write(`Página ${page} de ${pages}`, RIGHT, H - 9, { size: 8, color: GRAY, align: 'right' });
        }
        return doc;
    }

    /* ---- Hoja para elegir el período ---- */
    let options = [], pending = null;
    const button = get('reportDownload');
    // En el celular sale el menú de compartir del sistema; en computadora se descarga.
    const canShare = () => matchMedia('(pointer: coarse)').matches
        && !!navigator.canShare?.({ files: [new File([''], 'reporte.pdf', { type: 'application/pdf' })] });
    const idleLabel = () => canShare() ? 'Compartir o guardar' : 'Descargar PDF';
    get('reportPeriods').addEventListener('change', () => { pending = null;button.textContent = idleLabel(); });
    function download(file) {
        const link = document.createElement('a'), url = URL.createObjectURL(file);
        link.href = url;link.download = file.name;document.body.append(link);link.click();link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 40_000);
    }
    get('openReportModal').addEventListener('click', () => {
        get('sidebarOverlay').click();
        options = periods();
        if (!options.length) { toast('Aún no hay movimientos para el reporte.', 'err');return; }
        get('reportPeriods').replaceChildren(...options.map((period, i) => {
            const label = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span'), name = document.createElement('b'), note = document.createElement('small');
            const { rows } = collect(period);
            input.type = 'radio';input.name = 'reportPeriod';input.value = period.id;input.checked = i === 0;input.disabled = !rows.length;
            name.textContent = period.name;note.textContent = rows.length ? `${range(period.from, period.to)} · ${count(rows.length, 'movimiento', 'movimientos')}` : 'Sin movimientos';
            text.append(name, note);label.append(input, text);
            return label;
        }));
        const enabled = [...get('reportPeriods').querySelectorAll('input')].find(input => !input.disabled);
        if (enabled) enabled.checked = true;
        pending = null;button.textContent = idleLabel();
        openM('reportModal');
        load().catch(() => {});
    });
    button.addEventListener('click', async () => {
        const chosen = options.find(period => period.id === get('reportPeriods').querySelector('input:checked')?.value);
        if (!chosen || button.disabled) return;
        button.disabled = true;button.textContent = 'Preparando…';
        let label = idleLabel();
        try {
            if (!pending) {
                if (!window.jspdf) throw new Error('jspdf');
                // Sin esperas si ya está cargado: iOS solo deja compartir dentro del mismo toque.
                const blob = build(chosen, ready || await load()).output('blob');
                pending = new File([blob], `Conta-Medina_${chosen.from}_al_${chosen.to}.pdf`, { type: 'application/pdf' });
            }
            if (canShare()) await navigator.share({ files: [pending] });
            else download(pending);
            closeM('reportModal');
            toast('Reporte listo');
        } catch (error) {
            if (error.name === 'AbortError') return; // Cerró el menú sin elegir nada.
            if (pending && error.name === 'NotAllowedError') { label = 'Listo, toca para compartir';return; }
            console.error('Reporte PDF', error);
            if (pending) { download(pending);closeM('reportModal');return; }
            toast('No se pudo crear el reporte. Revisa tu conexión e inténtalo de nuevo.', 'err');
        } finally { button.disabled = false;button.textContent = label; }
    });
})();
