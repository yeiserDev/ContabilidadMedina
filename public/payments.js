/* Payments — the catalogue of Peruvian payment methods (banks, cajas and
   wallets) with their brand marks, and the money inputs that type like a
   calculator: numeric keypad, thousands separators and two decimals. */
(() => {
    'use strict';

    /* ---------- Payment methods ----------
       Every bank and wallet shows its official app icon (logos/<id>.webp, see
       walletLogo in app.js). `bg` paints the method chip. */
    const WALLETS = [
        { id: 'yape', name: 'Yape', group: 'Billeteras', bg: ['#8E2A9E', '#4A0D5C'] },
        { id: 'plin', name: 'Plin', group: 'Billeteras', bg: ['#00C9B7', '#0089D1'] },
        { id: 'applepay', name: 'Apple Pay', group: 'Billeteras', bg: ['#515155', '#252527'] },
        { id: 'bcp', name: 'BCP', group: 'Bancos', bg: ['#0A3FB0', '#002A8D'] },
        { id: 'interbank', name: 'Interbank', group: 'Bancos', bg: ['#05BE50', '#00873A'] },
        { id: 'bbva', name: 'BBVA', group: 'Bancos', bg: ['#1464A5', '#072146'] },
        { id: 'scotiabank', name: 'Scotiabank', group: 'Bancos', bg: ['#EC111A', '#B30C12'] },
        { id: 'nacion', name: 'Banco de la Nación', group: 'Bancos', bg: ['#E2231A', '#A5150F'] },
        { id: 'banbif', name: 'BanBif', group: 'Bancos', bg: ['#1B3A8C', '#00205B'] },
        { id: 'pichincha', name: 'Banco Pichincha', group: 'Bancos', bg: ['#FFDD00', '#F2C200'], ink: '#0F265C' },
        { id: 'mibanco', name: 'Mibanco', group: 'Bancos', bg: ['#00A859', '#007A41'] },
        { id: 'cajahuancayo', name: 'Caja Huancayo', group: 'Cajas', bg: ['#E31E24', '#A8141A'] },
        { id: 'cajaarequipa', name: 'Caja Arequipa', group: 'Cajas', bg: ['#D7282F', '#9E1A20'] },
        { id: 'efectivo', name: 'Efectivo', group: 'Otros' }
    ];
    const byId = Object.fromEntries(WALLETS.map(wallet => [wallet.id, wallet]));
    const legacyIcon = window.getWalletIcon;

    const walletOf = id => byId[id] || byId.efectivo;
    window.WALLETS = WALLETS;
    window.WALLET_IDS = WALLETS.map(wallet => wallet.id);
    window.getWalletName = id => walletOf(id).name;
    window.getWalletIcon = (id, size = 22) => {
        const wallet = walletOf(id);
        return wallet.bg ? window.walletLogo(wallet.id, size) : legacyIcon(wallet.id, size);
    };
    // Logo del banco según el nombre que tenga la tarjeta; nada si no lo conocemos.
    window.getBankLogo = (name, size) => {
        const bank = WALLETS.find(wallet => /Bancos|Cajas/.test(wallet.group) && String(name).toLowerCase().includes(wallet.name.toLowerCase()));
        return bank ? window.walletLogo(bank.id, size) : '';
    };
    window.getPayChip = id => {
        const wallet = walletOf(id);
        const key = wallet.id;
        const rings = key === 'yape' ? '<span class="vr-pay-ring"></span><span class="vr-pay-ring"></span>' : '';
        // Cash has its own chip style; the rest take their brand colours.
        const style = wallet.bg ? ` style="background:linear-gradient(135deg, ${wallet.bg[0]}, ${wallet.bg[1]});color:${wallet.ink || '#fff'}"` : '';
        return `<span class="vr-pay vr-pay--${key}"${style}>${rings}`
            + `<span class="vr-pay-ic">${window.getWalletIcon(key, 22)}</span>`
            + `<span class="vr-pay-nm">${wallet.name}</span></span>`;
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
        return Number.isFinite(number) ? number.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(number) ? 0 : 2, maximumFractionDigits: 2 }) : '';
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
