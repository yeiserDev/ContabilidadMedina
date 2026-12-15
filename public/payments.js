/* Payments — the catalogue of Peruvian payment methods (banks, cajas and
   wallets) with their brand icons, and the money inputs that type like a
   calculator: numeric keypad, thousands separators and two decimals. */
(() => {
    'use strict';

    /* ---------- Payment methods ----------
       Each brand shows its official app icon (wallets/<id>.webp, 96px so it
       stays sharp at 3x). Plin has no app of its own — it lives inside the
       banks' apps — and cash has no brand, so those two are drawn here.
       tint: the brand's two colours, which light up the record detail. */
    const WALLETS = [
        { id: 'yape', name: 'Yape', group: 'Billeteras', tint: ['#742284', '#10CBB4'] },
        { id: 'plin', name: 'Plin', group: 'Billeteras', draw: 'plin', tint: ['#00C9B7', '#0A84E0'] },
        { id: 'applepay', name: 'Apple Pay', group: 'Billeteras', symbol: 'contactless', tint: ['#77777A', '#434347'] },
        { id: 'bcp', name: 'BCP', group: 'Bancos', tint: ['#0A3CC2', '#FF7A00'] },
        { id: 'interbank', name: 'Interbank', group: 'Bancos', tint: ['#00A94F', '#0039A6'] },
        { id: 'bbva', name: 'BBVA', group: 'Bancos', tint: ['#1464A5', '#2DCCCD'] },
        { id: 'scotiabank', name: 'Scotiabank', group: 'Bancos', tint: ['#EC111A', '#FF7A59'] },
        { id: 'nacion', name: 'Banco de la Nación', group: 'Bancos', tint: ['#D0021B', '#F2A900'] },
        { id: 'banbif', name: 'BanBif', group: 'Bancos', tint: ['#0066B3', '#00AEEF'] },
        { id: 'pichincha', name: 'Banco Pichincha', group: 'Bancos', tint: ['#E0A800', '#0F265C'] },
        { id: 'mibanco', name: 'Mibanco', group: 'Bancos', tint: ['#00A651', '#F5C400'] },
        { id: 'cajahuancayo', name: 'Caja Huancayo', group: 'Cajas', tint: ['#E30613', '#F9B000'] },
        { id: 'cajaarequipa', name: 'Caja Arequipa', group: 'Cajas', tint: ['#003DA5', '#E4002B'] },
        { id: 'efectivo', name: 'Efectivo', group: 'Otros', draw: 'cash', tint: ['#1E9E5A', '#8BD450'] }
    ];
    const byId = Object.fromEntries(WALLETS.map(wallet => [wallet.id, wallet]));

    const DRAWN = {
        plin: '<defs><linearGradient id="wg-plin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00D7C2"/><stop offset="1" stop-color="#0A84E0"/></linearGradient></defs>'
            + '<rect width="24" height="24" fill="url(#wg-plin)"/>'
            + '<text x="12" y="12.6" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="8.8" letter-spacing="-.35" fill="#fff">plin</text>',
        cash: '<rect width="24" height="24" fill="#1E9E5A"/>'
            + '<rect x="4" y="7.5" width="16" height="9" rx="1.6" fill="none" stroke="#fff" stroke-width="1.5"/>'
            + '<circle cx="12" cy="12" r="2.1" fill="#fff"/>'
            + '<circle cx="6.9" cy="12" r=".8" fill="#fff"/><circle cx="17.1" cy="12" r=".8" fill="#fff"/>'
    };

    const walletOf = id => byId[id] || byId.efectivo;
    window.WALLETS = WALLETS;
    window.WALLET_IDS = WALLETS.map(wallet => wallet.id);
    window.getWalletName = id => walletOf(id).name;
    window.getWalletTint = id => walletOf(id).tint;
    window.getWalletIcon = (id, size = 22) => {
        const wallet = walletOf(id);
        if (wallet.symbol) {
            return `<span class="wallet-icon material-symbols-outlined" style="font-size:${size}px" role="img" aria-label="${wallet.name}" title="${wallet.name}">${wallet.symbol}</span>`;
        }
        if (wallet.draw) {
            return `<svg class="wallet-icon" width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="${wallet.name}">${DRAWN[wallet.draw]}</svg>`;
        }
        return `<img class="wallet-icon" src="wallets/${wallet.id}.webp" width="${size}" height="${size}" alt="${wallet.name}" title="${wallet.name}" decoding="async">`;
    };

    /* ---------- Money inputs ----------
       type="text" + inputmode="decimal" opens the numeric keypad on phones.
       The value is shown as 1,234.56; a typed comma counts as the decimal
       point, because the Spanish keypad offers "," as its decimal key. */
    const significant = char => /[\d.]/.test(char);
    function format(raw, caret) {
        let before = 0;
        for (let i = 0; i < caret; i++) if (significant(raw[i])) before++;
        let clean = raw.replace(/[^\d.]/g, '');
        const dot = clean.indexOf('.');
        if (dot >= 0) clean = clean.slice(0, dot + 1) + clean.slice(dot + 1).replace(/\./g, '').slice(0, 2);
        let [whole, decimals] = clean.split('.');
        whole = whole.replace(/^0+(?=\d)/, '').slice(0, 9);
        if (!whole && decimals !== undefined) { whole = '0'; before++; }
        const out = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals !== undefined ? `.${decimals}` : '');
        let pos = 0, seen = 0;
        while (pos < out.length && seen < before) { if (significant(out[pos])) seen++; pos++; }
        return { out, pos };
    }
    window.parseMoney = value => {
        const number = parseFloat(String(value ?? '').replace(/,/g, ''));
        return Number.isFinite(number) ? number : NaN;
    };
    window.formatMoneyInput = value => {
        const number = window.parseMoney(value);
        return Number.isFinite(number) ? number.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '';
    };
    function enhance(input) {
        if (input.dataset.moneyReady) return;
        input.dataset.moneyReady = '1';
        input.addEventListener('beforeinput', event => {
            if (event.inputType !== 'insertText' || event.data == null) return;
            if (/^\d+$/.test(event.data)) return;
            event.preventDefault();
            if ((event.data === ',' || event.data === '.') && !input.value.includes('.')) {
                input.setRangeText('.', input.selectionStart, input.selectionEnd, 'end');
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
        input.addEventListener('input', () => {
            const { out, pos } = format(input.value, input.selectionStart ?? input.value.length);
            if (out === input.value) return;
            input.value = out;
            if (document.activeElement === input) input.setSelectionRange(pos, pos);
        });
        input.addEventListener('blur', () => { if (input.value.endsWith('.')) input.value = input.value.slice(0, -1); });
    }
    document.querySelectorAll('input[data-money]').forEach(enhance);
})();
