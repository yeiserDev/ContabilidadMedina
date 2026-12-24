/* ContaControl — App Logic with Firebase + Calendar & Reminders */

// DATA KEYS (localStorage fallback)
const KEYS = { d:'ct_deposits', e:'ct_expenses', c:'ct_categories', r:'ct_reminders', b:'ct_budgets', l:'ct_loans', p:'ct_lenders', cc:'ct_card', ct:'ct_card_txns', cs:'ct_card_sync' };
const DEF_CATS    = ['Devolución Dinero Prestado','Gastos Diarios','Petróleo Eduardo','Viático Eduardo'];
// Rubros que se resumen como "Personal" en el historial de cada día.
const PERSONAL_CATS = ['Gastos yeiser Uni'];
const DEF_LENDERS = ['Mirtha', 'Yeiser'];
// Orden validado: cada color se distingue del siguiente, también con daltonismo.
const COLORS = ['#1F63E6','#F0640F','#2F9BD6','#D9483B','#8250DF','#2E9E3F','#A855C7','#C28A00','#6C75D9','#C2410C'];
const DEF_REMINDERS = [
    { id:'r1', desc:'Pagar banco', day:3, repeat:'mensual' },
    { id:'r2', desc:'Pagar luz', day:1, repeat:'inicio' },
    { id:'r3', desc:'Pagar agua', day:1, repeat:'inicio' }
];

const loadLocal = (k,fb) => { try { const d=localStorage.getItem(k); return d?JSON.parse(d):fb; } catch{ return fb; } };
const saveLocal = (k,v) => localStorage.setItem(k,JSON.stringify(v));
const uid = () => Date.now().toString(36)+Math.random().toString(36).substr(2,5);
const stripBase64 = arr => arr.map(e => ({ ...e, imageUrls: (e.imageUrls||[]).filter(u=>!u.startsWith('data:')) }));

// Limpia base64 acumulado en localStorage al arrancar
(function cleanupStorage() {
    try {
        const raw = localStorage.getItem(KEYS.e);
        if (raw) {
            const parsed = JSON.parse(raw);
            const hasBase64 = parsed.some(e => (e.imageUrls||[]).some(u => u.startsWith('data:')));
            if (hasBase64) localStorage.setItem(KEYS.e, JSON.stringify(stripBase64(parsed)));
        }
    } catch(e) {
        try { localStorage.removeItem(KEYS.e); } catch(_) {}
    }
})();

let deposits = loadLocal(KEYS.d,[]);
let expenses = loadLocal(KEYS.e,[]);
let categories = loadLocal(KEYS.c,DEF_CATS);
let reminders = loadLocal(KEYS.r,DEF_REMINDERS);
let budgets   = loadLocal(KEYS.b,{});
let loans     = loadLocal(KEYS.l,[]);
let lenders   = loadLocal(KEYS.p, DEF_LENDERS);
// Tarjeta de crédito (card.js): ajustes, movimientos y estado de la lectura de correos.
let card      = loadLocal(KEYS.cc, {});
let cardTxns  = loadLocal(KEYS.ct, []);
let cardSync  = loadLocal(KEYS.cs, {});
let searchQuery = '';

// Backend de comprobantes. Como la app y el backend están en el MISMO proyecto
// (mismo origen), se deja vacío y las llamadas son relativas: /api/comprobantes.
const BACKEND_URL = '';

// ====== FIREBASE SYNC ======
let db = null;
let auth = null;
let firebaseReady = false;
let currentUser = null;

let dbListenerActive = false;
let pendingLedgerWrites = 0;
let pendingLedgerSnapshot = null;
let ledgerSeq = 0; // sube con cada dato nuevo, del servidor o de aquí
let knownImportedExpenses = importedExpenseVersions(stripBase64(expenses));

function isImportedExpense(row) {
    return row.source === 'apple-pay' || row.source === 'yape-email' || row.source === 'yape-shortcut' || row.source === 'bcp-shortcut' || row.source === 'plin-shortcut';
}

function isPrivateYapeReceipt(url) {
    return typeof url === 'string' && /^\/api\/comprobantes\/yape~[12]~[\w-]+$/.test(url);
}

function importedExpenseVersions(rows) {
    return new Map(rows.filter(isImportedExpense).map(row => [row.id, JSON.stringify(row)]));
}

function mergeImportedExpenses(local, remote, known) {
    const remoteImports = new Map((Array.isArray(remote) ? remote : [])
        .filter(isImportedExpense).map(row => [row.id, row]));
    const localIds = new Set(local.map(row => row.id));
    const merged = local.flatMap(row => {
        if (!known.has(row.id)) return [row];
        if (known.get(row.id) !== JSON.stringify(row)) {
            const before = JSON.parse(known.get(row.id));
            const previous = before.imageUrls || [];
            const incoming = remoteImports.get(row.id)?.imageUrls?.filter(url => isPrivateYapeReceipt(url) && !previous.includes(url)) || [];
            if (incoming.length) return [{ ...row, imageUrls: [...new Set([...(row.imageUrls || (row.imageUrl ? [row.imageUrl] : [])), ...incoming])] }];
            return [row];
        }
        return remoteImports.has(row.id) ? [remoteImports.get(row.id)] : [];
    });
    const newImports = [...remoteImports.values()].filter(row => !known.has(row.id) && !localIds.has(row.id));
    return { expenses: [...merged, ...newImports], newImports };
}

function applyLedgerSnapshot(data) {
    if (!data) return;
    ledgerSeq++;
    deposits   = data.deposits   || [];
    expenses   = data.expenses   || [];
    categories = data.categories || DEF_CATS;
    reminders  = data.reminders  || DEF_REMINDERS;
    budgets    = data.budgets     || {};
    loans      = data.loans      || [];
    lenders    = data.lenders    || DEF_LENDERS;
    knownImportedExpenses = importedExpenseVersions(stripBase64(expenses));
    card       = data.card       || {};
    cardTxns   = data.cardTxns   || [];
    cardSync   = data.cardSync   || {};
    saveLocal(KEYS.cc, card);
    saveLocal(KEYS.ct, cardTxns);
    saveLocal(KEYS.cs, cardSync);
    saveLocal(KEYS.d, deposits);
    saveLocal(KEYS.e, expenses);
    saveLocal(KEYS.c, categories);
    saveLocal(KEYS.r, reminders);
    saveLocal(KEYS.b, budgets);
    saveLocal(KEYS.l, loans);
    saveLocal(KEYS.p, lenders);
    renderAll();
}

function startDbListener() {
    if (dbListenerActive) return;
    dbListenerActive = true;
    db.ref('contacontrol').on('value', (snapshot) => {
        const data = snapshot.val();
        if (pendingLedgerWrites) pendingLedgerSnapshot = data;
        else applyLedgerSnapshot(data);
    });
}

function updateAuthUI(user) {
    const loginBtn    = document.getElementById('loginBtn');
    const userProfile = document.getElementById('userProfile');
    const userAvatar  = document.getElementById('userAvatar');
    const userNameDisplay = document.getElementById('userNameDisplay');
    if (user && !user.isAnonymous) {
        if (loginBtn)    loginBtn.style.display    = 'none';
        if (userProfile) userProfile.style.display = 'flex';
        if (userAvatar)  userAvatar.src = user.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.email.split('@')[0])}&background=4f46e5&color=fff`;
        if (userNameDisplay) userNameDisplay.textContent = user.email.split('@')[0];
    } else {
        if (loginBtn)    loginBtn.style.display    = 'flex';
        if (userProfile) userProfile.style.display = 'none';
    }
}

let lastYapeEmailCheck = 0;

function syncYapeEmails() {
    lastYapeEmailCheck = Date.now();
    return currentUser.getIdToken().then(token => fetch('/api/yape-emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token },
    })).catch(() => {});
}

function syncYapeEmailsWhenVisible() {
    if (!currentUser || document.visibilityState !== 'visible' || Date.now() - lastYapeEmailCheck < 300000) return;
    syncYapeEmails();
}

/** Lee la cuenta directo del servidor: iOS suele dormir la conexión en vivo. */
async function pullLedger() {
    if (!firebaseReady || !auth || !auth.currentUser) throw new Error('Sin sesión');
    // Con algo guardándose, lo de aquí es más nuevo que lo del servidor.
    if (pendingLedgerWrites) return;
    const seq = ledgerSeq;
    const token = await auth.currentUser.getIdToken();
    const res = await fetch(`${firebaseConfig.databaseURL.replace(/\/$/, '')}/contacontrol.json?auth=${encodeURIComponent(token)}`,
        { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error('No se pudo leer la cuenta');
    const data = await res.json();
    // Si mientras tanto llegó o se guardó algo, esta lectura ya es vieja.
    if (seq === ledgerSeq && !pendingLedgerWrites) applyLedgerSnapshot(data);
}

/** Jalar para actualizar (mobile-shell.js). Devuelve { ok, text } para la animación. */
window.refreshApp = async () => {
    if (!navigator.onLine) return { ok: false, text: 'Sin conexión' };
    const ids = () => [...expenses, ...deposits, ...cardTxns].map(row => row.id);
    const before = new Set(ids());
    // Una versión nueva de la app se instala y recarga sola (index.html).
    navigator.serviceWorker?.getRegistration().then(reg => reg && reg.update()).catch(() => {});
    if (currentUser) {
        const mail = document.body.classList.contains('card-mode') ? window.cardRefresh?.()
            : Date.now() - lastYapeEmailCheck > 15_000 ? syncYapeEmails() : null;
        // Los correos pueden tardar: si no llegan a tiempo, entran solos después.
        await Promise.race([mail, new Promise(done => setTimeout(done, 4000))]);
    }
    try { await pullLedger(); } catch (e) { return { ok: false, text: 'No se pudo actualizar' }; }
    const fresh = ids().filter(id => !before.has(id)).length;
    return { ok: true, text: fresh ? `${fresh} ${fresh === 1 ? 'movimiento nuevo' : 'movimientos nuevos'}` : 'Todo al día' };
};

document.addEventListener('visibilitychange', syncYapeEmailsWhenVisible);

function initFirebase() {
    if (typeof firebaseConfig === 'undefined' || firebaseConfig.apiKey === 'TU_API_KEY_AQUI') {
        console.log('⚠️ Firebase no configurado. Usando solo localStorage.');
        return;
    }
    try {
        firebase.initializeApp(firebaseConfig);
        db   = firebase.database();
        auth = firebase.auth();
        console.log('✅ Firebase conectado');

        auth.onAuthStateChanged(user => {
            if (currentUser && currentUser.uid !== user?.uid) {
                currentUser = null;
                privateReceiptPreviews.clear();
                document.querySelectorAll('img[data-private-receipt]').forEach(img => img.removeAttribute('src'));
            }
            if (!user) {
                // Nadie autenticado → entrar como anónimo para leer datos
                auth.signInAnonymously().catch(err => console.error('❌ Auth anónimo:', err));
                return;
            }
            // Usuario autenticado (anónimo o email)
            firebaseReady = true;
            currentUser = user.isAnonymous ? null : user; // solo email = acceso de escritura
            updateAuthUI(user);
            startDbListener();
            syncYapeEmailsWhenVisible();
            if (!user.isAnonymous && window.cardAutoSync) window.cardAutoSync();
            console.log(user.isAnonymous ? '👁 Modo lectura (anónimo)' : `🔐 Sesión activa: ${user.email}`);
        });

    } catch (err) {
        console.error('❌ Error Firebase:', err);
    }
}

// AUTH HANDLERS
if (document.getElementById('doLoginBtn')) {
    document.getElementById('doLoginBtn').addEventListener('click', () => {
        const email = document.getElementById('loginEmail').value.trim();
        const password = document.getElementById('loginPassword').value;
        if (!email || !password) {
            toast('Ingresa tu correo y contraseña', 'err');
            return;
        }
        
        const btn = document.getElementById('doLoginBtn');
        btn.textContent = 'Verificando...';
        btn.disabled = true;
        
        auth.signInWithEmailAndPassword(email, password)
            .then(() => {
                closeM('loginModal');
                toast('Sesión iniciada correctamente');
            })
            .catch(err => {
                console.error(err);
                if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password') {
                    toast('Usuario o contraseña incorrectos', 'err');
                } else {
                    toast('Error al iniciar sesión', 'err');
                }
            })
            .finally(() => {
                btn.textContent = 'Entrar';
                btn.disabled = false;
            });
    });
}

function requireAuth(fn) {
    return function(...args) {
        if (!currentUser) {
            toast('Inicia sesión para realizar esta acción', 'err');
            return;
        }
        return fn.apply(this, args);
    };
}


function persist() {
    ledgerSeq++;
    const expensesSafe = stripBase64(expenses);
    try {
        saveLocal(KEYS.d, deposits);
        saveLocal(KEYS.e, expensesSafe);
        saveLocal(KEYS.c, categories);
        saveLocal(KEYS.r, reminders);
        saveLocal(KEYS.b, budgets);
        saveLocal(KEYS.l, loans);
        saveLocal(KEYS.p, lenders);
        saveLocal(KEYS.cc, card);
        saveLocal(KEYS.ct, cardTxns);
        saveLocal(KEYS.cs, cardSync);
    } catch(e) {
        console.error('Error guardando en localStorage:', e);
    }
    if (firebaseReady && db) {
        const known = knownImportedExpenses;
        const local = JSON.parse(JSON.stringify({
            deposits,
            expenses: expensesSafe,
            categories,
            reminders,
            budgets,
            loans,
            lenders,
            card,
            cardTxns,
            cardSync,
            lastUpdated: new Date().toISOString()
        }));
        pendingLedgerWrites++;
        // Reconcile new imports against Firebase on every transaction attempt,
        // including a wallet payment that arrives while a form is being saved.
        db.ref('contacontrol').transaction(remote => {
            const merged = mergeImportedExpenses(local.expenses, remote?.expenses, known);
            const nextCategories = [...local.categories];
            merged.newImports.forEach(row => {
                if (remote?.categories?.includes(row.category) && !nextCategories.includes(row.category)) nextCategories.push(row.category);
            });
            return { ...remote, ...local, expenses: merged.expenses, categories: nextCategories };
        }, undefined, false).catch(err => {
            console.error('Error guardando en Firebase:', err);
        }).finally(() => {
            pendingLedgerWrites--;
            if (!pendingLedgerWrites && pendingLedgerSnapshot) {
                const data = pendingLedgerSnapshot;
                pendingLedgerSnapshot = null;
                applyLedgerSnapshot(data);
            }
        });
    }
}

// DATE
const MES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const MES_S = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
const DIA = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
// Todo lo que escribe el usuario o llega de un comprobante pasa por aquí antes de
// entrar en una plantilla HTML. escJs es para argumentos de onclick="fn(…)".
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const escJs = s => esc(JSON.stringify(String(s ?? '')));
const d2 = s => new Date(s+'T12:00:00');
const fmtDate = s => { const d=d2(s); return `${d.getDate()} de ${MES[d.getMonth()]} ${d.getFullYear()}`; };
const weekday = s => DIA[d2(s).getDay()];
const relDay = s => { const days = Math.round((d2(today()) - d2(s)) / 864e5); return days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : weekday(s); };
const dayNum = s => d2(s).getDate();
const monShort = s => MES_S[d2(s).getMonth()];
const monYear = s => { const d=d2(s); return `${MES[d.getMonth()]} ${d.getFullYear()}`; };
const today = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const money = n => { const num = Number(n); const formatted = num.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return `S/ ${formatted}`; };

// Importe grande con «S/» y céntimos más pequeños; el texto completo no cambia.
function paintBalance(el, n) {
    const [, sign, whole, cents] = money(n).match(/^(\D*)([\d,]+)(.*)$/) || [];
    if (whole === undefined) { el.textContent = money(n); return; }
    const part = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
    el.replaceChildren(part('small', sign), part('b', whole), part('small', cents));
}

let balanceFrame;
let displayedBalance;
let pendingDepositChange = null;
let depositBalanceTimer;
let depositBadgeTimer;

function animateCount(el, targetNum) {
    const previous = Number(el.dataset.rawVal);
    // Compare to the precision shown on screen to ignore rounding noise.
    const target = Math.round(targetNum * 100) / 100;
    if (previous === target) return;

    const mobile = window.matchMedia('(max-width: 768px)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = !reducedMotion && !document.hidden &&
        !(mobile && (!Number.isFinite(previous) || el.closest('.is-oculto, .card-mode')));

    cancelAnimationFrame(balanceFrame);
    el.dataset.rawVal = target;
    el.classList.remove('updated', 'is-decreasing');

    if (!shouldAnimate) {
        displayedBalance = target;
        paintBalance(el, target);
        return;
    }

    const start = displayedBalance ?? 0;
    const dropping = target < start;
    const duration = mobile && dropping ? 700 : 550;
    void el.offsetWidth;
    if (!mobile) el.classList.add('updated');
    if (mobile && dropping) el.classList.add('is-decreasing');

    const startTime = performance.now();
    const tick = now => {
        const progress = Math.min((now - startTime) / duration, 1);
        const eased = 1 - (1 - progress) ** 3;
        displayedBalance = progress < 1 ? start + (target - start) * eased : target;
        paintBalance(el, displayedBalance);
        if (progress < 1) balanceFrame = requestAnimationFrame(tick);
        else el.classList.remove('is-decreasing');
    };
    balanceFrame = requestAnimationFrame(tick);
}

// Icono oficial de la app de cada banco o billetera (public/logos). El efectivo es un dibujo.
window.walletLogo = (id, size = 22) => `<img src="logos/${esc(id)}.webp" width="${size}" height="${size}" alt="" decoding="async" class="wallet-icon wallet-logo" style="margin-right:6px; flex-shrink:0; vertical-align:middle;">`;
window.getWalletIcon = (w, size=22) => {
    if (w === 'yape' || w === 'bcp') return window.walletLogo(w, size);
    const efSize = size * 0.85;
    return `<svg width="${efSize*1.8}" height="${efSize}" viewBox="0 0 90 50" fill="none" xmlns="http://www.w3.org/2000/svg" class="wallet-icon" style="margin-right:6px; flex-shrink:0; vertical-align:middle; filter: drop-shadow(0 2px 3px rgba(0,0,0,0.12));" title="Efectivo"><rect width="90" height="50" fill="#91BED4"/><rect x="5" y="5" width="80" height="40" fill="#E8ECEB"/><rect x="62" y="5" width="18" height="40" fill="#586E9A"/><path d="M45 45 L 72 45 L 68 32 C 68 24 62 20 57 20 C 51 20 48 24 50 32 C 50 37 45 40 45 45 Z" fill="#505469"/><path d="M48 45 L 70 45 L 65 33 C 65 26 60 23 57 23 C 53 23 51 26 53 33 C 53 38 48 41 48 45 Z" fill="#9DA2B1"/><circle cx="53" cy="27" r="2.5" fill="#9DA2B1"/><path d="M57 32 Q 60 30 63 32 Q 60 34 57 32 Z" fill="#505469"/><path d="M55 20 Q 57 15 62 17 Q 60 21 55 20 Z" fill="#505469"/><text x="8" y="40" font-family="'Arial Black', sans-serif" font-weight="900" font-size="18" fill="#3670A0">100</text><text x="64" y="20" font-family="'Arial Black', sans-serif" font-weight="900" font-size="12" fill="#E8ECEB">100</text><path d="M70 33 L 80 33 L 83 40 L 70 40 Z" fill="#9C4C82"/><rect x="8" y="7" width="2" height="4" fill="#505469"/><rect x="12" y="7" width="2" height="4" fill="#505469"/><rect x="16" y="7" width="2" height="4" fill="#505469"/><rect x="20" y="7" width="2" height="4" fill="#505469"/><rect x="24" y="7" width="2" height="4" fill="#505469"/></svg>`;
};
window.getWalletName = (w) => w==='yape'?'Yape':w==='bcp'?'BCP':'Efectivo';

// Chip de método de pago para el modal de detalle. Los <span> de las ondas
// sólo se usan en Yape; el CSS los anima desde el centro del icono.
window.getPayChip = (w) => {
    const key = (w === 'yape' || w === 'bcp') ? w : 'efectivo';
    const ondas = key === 'yape'
        ? '<span class="vr-pay-ring"></span><span class="vr-pay-ring"></span>'
        : '';
    return `<span class="vr-pay vr-pay--${key}">${ondas}`
        + `<span class="vr-pay-ic">${window.getWalletIcon(key, 22)}</span>`
        + `<span class="vr-pay-nm">${window.getWalletName(key)}</span></span>`;
};

// BALANCE
const allDates = () => [...new Set([...deposits.map(d=>d.date),...expenses.map(e=>e.date)])].sort();
const balBefore = dt => { let b=0; deposits.forEach(d=>{if(d.date<dt)b+=+d.amount}); expenses.forEach(e=>{if(e.date<dt)b-=+e.amount}); return b; };
const dayDeps = dt => deposits.filter(d=>d.date===dt);
const dayExps = dt => expenses.filter(e=>e.date===dt);
const sumDeps = dt => dayDeps(dt).reduce((s,d)=>s+ +d.amount,0);
const sumExps = dt => dayExps(dt).reduce((s,e)=>s+ +e.amount,0);
const totalBal = () => deposits.reduce((s,d)=>s+ +d.amount,0)-expenses.reduce((s,e)=>s+ +e.amount,0);
const catTotals = () => {
    const fv = document.getElementById('monthFilter').value;
    const cycles = typeof getCycles !== 'undefined' ? getCycles() : [];
    const cycle = cycles.find(c => c.id === fv);
    let exps = expenses;
    if(cycle && fv!=='all'){exps=expenses.filter(e=>{const d=d2(e.date);return d>=cycle.start&&d<=cycle.end;});}
    const t={}; categories.forEach(c=>t[c]=0); exps.forEach(e=>{if(t[e.category]!==undefined)t[e.category]+= +e.amount}); return t;
};

// TOAST
function toast(msg,type='ok'){
    let box=document.querySelector('.toast-box');
    if(!box){box=document.createElement('div');box.className='toast-box';document.body.appendChild(box);}
    const el=document.createElement('div');el.className=`toast ${type}`;
    el.innerHTML=`<span class="material-symbols-outlined">${type==='ok'?'check_circle':'error'}</span><span>${esc(msg)}</span>`;
    box.appendChild(el);
    setTimeout(()=>{el.style.animation='tOut .25s ease forwards';setTimeout(()=>el.remove(),250);},2800);
}

// MODALS
let receiptTimer;
const openM = id => {
    if (id === 'depositModal' || id === 'expenseModal') {
        clearTimeout(receiptTimer);
        document.getElementById(id === 'depositModal' ? 'depReceipt' : 'expReceipt').hidden = true;
    }
    document.getElementById(id).classList.add('active');
    document.body.classList.add('modal-open');
};
const closeM = id => {
    const modal = document.getElementById(id);
    if (modal.contains(document.activeElement)) {
        document.activeElement.blur();   // guarda el teclado antes de que baje la ventana
        if (id === 'depositModal' || id === 'expenseModal') clearTimeout(receiptTimer);
    }
    const finishDeposit = id === 'depositModal' && modal.classList.contains('active') && pendingDepositChange !== null;
    modal.classList.remove('active');
    if (finishDeposit) {
        clearTimeout(depositBalanceTimer);
        depositBalanceTimer = setTimeout(() => {
            const change = pendingDepositChange;
            pendingDepositChange = null;
            const balance = document.getElementById('currentBalance');
            animateCount(balance, totalBal());
            const badge = document.getElementById('depositBalanceChange');
            badge.hidden = true;
            if (Math.abs(change) >= .005 && !balance.closest('.is-oculto, .card-mode')) {
                badge.textContent = (change > 0 ? '+' : '−') + money(Math.abs(change));
                badge.hidden = false;
                clearTimeout(depositBadgeTimer);
                depositBadgeTimer = setTimeout(() => { badge.hidden = true; }, 2300);
            }
        }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 320);
    }
    // Desbloquear el scroll solo si ya no queda ningún modal abierto
    if (!document.querySelector('.modal-bg.active')) document.body.classList.remove('modal-open');
    if (id === 'applePayModal') document.getElementById('applePayKey').value = '';
    if (id === 'expenseModal' || id === 'depositModal') {
        const dl = document.getElementById('dailyView');
        if (dl) { dl.style.pointerEvents = 'none'; setTimeout(() => { dl.style.pointerEvents = ''; }, 300); }
    }
};
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closeM(b.dataset.close)));
document.querySelectorAll('.modal-bg').forEach(bg=>bg.addEventListener('click',e=>{if(e.target===bg)closeM(bg.id);}));
// ====== CONFIRMAR ======
// `opts.item` muestra qué se va a borrar ({icon, name, sub, amount, plus}); `opts.rec` es el
// id de sus filas, que se pliegan antes de quitarlo; `opts.action` cambia el texto del botón
// y, si no es un borrado, el basurero por un icono de archivo.
let pendingConfirm = null, finishConfirm = null;
const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function confirm_(title, msg, fn, opts = {}) {
    finishConfirm?.();   // un borrado que aún se animaba termina antes de preguntar otra cosa
    const $ = id => document.getElementById(id), box = $('confirmItem'), item = opts.item;
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = msg;
    $('confirmAction').textContent = opts.action || 'Eliminar';
    $('confirmModal').classList.toggle('is-info', !!opts.action);
    box.hidden = !item;
    box.replaceChildren();
    if (item) {
        const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; n.textContent = text || ''; return n; };
        const icon = el('span', 'mrow-ic' + (item.plus ? ' is-in' : '')), text = el('span', 'cf-tx');
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = item.icon;
        text.append(el('b', '', item.name), el('small', '', item.sub));
        box.append(icon, text, el('strong', 'mrow-amt' + (item.plus ? ' is-in' : ''), item.amount));
    }
    pendingConfirm = { fn, rec: opts.rec };
    openM('confirmModal');
}
const confirmDate = s => `${dayNum(s)} ${monShort(s).toLowerCase()} ${s.slice(0, 4)}`;
const symbolIcon = glyph => `<span class="material-symbols-outlined">${esc(glyph)}</span>`;
function expenseConfirmItem(e) {
    return { icon: window.getWalletIcon(e.wallet, 30), name: (e.description || '').trim() || e.category,
        sub: `${confirmDate(e.date)} · ${window.getWalletName ? window.getWalletName(e.wallet || 'efectivo') : e.category}`, amount: '-' + money(e.amount) };
}
// Las filas del registro se pliegan donde estén a la vista (inicio, historial, Personal Yei).
function foldRows(rec) {
    if (rec == null) return;
    document.querySelectorAll(`[data-rec="${CSS.escape(String(rec))}"]`).forEach(row => {
        const height = row.offsetHeight;
        if (!height) return;
        row.style.overflow = 'hidden';
        row.style.pointerEvents = 'none';
        row.animate([
            { height: height + 'px', minHeight: 0, opacity: 1, transform: 'none' },
            { height: height + 'px', minHeight: 0, opacity: 0, transform: 'translateX(-28px)', offset: .45 },
            { height: 0, minHeight: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0, marginBottom: 0, opacity: 0, transform: 'translateX(-28px)' }
        ], { duration: 380, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
    });
}
document.getElementById('confirmAction').addEventListener('click', () => {
    const job = pendingConfirm, modal = document.getElementById('confirmModal');
    if (!job) return;
    pendingConfirm = null;
    const buttons = modal.querySelectorAll('button'), timers = [];
    const finish = () => {
        if (finishConfirm !== finish) return;
        finishConfirm = null;
        timers.forEach(clearTimeout);
        document.removeEventListener('visibilitychange', onHide);
        closeM('confirmModal');
        job.fn();
    };
    // Si se sale de la app a mitad de la animación, el borrado se hace igual.
    const onHide = () => { if (document.hidden) finish(); };
    finishConfirm = finish;
    if (calmMotion() || modal.classList.contains('is-info')) return finish();

    document.addEventListener('visibilitychange', onHide);
    buttons.forEach(b => { b.disabled = true; });
    const icon = modal.querySelector('.cf-ic'), item = document.getElementById('confirmItem');
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    icon.classList.add('is-open');
    let flight = null;
    if (!item.hidden) {
        const a = item.getBoundingClientRect(), b = icon.getBoundingClientRect();
        const dy = b.top + b.height / 2 - (a.top + a.height / 2);
        flight = item.animate([
            { transform: 'none', opacity: 1 },
            { transform: `translateY(${dy - 34}px) scale(.3)`, opacity: 1, offset: .68, easing: 'ease-in' },
            { transform: `translateY(${dy + 6}px) scale(.07)`, opacity: 0 }
        ], { duration: 460, delay: 90, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    }
    later(() => { icon.classList.remove('is-open'); icon.classList.add('is-full'); }, flight ? 540 : 260);
    later(() => { closeM('confirmModal'); foldRows(job.rec); }, flight ? 800 : 520);
    later(finish, flight ? 1170 : 890);
    // Fuera de `timers`: la ventana vuelve a su estado aunque el borrado se adelante.
    setTimeout(() => { flight?.cancel(); icon.classList.remove('is-open', 'is-full'); buttons.forEach(b => { b.disabled = false; }); }, 1250);
});

let editDepositId=null, editExpenseId=null, editLoanId=null;

// ====== RENDER KPIs ======
function annualTotals(year) {
    const inYear = records => records.filter(record => String(record.date).slice(0, 4) === String(year));
    const incomeRows = inYear(deposits), expenseRows = inYear(expenses);
    const sum = records => records.reduce((total, record) => total + (Number(record.amount) || 0), 0);
    const income = sum(incomeRows), spending = sum(expenseRows);
    return {
        income, spending, moved: income + spending, net: income - spending,
        days: new Set([...incomeRows, ...expenseRows].map(record => String(record.date).slice(0, 10))).size,
        count: incomeRows.length + expenseRows.length
    };
}

function renderAnnualSummary() {
    const select = document.getElementById('summaryYear');
    const currentYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'America/Lima' }).format(new Date()));
    const selected = Number(select.value) || currentYear;
    const years = new Set([currentYear, selected]);
    [...deposits, ...expenses].forEach(record => {
        const year = Number(String(record.date).slice(0, 4));
        if (Number.isInteger(year) && year >= 1900 && year <= 9999) years.add(year);
    });
    select.replaceChildren(...[...years].sort((a, b) => b - a).map(year => new Option(String(year), String(year))));
    select.value = String(selected);
    const totals = annualTotals(selected);
    for (const [id, value] of Object.entries({ totalIncome: totals.income, totalExpenses: totals.spending, cycleNet: totals.moved, annualNet: totals.net })) {
        const element = document.getElementById(id);
        element.textContent = money(value);
        element.dataset.rawVal = value;
    }
    document.getElementById('annualNet').classList.toggle('is-neg', totals.net < 0);
    document.getElementById('totalDays').textContent = totals.days;
    document.getElementById('depositsSub').textContent = `${totals.count} ${totals.count === 1 ? 'movimiento' : 'movimientos'}`;
    document.getElementById('incomeDelta').textContent = '';
    window.renderAnnualGauge?.(selected);
}
document.getElementById('summaryYear').addEventListener('change', renderAnnualSummary);

let yeiMidnight;
const yeiReact = document.getElementById('yeiReact');
yeiReact.addEventListener('click', () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (yeiReact.classList.contains('reacting')) {
        yeiReact.classList.remove('reacting');
        void yeiReact.offsetWidth;
    }
    yeiReact.classList.add('reacting');
});
yeiReact.addEventListener('animationend', event => {
    if (event.target === yeiReact && !event.pseudoElement) yeiReact.classList.remove('reacting');
});
const yeiLimitButton = document.getElementById('yeiLimit');
const yeiLimitKey = 'ct_yei_daily_limit_cents';
let yeiLimit = 3000;
try {
    const saved = Number(localStorage.getItem(yeiLimitKey));
    if (Number.isSafeInteger(saved) && saved > 0) yeiLimit = saved;
} catch {}

yeiLimitButton.addEventListener('click', () => {
    const input = window.prompt('¿Desde qué monto diario en soles quieres ver a Yei preocupado?', String(yeiLimit / 100));
    if (input === null) return;
    const value = input.trim().replace(',', '.');
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value) || Number(value) <= 0) {
        toast('Escribe un monto positivo con hasta dos decimales', 'err');
        return;
    }
    yeiLimit = Math.round(Number(value) * 100);
    try { localStorage.setItem(yeiLimitKey, String(yeiLimit)); }
    catch { toast('El límite solo se aplicará durante esta sesión', 'err'); }
    renderPersonalDay();
});

function personalMonthExpenses(date) {
    const month = date.slice(0, 7) + '-';
    return expenses.filter(expense => expense.date?.startsWith(month) && PERSONAL_CATS.includes(expense.category));
}

// Día elegido en el gráfico de la semana; null = la lista muestra todo el mes.
let yeiPick = null;
const yeiPlural = n => n === 1 ? '1 gasto' : n + ' gastos';
const yeiSum = rows => rows.reduce((total, e) => total + Math.round((Number(e.amount) || 0) * 100), 0);
const yeiCap = s => s.charAt(0).toUpperCase() + s.slice(1);
function yeiDayName(date) {
    const day = d2(date), ago = Math.round((d2(today()) - day) / 864e5);
    return ago === 0 ? 'Hoy' : ago === 1 ? 'Ayer' : yeiCap(day.toLocaleDateString('es-PE', { weekday:'long' })) + ' ' + day.getDate();
}

// Barras de los últimos 7 días. Los botones se conservan entre pintadas para que la altura se anime.
function renderYeiWeek() {
    const box = document.getElementById('yeiBars'), now = today();
    const days = Array.from({ length: 7 }, (_, i) => {
        const day = d2(now);
        day.setDate(day.getDate() - 6 + i);
        const date = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
        return { date, cents: yeiSum(expenses.filter(e => e.date === date && PERSONAL_CATS.includes(e.category))) };
    });
    if (!days.some(d => d.date === yeiPick)) yeiPick = null;
    const top = Math.max(yeiLimit, ...days.map(d => d.cents)) || 1;
    while (box.children.length < 7) {
        const bar = document.createElement('button');
        bar.type = 'button';
        bar.innerHTML = '<span class="ywk-slot"><i></i></span><span class="ywk-d"></span>';
        bar.addEventListener('click', () => {
            yeiPick = yeiPick === bar.dataset.date ? null : bar.dataset.date;
            showYeiPick();
        });
        box.append(bar);
    }
    days.forEach(({ date, cents }, i) => {
        const bar = box.children[i], isToday = date === now, over = cents > yeiLimit;
        bar.dataset.date = date;
        bar.className = (isToday ? 'is-today' : '') + (over ? ' is-over' : '') + (cents ? '' : ' is-zero');
        bar.style.setProperty('--i', i);
        bar.setAttribute('aria-pressed', String(date === yeiPick));
        bar.setAttribute('aria-label', `${yeiDayName(date)}: ${cents ? money(cents / 100) : 'sin gastos'}${over ? ', pasó el límite' : ''}`);
        bar.querySelector('i').style.height = cents ? Math.max(4, cents / top * 100) + '%' : '';
        bar.querySelector('.ywk-d').textContent = isToday ? 'Hoy' : yeiCap(d2(date).toLocaleDateString('es-PE', { weekday:'short' }).replace('.', ''));
    });
    box.classList.toggle('has-pick', !!yeiPick);
    document.getElementById('yeiWeekTotal').textContent = money(days.reduce((a, d) => a + d.cents, 0) / 100);
    const limit = document.getElementById('yeiWeekLimit');
    limit.style.bottom = yeiLimit / top * 100 + '%';
    limit.firstElementChild.textContent = 'S/ ' + yeiLimit / 100;
}

// La lista solo entra animada al elegir un día, no cada vez que llegan datos.
function showYeiPick() {
    const list = document.getElementById('yeiMonthList');
    list.classList.remove('is-new');
    renderPersonalDay();
    void list.offsetWidth;
    list.classList.add('is-new');
    setTimeout(() => list.classList.remove('is-new'), 400);
}

// Todo a la vista: cada gasto bajo su día, con el logo y el nombre de la billetera.
function renderYeiMonth(items) {
    const list = document.getElementById('yeiMonthList');
    const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text != null) n.textContent = text; return n; };
    list.replaceChildren();
    if (!items.length) {
        list.append(el('p', 'yeip-empty', yeiPick ? 'Ese día no tuviste gastos personales.' : 'Todavía no tienes gastos personales este mes.'));
        return;
    }
    const days = Map.groupBy ? Map.groupBy(items, e => e.date) : items.reduce((m, e) => m.set(e.date, [...(m.get(e.date) || []), e]), new Map());
    for (const date of [...days.keys()].sort().reverse()) {
        const rows = days.get(date).reverse();   // primero el último que se guardó
        const group = el('section', 'yeip-day');
        if (!yeiPick) {
            const head = el('div', 'yeip-day-hd');
            head.append(el('h4', '', yeiDayName(date)), el('span', 'yei-money', money(yeiSum(rows) / 100)));
            group.append(head);
        }
        for (const e of rows) {
            const row = el('button', 'mrow'), icon = el('span', 'mrow-ic'), text = el('span', 'mrow-tx');
            row.type = 'button';
            row.dataset.rec = e.id;
            icon.setAttribute('aria-hidden', 'true');
            icon.innerHTML = window.getWalletIcon(e.wallet, 22);
            text.append(el('b', '', e.description?.trim() || e.category), el('small', '', window.getWalletName(e.wallet || 'efectivo')));
            row.append(icon, text, el('span', 'mrow-amt yei-money', money(e.amount)));
            row.addEventListener('click', () => window.viewRecord('expense', e.id));
            group.append(row);
        }
        list.append(group);
    }
}
// Al abrir el panel se vuelve a ver el mes completo desde arriba.
window.resetYeiPanel = () => {
    document.querySelector('.yeip-bd').scrollTop = 0;
    if (yeiPick) { yeiPick = null; renderPersonalDay(); }
};
document.getElementById('yeiAll')?.addEventListener('click', () => { yeiPick = null; showYeiPick(); });

// Los montos de Personal Yei cuentan hacia arriba (o abajo) hasta su valor.
function yeiCountUp(el, targetCents) {
    if (!el) return;
    const from = Number(el.dataset.cents) || 0;
    el.dataset.cents = targetCents;
    if (from === targetCents || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.textContent = money(targetCents / 100); return;
    }
    cancelAnimationFrame(el._yeiRaf);
    const start = performance.now(), dur = 650;
    const step = now => {
        const k = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - k, 3);
        el.textContent = money(Math.round(from + (targetCents - from) * e) / 100);
        if (k < 1) el._yeiRaf = requestAnimationFrame(step);
    };
    el._yeiRaf = requestAnimationFrame(step);
}

function renderPersonalDay() {
    const card = document.getElementById('yeiDay');
    if (!card) return;
    const date = today();
    const items = personalMonthExpenses(date);
    const todayItems = items.filter(e => e.date === date);
    const cents = yeiSum(todayItems), todayCount = todayItems.length;
    // En grande lo de hoy (lo que mide el límite diario); el mes, sobre la lista.
    yeiCountUp(document.getElementById('yeiAmount'), cents);
    document.getElementById('yeiCount').textContent = todayCount ? yeiPlural(todayCount) : 'Sin gastos';
    renderYeiWeek();
    // La lista muestra el mes o el día elegido en el gráfico, que puede ser del mes pasado.
    const shown = yeiPick ? expenses.filter(e => e.date === yeiPick && PERSONAL_CATS.includes(e.category)) : items;
    document.getElementById('yeiMonthLabel').textContent = yeiPick ? yeiDayName(yeiPick) : yeiCap(new Intl.DateTimeFormat('es-PE', { month:'long' }).format(d2(date)));
    document.getElementById('yeiCardMonthCount').textContent = shown.length ? yeiPlural(shown.length) : 'Sin gastos';
    document.getElementById('yeiAll').hidden = !yeiPick;
    yeiCountUp(document.getElementById('yeiCardMonthTotal'), yeiSum(shown));
    // Barra del límite diario: verde, naranja desde el 75 % y roja al alcanzarlo.
    const ratio = yeiLimit > 0 ? cents / yeiLimit : 0;
    const bar = document.getElementById('yeiBar');
    const level = ratio >= 1 ? 'over' : ratio >= .75 ? 'near' : 'ok';
    if (bar) {
        const width = cents > 0 ? Math.max(6, Math.min(100, ratio * 100)) : 0;
        if (bar.style.width !== width + '%') {
            bar.style.width = width + '%';
            // El brillo recorre la barra cada vez que cambia.
            bar.classList.remove('is-shine'); void bar.offsetWidth; bar.classList.add('is-shine');
        }
        bar.dataset.level = level;
    }
    const pct = Math.round(ratio * 100);
    document.getElementById('yeiMeter')?.setAttribute('aria-valuenow', String(Math.min(100, pct)));
    const left = document.getElementById('yeiLeft');
    if (left) {
        left.dataset.level = level;
        left.textContent = ratio >= 1
            ? (cents === yeiLimit ? ' · al límite' : ' · pasaste ' + money((cents - yeiLimit) / 100))
            : ' · quedan ' + money((yeiLimit - cents) / 100);
        left.title = pct + ' % de tu límite diario';
    }
    yeiLimitButton.textContent = 'S/ ' + (yeiLimit / 100);
    yeiLimitButton.setAttribute('aria-label', 'Cambiar límite diario de ' + money(yeiLimit / 100));
    if (card.classList.contains('has-expenses') !== (cents > 0) ||
        card.classList.contains('is-worried') !== (cents >= yeiLimit)) {
        yeiReact.classList.remove('reacting');
    }
    card.classList.toggle('has-expenses', cents > 0);
    card.classList.toggle('is-worried', cents >= yeiLimit);
    card.setAttribute('aria-label', cents >= yeiLimit ? 'Gastos personales del mes, límite diario alcanzado' : 'Gastos personales del mes');
    card.hidden = false;
    renderYeiMonth(shown);
    clearTimeout(yeiMidnight);
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    yeiMidnight = setTimeout(renderPersonalDay, Math.max(100, next.getTime() - Date.now()));
}
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) renderPersonalDay();
});

function renderKPIs(){
    renderPersonalDay();
    const balEl = document.getElementById('currentBalance');
    if (pendingDepositChange === null) animateCount(balEl, totalBal());

    const cycles = typeof getCycles !== 'undefined' ? getCycles() : [];
    const curC = cycles[0];
    const inCycle = (arr, c) => c ? arr.filter(r => { const d = d2(r.date); return d >= c.start && d <= c.end; }) : [];

    const curExps = inCycle(expenses, curC);

    renderAnnualSummary();

    renderPayMethods(curExps);
}

// Métodos de pago como mazo de tarjetas. Se deriva del `wallet` que ya se
// guarda en cada gasto; no hace falta ningún campo nuevo.
//
// Nota deliberada: no se inventan número de tarjeta, EXP ni CVV como en la
// referencia. Aquí no existen esos datos, y rellenarlos con dígitos falsos
// haría que la tarjeta pareciera decir algo que no sabe. Esos tres huecos se
// usan para lo que sí es real: gastado, número de gastos y peso en el ciclo.
function renderPayMethods(curExps){
    const box = document.getElementById('payMethods');
    if (!box) return;
    const orden = ['bcp','yape','efectivo'];
    const acc = { bcp:{t:0,n:0}, yape:{t:0,n:0}, efectivo:{t:0,n:0}, applepay:{t:0,n:0} };
    (curExps||[]).forEach(e=>{
        const k = acc[e.wallet] ? e.wallet : 'efectivo';
        acc[k].t += +e.amount; acc[k].n++;
    });
    if (acc.applepay.n) orden.push('applepay');
    const total = orden.reduce((s,k)=>s+acc[k].t,0);

    box.innerHTML = orden.map(k=>{
        const {t,n} = acc[k];
        const pct = total>0 ? (t/total*100) : 0;
        const activo = n > 0;
        return `<div class="pm-card pm-card--${k}${activo?'':' is-idle'}">
            <div class="pm-card-hd">
                <span class="pm-state">
                    <span class="material-symbols-outlined">${activo?'wifi_tethering':'do_not_disturb_on'}</span>
                    ${activo?'Activo':'Sin uso'}
                </span>
                <span class="pm-card-brand">${window.getWalletIcon(k,26)}</span>
            </div>
            <div class="pm-card-name">${window.getWalletName(k)}</div>
            <div class="pm-card-ft">
                <div class="pm-f pm-f--main">
                    <span class="pm-f-l">Gastado</span>
                    <span class="pm-f-v">${money(t)}</span>
                </div>
                <div class="pm-f">
                    <span class="pm-f-l">Gastos</span>
                    <span class="pm-f-v">${n}</span>
                </div>
                <div class="pm-f">
                    <span class="pm-f-l">Del total</span>
                    <span class="pm-f-v">${pct.toFixed(0)}%</span>
                </div>
            </div>
            <div class="pm-card-bar"><i style="width:${pct.toFixed(0)}%"></i></div>
        </div>`;
    }).join('');
}

// ====== CHARTS ======
let barChart=null,donutChart=null;
if(typeof Chart!=='undefined'&&!Chart.registry.plugins.get('donutPct')){
    Chart.register({
        id:'donutPct',
        afterDraw(chart){
            if(!chart.config.type||chart.config.type.indexOf('doughnut')===-1)return;
            if(chart.tooltip&&chart.tooltip._active&&chart.tooltip._active.length)return;
            const{ctx,chartArea:{left,right,top,bottom},data}=chart;
            const ds=data.datasets[0],total=ds.data.reduce((a,b)=>a+b,0);
            if(!total)return;
            const meta=chart.getDatasetMeta(0),cx=(left+right)/2,cy=(top+bottom)/2;
            const r=Math.min(right-left,bottom-top)/2*0.82;
            ctx.save();
            ctx.textAlign='center';
            ctx.textBaseline='middle';
            ctx.font='bold 12px "Source Sans 3", Arial';
            ctx.fillStyle='#fff';
            meta.data.forEach((el,i)=>{
                const v=ds.data[i],p=Math.round(v/total*100);
                if(p<4)return;
                const mid=(el.startAngle+el.endAngle)/2;
                ctx.fillText(p+'%',cx+Math.cos(mid)*r,cy+Math.sin(mid)*r);
            });
            ctx.restore();
        }
    });
}
// El globo de datos y la leyenda los dibuja Chart.js dentro del canvas, así
// que ninguna regla de styles.css los alcanza: la única forma de que sigan la
// paleta (tinta, esquina de --radius-lg, Source Sans) es describirlos aquí.
// De serie llegaban en Helvetica y con la esquina a 6px, que sobre las
// tarjetas de cristal cantaba.
//
// Son funciones, no constantes: las lee tanto renderCharts como
// renderLineChart, y el tema puede haber cambiado entre una y otra.
function globoDatos() {
    const oscuro = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
        backgroundColor: oscuro ? 'rgba(24,22,20,0.94)' : 'rgba(20,20,19,0.92)',
        titleColor: '#ffffff',
        bodyColor: 'rgba(255,255,255,0.92)',
        borderColor: 'rgba(255,255,255,0.15)',
        borderWidth: 1,
        cornerRadius: 14,
        padding: { top: 9, right: 13, bottom: 10, left: 13 },
        titleFont: { family: '"Source Sans 3", Arial', size: 12, weight: '700' },
        titleMarginBottom: 5,
        bodyFont: { family: '"Source Sans 3", Arial', size: 14, weight: '700' },
        usePointStyle: true,
        boxWidth: 8,
        boxHeight: 8,
        boxPadding: 6,
        caretSize: 6,
        caretPadding: 8,
        displayColors: true
    };
}

// Cuadraditos fuera: el punto redondo es el mismo lenguaje que los puntos del
// carrusel y las viñetas de la leyenda del donut.
function leyendaDatos() {
    const oscuro = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
        font: { size: 10, family: '"Source Sans 3", Arial' },
        color: oscuro ? '#B6B2A8' : '#64748b',
        usePointStyle: true,
        pointStyle: 'circle'
    };
}

function renderCharts(){
    if(typeof Chart==='undefined')return;
    const now=new Date();
    const labels=[],incData=[],expData=[];
    const monthNames=[];
    for(let offset=5;offset>=0;offset--){
        const month=new Date(now.getFullYear(),now.getMonth()-offset,1);
        const inMonth=record=>{const date=d2(record.date);return date.getFullYear()===month.getFullYear()&&date.getMonth()===month.getMonth();};
        labels.push(month.toLocaleDateString('es-PE',{month:'short'}).replace('.',''));
        monthNames.push(month.toLocaleDateString('es-PE',{month:'long',year:'numeric'}));
        incData.push(deposits.filter(inMonth).reduce((sum,record)=>sum+ +record.amount,0));
        expData.push(expenses.filter(inMonth).reduce((sum,record)=>sum+ +record.amount,0));
    }
    const periodIncome=incData.reduce((sum,value)=>sum+value,0);
    const periodExpenses=expData.reduce((sum,value)=>sum+value,0);
    const periodNet=document.getElementById('chartPeriodNet');
    periodNet.textContent=(periodIncome<periodExpenses?'-':'+')+money(Math.abs(periodIncome-periodExpenses));
    periodNet.classList.toggle('is-negative',periodIncome<periodExpenses);
    document.getElementById('cashflowData').textContent=monthNames.map((month,i)=>`${month}: ingresos ${money(incData[i])}, gastos ${money(expData[i])}`).join('. ');
    const _dark=document.documentElement.getAttribute('data-theme')==='dark';
    const _tick=_dark?'#9C988E':'#94a3b8', _grid=_dark?'rgba(255,255,255,0.07)':'rgba(0,0,0,0.05)', _legend=_dark?'#B6B2A8':'#64748b';

    const _tt = globoDatos(), _legLbl = leyendaDatos();
    const barCtx=document.getElementById('chartBar');
    if(barCtx){
        if(barChart)barChart.destroy();
        barChart=new Chart(barCtx,{type:'bar',data:{labels,datasets:[
            {label:'Ingresos',data:incData,backgroundColor:_dark?'#6C97FF':'#0A43C4',borderWidth:0,borderRadius:5,borderSkipped:false,maxBarThickness:18,categoryPercentage:0.65,barPercentage:0.85},
            {label:'Gastos',data:expData,backgroundColor:_dark?'#FF9150':'#F0640F',borderWidth:0,borderRadius:5,borderSkipped:false,maxBarThickness:18,categoryPercentage:0.65,barPercentage:0.85}
        ]},options:{responsive:true,maintainAspectRatio:false,
            animation:{duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:500,easing:'easeOutQuart'},
            interaction:{mode:'index',intersect:false},
            plugins:{legend:{display:false},tooltip:Object.assign({},_tt,{callbacks:{title:items=>monthNames[items[0].dataIndex],label:c=>` ${c.dataset.label}: ${money(c.raw)}`}})},
            scales:{x:{border:{display:false},grid:{display:false},ticks:{color:_dark?'#b6b2a8':'#72716f',font:{size:11,family:'"Source Sans 3", Arial, sans-serif'},padding:8}},
                y:{beginAtZero:true,border:{display:false,dash:[3,4]},grid:{color:_grid,drawTicks:false},ticks:{maxTicksLimit:4,color:_dark?'#b6b2a8':'#72716f',font:{size:10},padding:8,callback:v=>v>=1000?`${Number((v/1000).toFixed(1))} mil`:v}}}
        }});
    }
    if (window.renderDistribution) window.renderDistribution();
}

let lineChart = null;
function renderLineChart() {
    const ctx = document.getElementById('chartLine');
    if (!ctx || typeof Chart === 'undefined') return;
    const now = new Date();
    const year = now.getFullYear(), month = now.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const labels = [], balData = [];
    let runBal = 0;
    // Pre-calculate balance before this month
    deposits.forEach(d => { const dd = d2(d.date); if(dd.getFullYear() < year || (dd.getFullYear() === year && dd.getMonth() < month)) runBal += +d.amount; });
    expenses.forEach(e => { const dd = d2(e.date); if(dd.getFullYear() < year || (dd.getFullYear() === year && dd.getMonth() < month)) runBal -= +e.amount; });
    for (let day = 1; day <= daysInMonth; day++) {
        const dtStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
        deposits.filter(d => d.date === dtStr).forEach(d => runBal += +d.amount);
        expenses.filter(e => e.date === dtStr).forEach(e => runBal -= +e.amount);
        labels.push(day === 1 || day % 5 === 0 || day === daysInMonth ? `${day}` : '');
        balData.push(runBal);
    }
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridCol = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    const tickCol = isDark ? '#9C988E' : '#94a3b8';
    const gradient = ctx.getContext('2d').createLinearGradient(0, 0, 0, 200);
    gradient.addColorStop(0, 'rgba(207,69,0,0.3)');
    gradient.addColorStop(1, 'rgba(207,69,0,0)');
    if (lineChart) lineChart.destroy();
    lineChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Saldo acumulado',
                data: balData,
                borderColor: '#CF4500',
                borderWidth: 2.5,
                pointRadius: 0,
                pointHoverRadius: 5,
                pointHoverBackgroundColor: '#CF4500',
                fill: true,
                backgroundColor: gradient,
                tension: 0.4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 1400, easing: 'easeOutQuart' },
            plugins: {
                legend: { display: false },
                tooltip: Object.assign({}, globoDatos(), { callbacks: { label: c => ` ${money(c.raw)}` } })
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: tickCol, font: { size: 10 } } },
                y: { grid: { color: gridCol }, ticks: { color: tickCol, font: { size: 10 }, callback: v => v >= 1000 ? `S/${(v/1000).toFixed(1)}k` : `S/${v}` } }
            }
        }
    });
}

// ====== SIDEBAR ======
function renderCatBreakdown(){
    // El bloque "Resumen por Rubro" se retiró del panel (esa lectura ya la da
    // el gráfico de distribución). renderAll() sigue llamando aquí, así que sin
    // esta guarda reventaría toda la cadena de render.
    const el=document.getElementById('categoryBreakdown');
    if(!el) return;
    const t=catTotals(),mx=Math.max(...Object.values(t),1);
    const totalExp=Object.values(t).reduce((s,v)=>s+v,0);
    el.innerHTML='';
    categories.forEach((c,i)=>{
        const col=COLORS[i%COLORS.length],amt=t[c]||0,pct=mx>0?(amt/mx)*100:0;
        const pctOfTotal=totalExp>0?(amt/totalExp*100).toFixed(0):0;
        const bgt=budgets[c]>0?+budgets[c]:0;
        const bgtPct=bgt>0?(amt/bgt*100):0;
        const bgtCls=bgtPct>=100?'over':bgtPct>=80?'warn':'ok';
        const bgtBar=bgt>0?`<div class="cat-budget-row"><span class="cat-budget-label">Presup. ${money(bgt)}</span><div class="cat-budget-bar-bg"><div class="cat-budget-bar ${bgtCls}" style="width:${Math.min(bgtPct,100).toFixed(0)}%"></div></div><span class="cat-budget-pct ${bgtCls}">${bgtPct.toFixed(0)}%</span></div>`:'';
        
        // Sparkline 14 days
        const sparkDays = 14;
        const now = new Date();
        let maxAmt = 1;
        const sparkData = [];
        for(let j=sparkDays-1; j>=0; j--){
            const d = new Date(now.getTime() - j*86400000);
            const dtStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
            const ex = expenses.filter(x => x.date === dtStr && x.category === c).reduce((s,x)=>s+x.amount, 0);
            sparkData.push(ex);
            if(ex>maxAmt) maxAmt=ex;
        }
        let pathD = "";
        const w = 40, h = 14;
        sparkData.forEach((val, idx) => {
            const x = (idx / (sparkDays-1)) * w;
            const y = h - (val / maxAmt * h);
            pathD += (idx===0?'M':'L') + `${x.toFixed(1)},${y.toFixed(1)} `;
        });
        const sparkHtml = `<svg width="${w}" height="${h}" style="margin-left:auto; opacity:0.8; flex-shrink:0;"><path d="${pathD}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        
        el.innerHTML+=`<div class="cat-item"><div class="cat-accent" style="background:${col}"></div><div class="cat-info"><div class="cat-top" style="display:flex;align-items:center;"><span class="cat-name">${esc(c)}</span>${sparkHtml}${amt>0?`<span class="cat-pct" style="margin-left:8px;">${pctOfTotal}%</span>`:''}</div><div class="cat-bar-bg"><div class="cat-bar" style="width:${pct}%;background:${col}"></div></div><span class="cat-amount">${amt>0?money(amt):'<span class="cat-empty">Sin gastos</span>'}</span>${bgtBar}</div></div>`;
        // AI Analysis for "Gastos Diarios"
        if(c === 'Gastos Diarios' && amt > 0) {
            const dailyExpenses = expenses.filter(e => e.category === 'Gastos Diarios');
            const descTotals = {};
            dailyExpenses.forEach(e => {
                const key = (e.description || 'Sin descripción').trim().toLowerCase();
                const label = (e.description || 'Sin descripción').trim();
                if(!descTotals[key]) descTotals[key] = { label: label, total: 0, count: 0 };
                descTotals[key].total += +e.amount;
                descTotals[key].count++;
            });
            const sorted = Object.values(descTotals).sort((a,b) => b.total - a.total);
            if(sorted.length > 0) {
                const isOpen = loadLocal('ct_ai_open', false);
                let analysisHtml = `<div class="ai-analysis">`;
                analysisHtml += `<div class="ai-header ai-toggle" onclick="toggleAiAnalysis()"><div class="ai-header-left"><span class="material-symbols-outlined ai-icon">psychology</span><span>Análisis Inteligente</span></div><span class="material-symbols-outlined ai-chevron ${isOpen ? 'ai-chevron-open' : ''}">expand_more</span></div>`;
                analysisHtml += `<div class="ai-body" style="${isOpen ? '' : 'max-height:0;padding-top:0;padding-bottom:0;opacity:0;'}">`;
                const topItems = sorted.slice(0, 8);
                const maxItem = topItems[0].total;
                topItems.forEach((item, idx) => {
                    const pctItem = (item.total / amt * 100).toFixed(1);
                    const barW = (item.total / maxItem * 100).toFixed(0);
                    const rankClass = idx === 0 ? 'ai-rank-1' : idx === 1 ? 'ai-rank-2' : idx === 2 ? 'ai-rank-3' : '';
                    analysisHtml += `<div class="ai-item ${rankClass}">`;
                    const rankBadge=idx<3?`<span class="ai-rank-badge ai-rank-badge-${idx+1}">${idx+1}</span>`:`<span class="ai-rank-num">${idx+1}</span>`;
                    analysisHtml += `<div class="ai-item-head">${rankBadge}<span class="ai-item-name">${esc(item.label)}</span><span class="ai-item-pct">${pctItem}%</span></div>`;
                    analysisHtml += `<div class="ai-item-bar-bg"><div class="ai-item-bar" style="width:${barW}%"></div></div>`;
                    analysisHtml += `<div class="ai-item-detail"><span>${money(item.total)}</span><span>${item.count} gasto${item.count > 1 ? 's' : ''}</span></div>`;
                    analysisHtml += `</div>`;
                });
                if(sorted.length > 8) {
                    const othersTotal = sorted.slice(8).reduce((s,i) => s + i.total, 0);
                    const othersCount = sorted.slice(8).reduce((s,i) => s + i.count, 0);
                    analysisHtml += `<div class="ai-item ai-others"><div class="ai-item-head"><span class="ai-item-name">Otros (${sorted.length - 8} conceptos)</span></div><div class="ai-item-detail"><span>${money(othersTotal)}</span><span>${othersCount} gastos</span></div></div>`;
                }
                // Summary insight
                if(sorted.length >= 2) {
                    const topPct = (sorted[0].total / amt * 100).toFixed(0);
                    analysisHtml += `<div class="ai-insight"><span class="material-symbols-outlined">lightbulb</span><span>"${esc(sorted[0].label)}" es tu mayor gasto diario, representando el <strong>${topPct}%</strong> del total.</span></div>`;
                }
                analysisHtml += `</div></div>`;
                el.innerHTML += analysisHtml;
            }
        }
    });
}
window.toggleAiAnalysis = function() {
    const body = document.querySelector('.ai-body');
    const chevron = document.querySelector('.ai-chevron');
    if (!body || !chevron) return;
    const isOpen = body.style.maxHeight !== '0px' && body.style.maxHeight !== '';
    if (isOpen) {
        body.style.maxHeight = '0px';
        body.style.paddingTop = '0';
        body.style.paddingBottom = '0';
        body.style.opacity = '0';
        chevron.classList.remove('ai-chevron-open');
        saveLocal('ct_ai_open', false);
    } else {
        body.style.maxHeight = '2000px';
        body.style.paddingTop = '';
        body.style.paddingBottom = '';
        body.style.opacity = '1';
        chevron.classList.add('ai-chevron-open');
        saveLocal('ct_ai_open', true);
    }
};
function renameCategory(oldName, newName) {
    const name = newName.trim();
    if (!name) return 'Escribe un nombre para el rubro.';
    if (categories.some(category => category !== oldName && category.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) return 'Ya existe un rubro con ese nombre.';
    const index = categories.indexOf(oldName);
    if (index < 0) return 'Este rubro ya no existe. Vuelve a abrir la lista.';
    if (name === oldName) return '';
    categories[index] = name;
    expenses.forEach(expense => { if (expense.category === oldName) expense.category = name; });
    if (Object.hasOwn(budgets, oldName)) {
        Object.defineProperty(budgets, name, { value: budgets[oldName], writable: true, enumerable: true, configurable: true });
        delete budgets[oldName];
    }
    return '';
}

function renderCatList(){
    const ul = document.getElementById('categoryList');
    ul.replaceChildren();
    categories.forEach((category, index) => {
        const li = document.createElement('li');
        li.className = 'category-manager-row';
        // One compact line per rubro: color, name, budget and icon actions.
        li.innerHTML = `<div class="cat-line"><span class="sl-cat-dot"></span><span class="category-name"></span>
            <div class="cat-budget-input-wrap"><label class="cat-budget-lbl">Presupuesto</label><span class="cat-budget-cur" aria-hidden="true">S/</span><input type="number" class="cat-budget-inp" placeholder="—" step="0.01" min="0" inputmode="decimal"></div>
            <div class="category-actions"><button type="button" class="category-action category-rename" title="Renombrar"><span class="material-symbols-outlined" aria-hidden="true">edit</span></button><button type="button" class="category-action category-delete" title="Eliminar"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button></div></div>
            <form class="category-editor" hidden><label>Nombre del rubro<input class="category-name-input" type="text" required></label><p class="category-error" role="alert"></p><div class="category-editor-actions"><button type="button" class="category-action category-cancel">Cancelar</button><button type="submit" class="category-action category-save">Guardar</button></div></form>`;
        li.querySelector('.category-name').title = category;
        li.querySelector('.category-name').textContent = category;
        li.querySelector('.sl-cat-dot').style.background = COLORS[index % COLORS.length];
        const budgetInput = li.querySelector('.cat-budget-inp');
        budgetInput.id = `category-budget-${index}`;
        budgetInput.value = budgets[category] || '';
        budgetInput.setAttribute('aria-label', `Presupuesto en soles para ${category}`);
        li.querySelector('.cat-budget-lbl').htmlFor = budgetInput.id;
        budgetInput.addEventListener('change', () => {
            if (!currentUser) {
                budgetInput.value = budgets[category] || '';
                toast('Inicia sesión para realizar esta acción', 'err');
                return;
            }
            const value = Number(budgetInput.value);
            if (!Number.isFinite(value) || value < 0) {
                budgetInput.value = budgets[category] || '';
                toast('Ingresa un presupuesto válido', 'err');
                return;
            }
            if (value === 0) delete budgets[category];
            else Object.defineProperty(budgets, category, { value, writable: true, enumerable: true, configurable: true });
            persist(); renderCatBreakdown();
        });
        const editor = li.querySelector('.category-editor');
        const nameInput = li.querySelector('.category-name-input');
        const renameButton = li.querySelector('.category-rename');
        renameButton.setAttribute('aria-label', `Renombrar ${category}`);
        renameButton.addEventListener('click', requireAuth(() => {
            nameInput.value = category;
            editor.hidden = false;
            li.classList.add('is-editing');
            nameInput.focus();
            nameInput.select();
        }));
        const cancel = () => {
            editor.hidden = true;
            li.classList.remove('is-editing');
            li.querySelector('.category-error').textContent = '';
            renameButton.focus();
        };
        li.querySelector('.category-cancel').addEventListener('click', cancel);
        editor.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.stopPropagation(); cancel(); }
        });
        editor.addEventListener('submit', event => {
            event.preventDefault();
            requireAuth(() => {
                const error = renameCategory(category, nameInput.value);
                if (error) { li.querySelector('.category-error').textContent = error; nameInput.focus(); return; }
                persist(); renderAll(); toast('Rubro renombrado');
                document.querySelectorAll('.category-rename')[index]?.focus();
            })();
        });
        const deleteButton = li.querySelector('.category-delete');
        deleteButton.setAttribute('aria-label', `Eliminar ${category}`);
        deleteButton.addEventListener('click', requireAuth(() => {
            document.getElementById('sidebarOverlay').click();
            confirm_('¿Eliminar este rubro?', `“${category}” saldrá de la lista. Sus gastos anteriores se conservan con ese nombre.`, requireAuth(() => {
                categories = categories.filter(name => name !== category);
                delete budgets[category];
                persist(); renderAll(); toast('Rubro eliminado. Sus movimientos se conservaron.');
            }));
        }));
        ul.appendChild(li);
    });
}
function populateCatSelect(preserveSelection = false){
    const sel=document.getElementById('expenseCategory');
    const selected = sel.value;
    sel.innerHTML='';
    categories.forEach(c=>{const o=document.createElement('option');o.value=c;o.textContent=c;sel.appendChild(o);});
    if (preserveSelection && categories.includes(selected)) sel.value = selected;
}
// ====== CYCLES ======
function getCycles() {
    const sorted = [...deposits].sort((a,b) => d2(a.date) - d2(b.date));
    let cycles = [];
    let curCycle = null;
    sorted.forEach((d) => {
        if (d.isCycleStart || cycles.length === 0) {
            if (curCycle) curCycle.end = new Date(d2(d.date).getTime() - 1000);
            curCycle = { id: d.id, name: `Ciclo: ${fmtDate(d.date)}`, start: d2(d.date), end: new Date('2099-12-31T23:59:59') };
            cycles.push(curCycle);
        }
    });
    return cycles.reverse();
}

let cycleFilterInitialized = false;
function renderMonthFilter(){
    const sel=document.getElementById('monthFilter');
    let saved=null;try{saved=localStorage.getItem('ct_selected_cycle');}catch{}
    const cur=cycleFilterInitialized?sel.value:(saved||sel.value);
    const mobSel=document.getElementById('mobileMonthFilter');
    const cycles=getCycles();
    
    let html = '<option value="all">Todos los ciclos</option>';
    cycles.forEach(c=>{ html += `<option value="${esc(c.id)}">${esc(c.name)}</option>`; });
    
    sel.innerHTML=html;
    if(mobSel) mobSel.innerHTML=html;
    
    const validCycle = cycles.some(c => c.id === cur);
    const newVal = validCycle ? cur
        : (cycleFilterInitialized || saved) ? 'all'
        : (cycles.length ? cycles[0].id : 'all');
    if (cycles.length) cycleFilterInitialized = true;
    sel.value = newVal;
    if(mobSel) mobSel.value = newVal;
}

// ====== PRECARGA DE COMPROBANTES ======
const preloadedReceiptUrls = new Set();
const privateReceiptPreviews = new Map();

async function fetchPrivateYapeReceipt(url, user) {
    const load = async refresh => {
        const token = await user.getIdToken(refresh);
        return fetch(url, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    };
    let response = await load(false);
    if (response.status === 401) response = await load(true);
    if (response.status === 401) throw new Error('Vuelve a iniciar sesión para ver el comprobante.');
    if (response.status === 403) throw new Error('Esta sesión no tiene acceso al comprobante de Yape.');
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
        throw new Error('No se pudo cargar el comprobante. Vuelve a abrir el gasto.');
    }
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('No se pudo leer la imagen del comprobante.'));
        reader.readAsDataURL(blob);
    });
}

function fetchReceiptPreview(url, user) {
    const key = user.uid + ':' + url;
    const cached = privateReceiptPreviews.get(key);
    if (cached && cached.expires > Date.now()) return cached.request;
    privateReceiptPreviews.delete(key);
    const request = fetchPrivateYapeReceipt(url + '?preview=1', user).catch(error => {
        if (privateReceiptPreviews.get(key)?.request === request) privateReceiptPreviews.delete(key);
        throw error;
    });
    privateReceiptPreviews.set(key, { request, expires: Date.now() + 120000 });
    if (privateReceiptPreviews.size > 12) privateReceiptPreviews.delete(privateReceiptPreviews.keys().next().value);
    return request;
}

function setReceiptImage(img, url, preview = false) {
    delete img.dataset.privateReceipt;
    if (!isPrivateYapeReceipt(url)) {
        img.src = url;
        return;
    }

    img.removeAttribute('src');
    img.dataset.privateReceipt = url;
    const user = currentUser;
    if (!user) return;
    const isCurrent = () => user.uid === currentUser?.uid && img.dataset.privateReceipt === url;
    const image = preview ? fetchReceiptPreview(url, user) : fetchPrivateYapeReceipt(url, user);
    image.then(src => {
        if (isCurrent()) img.src = src;
    }).catch(error => {
        if (isCurrent()) {
            img.alt = error.message;
            img.dispatchEvent(new Event('error'));
        }
    });
}

window.preloadSingleUrl = function(url) {
    if (!url || isPrivateYapeReceipt(url) || preloadedReceiptUrls.has(url)) return;
    preloadedReceiptUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
};

window.preloadExpenseReceipts = function(expId) {
    if (!expenses) return;
    const exp = expenses.find(e => e.id === expId);
    if (!exp) return;
    const imgs = exp.imageUrls || (exp.imageUrl ? [exp.imageUrl] : []);
    const user = currentUser;
    imgs.forEach(url => {
        if (user && isPrivateYapeReceipt(url)) fetchReceiptPreview(url, user).catch(() => {});
        else window.preloadSingleUrl(url);
    });
};

window.preloadRecentReceipts = function(visibleDates) {
    if (!expenses || !expenses.length) return;
    const urls = [];
    for (let i = 0; i < expenses.length && urls.length < 25; i++) {
        const exp = expenses[i];
        const imgs = exp.imageUrls || (exp.imageUrl ? [exp.imageUrl] : []);
        for (const u of imgs) {
            if (u && !urls.includes(u)) urls.push(u);
        }
    }
    const schedule = (typeof requestIdleCallback === 'function') 
        ? (cb) => requestIdleCallback(cb, { timeout: 1500 })
        : (cb) => setTimeout(cb, 400);

    const user = currentUser;
    const recentPreviews = user ? [...new Set(visibleDates.slice(0, 3).flatMap(date =>
        dayExps(date).flatMap(exp => exp.imageUrls || (exp.imageUrl ? [exp.imageUrl] : []))
    ).filter(isPrivateYapeReceipt))].slice(0, 3) : [];
    schedule(() => {
        urls.forEach(u => window.preloadSingleUrl(u));
        if (user && currentUser?.uid === user.uid && document.visibilityState === 'visible') {
            recentPreviews.forEach(url => fetchReceiptPreview(url, user).catch(() => {}));
        }
    });
};

// ====== DAILY VIEW ======
function renderDaily(){
    const container=document.getElementById('dailyView'),empty=document.getElementById('emptyState'),fv=document.getElementById('monthFilter').value;
    let dates=allDates().sort().reverse();
    if(fv!=='all'){
        const cycle = getCycles().find(c=>c.id===fv);
        if(cycle) dates=dates.filter(dt=>{const d=d2(dt);return d>=cycle.start&&d<=cycle.end;});
    }
    if(searchQuery){const q=searchQuery.toLowerCase();dates=dates.filter(dt=>dayDeps(dt).some(d=>(d.description||'').toLowerCase().includes(q)||d.type.includes(q)||String(d.amount).includes(q))||dayExps(dt).some(e=>(e.description||'').toLowerCase().includes(q)||(e.category||'').toLowerCase().includes(q)||String(e.amount).includes(q)));}
    container.querySelectorAll('.day-card').forEach(c=>c.remove());
    const skeleton = document.getElementById('skeletonFeed');
    if(skeleton) skeleton.style.display = 'none';
    if(!dates.length){empty.style.display='flex';return;}
    empty.style.display='none';
    const DAY_COLORS = [
        {bg:'#fef2f2',border:'#fecaca',text:'#dc2626'}, // Domingo - rojo
        {bg:'#eff6ff',border:'#bfdbfe',text:'#2563eb'}, // Lunes - azul
        {bg:'#f0fdfa',border:'#99f6e4',text:'#0d9488'}, // Martes - teal
        {bg:'#faf5ff',border:'#e9d5ff',text:'#7c3aed'}, // Miércoles - morado
        {bg:'#fff7ed',border:'#fed7aa',text:'#ea580c'}, // Jueves - naranja
        {bg:'#eef2ff',border:'#c7d2fe',text:'#4f46e5'}, // Viernes - indigo
        {bg:'#fdf2f8',border:'#fbcfe8',text:'#db2777'}  // Sábado - rosa
    ];
    dates.forEach((dt,idx)=>{
        const deps=dayDeps(dt),exps=dayExps(dt),bb=balBefore(dt),depT=sumDeps(dt),expT=sumExps(dt),ba=bb+depT-expT;
        const dayOfWeek = d2(dt).getDay();
        const dc = DAY_COLORS[dayOfWeek];
        const card=document.createElement('div');card.className='day-card';card.dataset.date=dt;card.style.animationDelay=`${idx*.04}s`;
        const totalItems = deps.length + exps.length;
        let h=`<div class="day-head" onclick="toggleDay(${escJs(dt)})" style="cursor:pointer"><div class="day-left"><div class="day-icon" style="background:${dc.bg};border-color:${dc.border}"><span class="day-num" style="color:${dc.text}">${dayNum(dt)}</span><span class="day-mon">${monShort(dt)}</span></div><div><div class="day-label">${fmtDate(dt)}</div><div class="day-weekday" style="color:${dc.text};font-weight:600">${relDay(dt)}</div></div></div><div class="day-right"><div class="day-bal"><div class="day-bal-tag">Saldo Antes</div><div class="day-bal-val ${bb>=0?'pos':'neg'}">${money(bb)}</div></div><span class="material-symbols-outlined day-arrow">arrow_forward</span><div class="day-bal"><div class="day-bal-tag">Saldo Después</div><div class="day-bal-val ${ba>=0?'pos':'neg'}">${money(ba)}</div></div><div class="day-toggle-btn"><span class="material-symbols-outlined day-toggle-icon">expand_less</span></div></div></div><div class="day-body day-body-collapsible">`;
        deps.forEach(dep=>{h+=`<div class="row-deposit" data-rec="${esc(dep.id)}" onclick="viewRecord('deposit',${escJs(dep.id)})" style="cursor:pointer"><div class="dep-icon"><span class="material-symbols-outlined">arrow_upward</span></div><div class="dep-info"><div class="dep-type">Depósito ${esc(dep.type)}</div>${dep.description?`<div class="dep-desc">${esc(dep.description)}</div>`:''}</div><div class="dep-amt">+${money(dep.amount)}</div>${rowMenu('deposit',dep.id)}</div>`;});
        if(exps.length){
            h+='<div class="exp-table">';
            const expRow=(exp,cls='')=>{
                const ci=categories.indexOf(exp.category),col=COLORS[(ci>=0?ci:0)%COLORS.length];
                const imgs=exp.imageUrls||(exp.imageUrl?[exp.imageUrl]:[]);
                const imgBtn=`<button class="exp-img-btn" onclick="event.stopPropagation(); viewRecord('expense',${escJs(exp.id)})">
                    <span class="material-symbols-outlined hide-on-mobile" ${imgs.length?'':'style="display:none;"'}>${imgs.length>1?'photo_library':'image'}</span>
                    <span class="material-symbols-outlined show-on-mobile" style="color:var(--signal-orange); font-size:18px;">visibility</span>
                </button>`;
                // Las #etiquetas se separan del texto sin escapar: si no, el «&#39;» de un apóstrofo parecería una.
                const styledDesc = (exp.description||'—').split(/(#[a-zA-Z0-9_]+)/).map((part,i)=>i%2?`<span style="display:inline-block; background:var(--canvas-cream); color:var(--ink-black); border:1px solid rgba(20,20,19,0.1); border-radius:4px; padding:0 4px; font-size:11px; margin-left:4px; font-weight:600;">${part}</span>`:esc(part)).join('');
                let walletHtml = window.getWalletIcon(exp.wallet, 20);
                return `<div class="row-expense${cls}" data-rec="${esc(exp.id)}" onclick="viewRecord('expense',${escJs(exp.id)})" onmouseenter="window.preloadExpenseReceipts(${escJs(exp.id)})" ontouchstart="window.preloadExpenseReceipts(${escJs(exp.id)})" style="cursor:pointer"><span class="exp-badge" style="background:${col}12;color:${col};border:1px solid ${col}30">${esc(exp.category)}</span>${walletHtml}<div class="exp-desc"><span>${styledDesc}</span></div>${imgBtn}<span class="exp-amt">-${money(exp.amount)}</span>${rowMenu('expense',exp.id)}</div>`;
            };
            // Los gastos personales del día (PERSONAL_CATS) se resumen en una fila
            // "Personal" que se despliega con cada gasto en una línea. Al buscar,
            // o si solo hay uno, se muestran sueltos.
            const personal=searchQuery?[]:exps.filter(e=>PERSONAL_CATS.includes(e.category));
            let personalShown=false;
            exps.forEach(exp=>{
                if(personal.length<2||!PERSONAL_CATS.includes(exp.category)){h+=expRow(exp);return;}
                if(personalShown)return;
                personalShown=true;
                const key=`${dt}|personal`;
                const open=(window.__openExpGroups||=new Set()).has(key);
                const total=personal.reduce((a,e)=>a+(+e.amount||0),0);
                // Cómo se pagó: cada método con cuántas veces se usó, del más usado al menos.
                const byWallet={};
                personal.forEach(e=>{const w=e.wallet||'efectivo';byWallet[w]=(byWallet[w]||0)+1;});
                const methods=Object.entries(byWallet).sort((a,b)=>b[1]-a[1]).map(([w,n])=>`<span class="grp-m" title="${esc(window.getWalletName?window.getWalletName(w):w)}">${window.getWalletIcon(w,16)}<b>×${n}</b></span>`).join('');
                h+=`<div class="row-expense row-group${open?' is-open':''}" data-group="${esc(key)}" onclick="toggleExpGroup(this)" role="button" aria-expanded="${open}" style="cursor:pointer">
                    <span class="exp-badge">${personal.length} gastos · prom. ${money(total/personal.length)}</span>
                    <span class="wallet-icon grp-avatar" aria-hidden="true"></span>
                    <div class="exp-desc"><span>Personal Yei</span></div>
                    <span class="exp-amt">-${money(total)}</span>
                    <span class="grp-chev material-symbols-outlined" aria-hidden="true">expand_more</span>
                    <span class="grp-methods">${methods}</span>
                </div><div class="exp-group-items${open?' is-open':''}" aria-hidden="${!open}">${personal.map(e=>expRow(e,' row-sub')).join('')}</div>`;
            });
            h+='</div>';
        }
        if (deps.length || exps.length) {
            const net = depT - expT;
            let bd = '';
            if (depT > 0) bd += `<span class="dfb dfb--in"><span class="material-symbols-outlined">arrow_upward</span>+${money(depT)}</span>`;
            if (expT > 0) bd += `<span class="dfb dfb--out"><span class="material-symbols-outlined">arrow_downward</span>-${money(expT)}</span>`;
            h += `<div class="day-foot"><div class="day-foot-break">${bd}</div><div class="day-foot-net"><span class="day-foot-lbl">Neto del día</span><span class="day-foot-val ${net>=0?'pos':'neg'}">${net>=0?'+':'-'}${money(Math.abs(net))}</span></div></div>`;
        }
        h+='</div>';card.innerHTML=h;container.insertBefore(card,empty);
    });
    window.preloadRecentReceipts(dates);
}
// ====== ÚLTIMOS MOVIMIENTOS (portada móvil) ======
// Los tres más recientes de cualquier ciclo. En el mismo día va primero el último
// que se guardó, que es el que se quiere comprobar al volver de pagar.
function renderRecent(){
    const box=document.getElementById('mrecent'),list=document.getElementById('mrecentList');
    if(!box||!list)return;
    const now=d2(today()),yesterday=new Date(now);yesterday.setDate(yesterday.getDate()-1);
    const rows=[...deposits.map((r,i)=>({r,i,type:'deposit'})),...expenses.map((r,i)=>({r,i,type:'expense'}))]
        .filter(x=>x.r&&x.r.date)
        .sort((a,b)=>b.r.date.localeCompare(a.r.date)||(a.type===b.type?b.i-a.i:a.type==='expense'?-1:1))
        .slice(0,4);
    box.hidden=!rows.length;
    const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!=null)n.textContent=text;return n;};
    list.replaceChildren(...rows.map(({r,type})=>{
        const dep=type==='deposit',time=d2(r.date).getTime();
        const when=time===now.getTime()?'Hoy':time===yesterday.getTime()?'Ayer':`${dayNum(r.date)} ${monShort(r.date).toLowerCase()}`;
        const row=el('button','mrow');row.type='button';row.dataset.rec=r.id;row.onclick=()=>window.viewRecord(type,r.id);
        const icon=el('span','mrow-ic'+(dep?' is-in':''));icon.setAttribute('aria-hidden','true');
        icon.innerHTML=dep?'<span class="material-symbols-outlined">arrow_downward</span>':window.getWalletIcon(r.wallet,22);
        const text=el('span','mrow-tx');
        text.append(el('b','',(r.description||'').trim()||(dep?`Depósito ${r.type||''}`:r.category)),el('small','',`${when} · ${dep?'Depósito':r.category}`));
        row.append(icon,text,el('span','mrow-amt'+(dep?' is-in':''),(dep?'+':'-')+money(r.amount)));
        return row;
    }));
}
document.getElementById('mrecentAll')?.addEventListener('click',()=>document.getElementById('bnavHistory').click());

// ====== MENÚ DE FILA ======
// Antes cada fila llevaba tres botones diminutos: en escritorio aparecían al
// pasar el ratón y en móvil quedaban siempre visibles, apretados contra el
// monto y por debajo del mínimo táctil. Ahora es un solo objetivo de 44px.
function rowMenu(type, id){
    return `<button class="row-menu-btn" aria-label="Acciones del movimiento" aria-haspopup="menu"`
        + ` onclick="event.stopPropagation(); openRowMenu(this,'${type}',${escJs(id)})">`
        + `<span class="material-symbols-outlined">more_horiz</span></button>`;
}

let _rowMenuEl = null;
function closeRowMenu(){
    if(_rowMenuEl){ _rowMenuEl.remove(); _rowMenuEl = null; }
}

window.openRowMenu = function(btn, type, id){
    const yaAbierto = _rowMenuEl && _rowMenuEl.dataset.id === id;
    closeRowMenu();
    if(yaAbierto) return;   // segundo toque en el mismo botón = cerrar

    const m = document.createElement('div');
    m.className = 'row-menu';
    m.setAttribute('role','menu');
    m.dataset.id = id;
    m.innerHTML =
        `<button role="menuitem" data-a="ver"><span class="material-symbols-outlined">visibility</span>Ver detalle</button>`
      + `<button role="menuitem" data-a="editar"><span class="material-symbols-outlined">edit</span>Editar</button>`
      + `<button role="menuitem" data-a="borrar" class="is-del"><span class="material-symbols-outlined">delete</span>Eliminar</button>`;
    document.body.appendChild(m);
    _rowMenuEl = m;

    // position:fixed y coordenadas calculadas, para que no lo recorte el
    // overflow:hidden de la tarjeta del día.
    const r = btn.getBoundingClientRect();
    const alto = m.offsetHeight, ancho = m.offsetWidth, margen = 8;
    const cabeAbajo = window.innerHeight - r.bottom - margen > alto;
    m.style.top  = cabeAbajo ? (r.bottom + 6) + 'px' : (r.top - alto - 6) + 'px';
    m.style.left = Math.max(margen, Math.min(r.right - ancho, window.innerWidth - ancho - margen)) + 'px';

    m.addEventListener('click', e => {
        e.stopPropagation();
        const b = e.target.closest('button');
        if(!b) return;
        const a = b.dataset.a;
        closeRowMenu();
        if(a === 'ver')    return window.viewRecord(type, id);
        if(a === 'editar') return type === 'deposit' ? window.editDeposit(id) : window.editExpense(id);
        if(a === 'borrar') return type === 'deposit' ? window.deleteDeposit(id) : window.deleteExpense(id);
    });
};

document.addEventListener('mousedown', e => {
    if(_rowMenuEl && !e.target.closest('.row-menu, .row-menu-btn')) closeRowMenu();
});
document.addEventListener('keydown', e => { if(e.key === 'Escape') closeRowMenu(); });
window.addEventListener('scroll', e => {
    if(_rowMenuEl && !(e.target.closest && e.target.closest('.row-menu'))) closeRowMenu();
}, true);
window.addEventListener('resize', closeRowMenu);

// Abre o cierra el resumen "Personal" de un día; se mantiene al redibujar.
window.toggleExpGroup = function(row) {
    const key = row.dataset.group, items = row.nextElementSibling;
    const groups = (window.__openExpGroups ||= new Set());
    const open = !groups.has(key);
    if (open) groups.add(key); else groups.delete(key);
    row.classList.toggle('is-open', open);
    row.setAttribute('aria-expanded', String(open));
    // Se cierra con altura cero y no con display:none: los íconos SVG (Yape)
    // comparten degradados por id y uno oculto rompe el dibujo de todos.
    if (items) { items.classList.toggle('is-open', open); items.setAttribute('aria-hidden', String(!open)); }
};
window.toggleDay = function(dt) {
    const card = document.querySelector(`.day-card[data-date="${dt}"]`);
    if (!card) return;
    const body = card.querySelector('.day-body-collapsible');
    const icon = card.querySelector('.day-toggle-icon');
    if (!body) return;
    const isOpen = !card.classList.contains('day-collapsed');
    if (isOpen) {
        card.classList.add('day-collapsed');
        body.style.maxHeight = '0';
        body.style.paddingTop = '0';
        body.style.paddingBottom = '0';
        body.style.overflow = 'hidden';
        if (icon) icon.textContent = 'expand_more';
    } else {
        card.classList.remove('day-collapsed');
        body.style.maxHeight = '2000px';
        body.style.paddingTop = '';
        body.style.paddingBottom = '';
        body.style.overflow = '';
        if (icon) icon.textContent = 'expand_less';
    }
};

// ====== EDIT / DELETE ======
window.editDeposit=requireAuth(function(id){const dep=deposits.find(d=>d.id===id);if(!dep)return;editDepositId=id;document.getElementById('depositModalTitle').textContent='Editar Depósito';document.getElementById('depositDate').value=dep.date;document.getElementById('depositType').value=dep.type;document.getElementById('depositAmount').value=formatMoneyInput(dep.amount);document.getElementById('depositDescription').value=dep.description||'';document.getElementById('depositCycleStart').checked=!!dep.isCycleStart;openM('depositModal');});
window.editExpense=requireAuth(function(id){const exp=expenses.find(e=>e.id===id);if(!exp)return;editExpenseId=id;document.getElementById('expenseModalTitle').textContent='Editar gasto';document.getElementById('expenseDate').value=exp.date;populateCatSelect();document.getElementById('expenseCategory').value=exp.category;document.getElementById('expenseDescription').value=exp.description||'';document.getElementById('expenseAmount').value=formatMoneyInput(exp.amount);document.getElementById('expenseWallet').value=exp.wallet||'efectivo';resetImageUI();const imgs=exp.imageUrls||(exp.imageUrl?[exp.imageUrl]:[]);if(imgs.length){pendingImagesData=[...imgs];renderPendingImages();document.getElementById('imgUploadBtn').querySelector('span:last-child').textContent='Adjuntar fotos';}openM('expenseModal');});
window.deleteDeposit=requireAuth(function(id){
    const dep=deposits.find(d=>d.id===id);if(!dep)return;
    confirm_('¿Eliminar este depósito?','No se puede deshacer.',()=>{deposits=deposits.filter(d=>d.id!==id);persist();renderAll();toast('Depósito eliminado');},
        {rec:id,item:{plus:true,icon:symbolIcon('arrow_downward'),name:(dep.description||'').trim()||`Depósito ${dep.type||''}`,sub:confirmDate(dep.date),amount:'+'+money(dep.amount)}});
});
// Borra en Google Drive los comprobantes cuyas URLs apuntan a nuestro backend.
// Las URLs viejas de ImgBB (no coinciden con el patrón) se ignoran.
async function deleteDriveComprobantes(urls){
    if(!urls||!urls.length) return;
    let idToken=null;
    try{ idToken=(auth&&auth.currentUser)?await auth.currentUser.getIdToken():null; }catch(e){}
    if(!idToken) return;
    for(const url of urls){
        const m=/\/api\/comprobantes\/([^/?#]+)/.exec(url||'');
        if(!m) continue;
        try{ await fetch(`${BACKEND_URL}/api/comprobantes/${m[1]}`,{method:'DELETE',headers:{'Authorization':`Bearer ${idToken}`}}); }
        catch(e){ console.warn('No se pudo borrar comprobante de Drive:',e.message); }
    }
}
window.deleteExpense=requireAuth(function(id){
    const exp=expenses.find(e=>e.id===id);if(!exp)return;
    const imgs=exp.imageUrls||(exp.imageUrl?[exp.imageUrl]:[]);
    confirm_('¿Eliminar este gasto?',imgs.length?'También se borrará su comprobante. No se puede deshacer.':'No se puede deshacer.',
        ()=>{deleteDriveComprobantes(imgs);expenses=expenses.filter(e=>e.id!==id);persist();renderAll();toast('Gasto eliminado');},
        {rec:id,item:expenseConfirmItem(exp)});
});
window.deleteLoan=requireAuth(function(id){
    const loan=loans.find(l=>l.id===id);if(!loan)return;
    confirm_('¿Eliminar este préstamo?',loan.devolutions?.length?'También se borrarán sus devoluciones. No se puede deshacer.':'No se puede deshacer.',
        ()=>{loans=loans.filter(l=>l.id!==id);persist();renderLoans();toast('Préstamo eliminado');},
        {rec:id,item:{icon:symbolIcon('handshake'),name:loan.person,sub:confirmDate(loan.date),amount:money(loan.amount)}});
});
window.editLoan=requireAuth(function(id){
    const loan=loans.find(l=>l.id===id);if(!loan)return;
    editLoanId=id;
    const t=document.getElementById('loanModalTitle');if(t)t.textContent='Editar Préstamo';
    document.getElementById('loanDate').value=loan.date;
    populateLenderSelect();
    document.getElementById('loanPerson').value=loan.person;
    document.getElementById('loanAmount').value=formatMoneyInput(loan.amount);
    document.getElementById('loanDesc').value=loan.description||'';
    openM('loanModal');
    setTimeout(()=>document.getElementById('loanAmount').focus(),120);
});

// Hoja de detalle del celular (.vd). En pantallas anchas se ve la de dos paneles (.vr-*).
function paintDetailSheet(type, rec) {
    const $ = id => document.getElementById(id), dep = type === 'deposit';
    const wallet = rec.wallet || 'efectivo', name = (rec.description || '').trim();
    const kind = dep ? `Depósito ${rec.type || ''}`.trim() : rec.category;
    $('vdTitle').textContent = dep ? 'Detalle del ingreso' : 'Detalle del gasto';
    $('vdLogo').className = 'vd-logo' + (dep ? ' is-in' : wallet === 'efectivo' ? ' is-cash' : '');
    $('vdLogo').innerHTML = dep ? '<span class="material-symbols-outlined">arrow_downward</span>' : window.getWalletIcon(wallet, 48);
    $('vdPay').textContent = dep ? 'Recibiste' : `Pagaste con ${window.getWalletName(wallet)}`;
    $('vdName').textContent = name || kind;
    $('vdKindLabel').textContent = dep ? 'Tipo' : 'Rubro';
    $('vdKind').textContent = kind;
    $('vdDot').hidden = dep;
    $('vdDot').style.background = COLORS[Math.max(0, categories.indexOf(rec.category)) % COLORS.length];
    const date = d2(rec.date), year = date.getFullYear();
    $('vdDate').textContent = `${relDay(rec.date)}, ${date.getDate()} de ${MES[date.getMonth()].toLowerCase()}${year === d2(today()).getFullYear() ? '' : ` de ${year}`}`;
    $('vdActions').hidden = !currentUser;
    $('vdRepeat').hidden = dep;

    const urls = dep ? [] : rec.imageUrls || (rec.imageUrl ? [rec.imageUrl] : []);
    const el = (tag, cls, text) => { const node = document.createElement(tag); node.className = cls; if (text) node.textContent = text; return node; };
    $('vdReceipts').replaceChildren(...urls.map((url, index) => {
        const locked = !currentUser && isPrivateYapeReceipt(url);
        const row = el(locked ? 'div' : 'button', 'vd-card vd-receipt'), thumb = el('span', 'vd-thumb'), text = el('span', 'vd-receipt-tx');
        const hint = el('small', '', locked ? 'Inicia sesión para verlo' : 'Toca para verlo completo');
        text.append(el('b', '', urls.length > 1 ? `Comprobante ${index + 1}` : 'Comprobante'), hint);
        row.append(thumb, text);
        if (locked) return row;
        const img = document.createElement('img'), go = el('span', 'vd-go');
        img.alt = '';
        img.onload = () => thumb.classList.add('is-ready');
        img.onerror = () => { img.remove(); hint.textContent = 'No se pudo cargar la vista previa'; };
        thumb.append(img);
        setReceiptImage(img, url, true);
        go.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">open_in_full</span>';
        row.append(go);
        row.type = 'button';
        row.onclick = () => window.openLightbox(url);
        return row;
    }));
    document.querySelector('#viewRecordModal .vd').scrollTop = 0;
}

window.viewRecord = function(type, id) {
    let rec = type === 'deposit' ? deposits.find(d => d.id === id) : expenses.find(e => e.id === id);
    if(!rec) return;
    
    document.getElementById('viewRecordTitle').textContent = type === 'deposit' ? 'Detalle de Ingreso' : 'Detalle de Gasto';
    const amtEl = document.getElementById('viewRecordAmount');
    const isDep = type === 'deposit';
    // El color lo lleva la etiqueta entera, no sólo la cifra: va en una clase
    // y no en un estilo en línea, porque de ella cuelgan el fondo, el filo y
    // la sombra.
    const precioEl = document.getElementById('viewRecordPrecio');
    if (precioEl) {
        amtEl.style.color = '';
        precioEl.classList.toggle('vr-precio--in', isDep);
        // Reinicio del vaivén de entrada: sin el reflow intermedio, una
        // animación ya terminada no vuelve a empezar en el mismo elemento.
        precioEl.classList.remove('is-in');
        void precioEl.offsetWidth;
        precioEl.classList.add('is-in');
    }
    
    const targetAmt = Number(rec.amount);
    const prefix = isDep ? '+' : '-';
    paintDetailSheet(type, rec);
    const sheetAmt = document.getElementById('vdAmount');
    sheetAmt.classList.toggle('is-long', money(targetAmt).length > 12);
    const paintSheet = value => { paintBalance(sheetAmt, value); sheetAmt.firstChild.prepend(prefix); };
    paintSheet(targetAmt);
    let startTs = null;
    const dur = 700; 
    
    const step = (ts) => {
        if (!startTs) startTs = ts;
        const progress = Math.min((ts - startTs) / dur, 1);
        const easeOut = 1 - Math.pow(1 - progress, 4); 
        amtEl.textContent = prefix + money(easeOut * targetAmt);
        paintSheet(progress < 1 ? easeOut * targetAmt : targetAmt);
        if (progress < 1) {
            window.requestAnimationFrame(step);
        } else {
            amtEl.textContent = prefix + money(targetAmt);
        }
    };
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) window.requestAnimationFrame(step);
    else amtEl.textContent = prefix + money(targetAmt);
    
    // La chapa del rubro sólo recibe su color, en una variable. El material
    // —cristal, filo, sombra— lo pone el CSS a partir de ella; pintarle aquí
    // el fondo dejaba la lámina fuera de juego, porque un estilo en línea
    // gana a cualquier regla.
    let badge = document.getElementById('viewRecordBadge');
    badge.style.background = '';
    badge.style.color = '';
    if(type === 'deposit') {
        badge.textContent = `Depósito ${rec.type || ''}`;
        badge.style.setProperty('--rubro', '#2563eb');
    } else {
        badge.textContent = rec.category;
        const ci = categories.indexOf(rec.category);
        badge.style.setProperty('--rubro', COLORS[(ci>=0?ci:0)%COLORS.length]);
    }
    
    // Escena del movimiento: se elige por el rubro y, si el rubro no dice
    // nada, por la descripción. Vive en escenas.js.
    const escena = document.getElementById('viewRecordScene');
    if (escena && window.escenaMovimiento) {
        escena.innerHTML = window.escenaMovimiento(type, rec.category || rec.type || '', rec.description || '');
    }

    document.getElementById('viewRecordDate').textContent = fmtDate(rec.date);
    document.getElementById('viewRecordDesc').textContent = rec.description || 'Sin descripción adicional.';
    
    let walletWrap = document.getElementById('viewRecordWalletWrap');
    let walletDiv = document.getElementById('viewRecordWallet');
    if (type === 'expense') {
        const w = rec.wallet || 'efectivo';
        walletDiv.innerHTML = window.getPayChip(w);
        if (walletWrap) {
            walletWrap.style.display = 'block';
            walletWrap.className = 'vr-field vr-field--end vr-pago vr-pago--' + w;
        }
        // Relanzar la animación en cada apertura: sin el reflow intermedio el
        // navegador no reinicia una animación que ya terminó en ese elemento.
        const chip = walletDiv.querySelector('.vr-pay');
        if (chip) { chip.classList.remove('is-in'); void chip.offsetWidth; chip.classList.add('is-in'); }
    } else {
        if (walletWrap) walletWrap.style.display = 'none';
    }
    
    let imgWrap = document.getElementById('viewRecordImageWrap');
    let multiWrap = document.getElementById('viewRecordMultiImages');
    const recImgs = type === 'expense' ? (rec.imageUrls || (rec.imageUrl ? [rec.imageUrl] : [])) : [];
    
    if(type === 'expense') {
        const imgs = rec.imageUrls || (rec.imageUrl ? [rec.imageUrl] : []);
        if (imgs.length > 0) {
            multiWrap.innerHTML = '';
            imgs.filter(url => currentUser || !isPrivateYapeReceipt(url)).forEach(url => {
                const imgEl = document.createElement('img');
                imgEl.className = 'vr-photo vr-photo--loading';
                imgEl.loading = 'eager';
                imgEl.fetchPriority = 'high';
                imgEl.decoding = 'async';
                imgEl.alt = 'Comprobante';
                imgEl.onload = () => {
                    imgEl.classList.remove('vr-photo--loading');
                    imgEl.classList.add('vr-photo--loaded');
                };
                imgEl.onerror = () => {
                    imgEl.classList.remove('vr-photo--loading');
                    imgEl.classList.add('vr-photo--error');
                };
                imgEl.onclick = () => window.openLightbox(url);
                multiWrap.appendChild(imgEl);
                setReceiptImage(imgEl, url, true);
            });
            if (!currentUser && imgs.some(isPrivateYapeReceipt)) {
                const prompt = document.createElement('p');
                prompt.textContent = 'Inicia sesión para ver la constancia de Yape.';
                multiWrap.appendChild(prompt);
            }
            imgWrap.style.display = '';
            const lbl = document.getElementById('viewRecordImgLabel');
            if (lbl) lbl.textContent = imgs.length > 1 ? `Comprobantes · ${imgs.length}` : 'Comprobante';
            multiWrap.scrollLeft = 0;
            multiWrap.scrollTop = 0;
        } else {
            imgWrap.style.display = 'none';
        }
    } else {
        imgWrap.style.display = 'none';
    }
    
    // Con comprobante, la escena no se muestra (ocupaba mucho espacio).
    // Sin comprobante, la escena va en la columna del comprobante.
    const sceneEl = document.getElementById('viewRecordScene');
    const sceneSide = document.getElementById('viewRecordSceneSide');
    const hasPhotos = recImgs.length > 0;
    // La escena y el precio van juntos en la columna del comprobante: con
    // comprobante solo se ve el precio arriba de él; sin comprobante, la escena
    // con el precio colgado de su esquina.
    const escenaWrap = document.querySelector('#viewRecordModal .vr-escena');
    if (escenaWrap && sceneSide) {
        if (sceneEl && sceneEl.parentElement !== escenaWrap) escenaWrap.prepend(sceneEl);
        // Con comprobante el monto encabeza la columna de datos y el comprobante
        // queda solo a la derecha; sin comprobante, escena y precio van a la derecha.
        const vrMain = document.querySelector('#viewRecordModal .vr-main');
        if (hasPhotos && vrMain && window.matchMedia('(min-width: 768px)').matches) { if (vrMain.firstElementChild !== escenaWrap) vrMain.prepend(escenaWrap); }
        else if (escenaWrap.parentElement !== sceneSide) sceneSide.appendChild(escenaWrap);
        sceneSide.style.display = '';
        imgWrap.style.display = '';
        // La escena puede estirarse para llenar la columna: recorta en vez de deformar.
        const svg = sceneEl && sceneEl.querySelector('svg');
        if (svg) svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
        // Reiniciar la entrada de la escena en cada apertura.
        if (sceneEl) { sceneEl.classList.remove('is-in'); void sceneEl.offsetWidth; sceneEl.classList.add('is-in'); }
    }

    // Ancho del modal: dos paneles con comprobantes o con la escena al lado
    const vrModal = document.querySelector('#viewRecordModal .modal');
    if (vrModal) {
        vrModal.classList.toggle('vr-has-photos', hasPhotos);
        vrModal.classList.toggle('vr-has-scene', !hasPhotos);
        vrModal.querySelector('.vr-grid').scrollTop = 0;
    }

    document.getElementById('viewRecordEditBtn').onclick = () => {
        closeM('viewRecordModal');
        if (type === 'deposit') editDeposit(id);
        else editExpense(id);
    };
    
    document.getElementById('viewRecordDelBtn').onclick = () => {
        closeM('viewRecordModal');
        if (type === 'deposit') deleteDeposit(id);
        else deleteExpense(id);
    };

    const actionsWrap = document.getElementById('viewRecordActions');
    if (actionsWrap) {
        actionsWrap.style.display = currentUser ? 'flex' : 'none';
    }
    document.getElementById('vdRepeat').onclick = () => { closeM('viewRecordModal'); openNewExpense(rec); };

    openM('viewRecordModal');
};

window.openLightboxFromView = function() {
    if(window.currentLightboxUrl) window.openLightbox(window.currentLightboxUrl);
};

function renderAll(){renderMonthFilter();renderKPIs();renderCharts();renderLineChart();renderCatBreakdown();renderCatList();populateCatSelect(true);renderDaily();renderRecent();renderCalendar();renderSidebarInsights();renderReminders();renderLoans();if(window.renderCard)window.renderCard();}

// ====== EVENTS: DEPOSIT ======
document.getElementById('openDepositModal').addEventListener('click',requireAuth(()=>{editDepositId=null;document.getElementById('depositModalTitle').textContent='Nuevo Depósito';document.getElementById('depositDate').value=today();document.getElementById('depositAmount').value='';document.getElementById('depositDescription').value='';document.getElementById('depositType').value='quincenal';document.getElementById('depositCycleStart').checked=false;openM('depositModal');if (!window.matchMedia('(max-width: 768px)').matches) document.getElementById('depositAmount').focus({ preventScroll: true });}));
document.getElementById('saveDeposit').addEventListener('click',()=>{
    const date=document.getElementById('depositDate').value,type=document.getElementById('depositType').value,amount=parseMoney(document.getElementById('depositAmount').value),description=document.getElementById('depositDescription').value.trim(),isCycleStart=document.getElementById('depositCycleStart').checked;
    if (!document.getElementById('depReceipt').hidden) return;
    if(!date||isNaN(amount)||amount<=0){
        const hero=document.querySelector('#depositModal .dep-hero');
        if(hero){hero.classList.remove('is-shake');void hero.offsetWidth;hero.classList.add('is-shake');}
        // Aviso en la misma hoja, sobre el monto, en vez de un banner.
        const lbl=document.querySelector('#depositModal .dep-money');
        if(lbl){clearTimeout(lbl._t);lbl.textContent=!date?'Elige una fecha':'Ingresa un monto';lbl.classList.add('is-err');lbl._t=setTimeout(()=>{lbl.textContent='Importe recibido';lbl.classList.remove('is-err');},1800);}
        return;
    }
    const wasEdit=!!editDepositId;
    const entry = { date, type, amount, description, isCycleStart };
    const next = wasEdit
        ? deposits.map(dep => dep.id === editDepositId ? { ...dep, ...entry } : dep)
        : [...deposits, { id: uid(), ...entry }];
    try {
        saveLocal(KEYS.d, next);
    } catch {
        toast('No se pudo guardar el depósito. Inténtalo de nuevo.', 'err');
        return;
    }
    clearTimeout(depositBalanceTimer);
    pendingDepositChange = amount - (wasEdit ? Number(deposits.find(dep => dep.id === editDepositId)?.amount ?? amount) : 0);
    deposits = next;
    editDepositId = null;
    persist();
    document.activeElement?.blur();
    document.getElementById('depReceiptTitle').textContent = wasEdit ? 'Depósito actualizado' : 'Depósito registrado';
    document.getElementById('depReceiptAmount').textContent = money(amount);
    document.getElementById('depReceiptDate').textContent = d2(date).toLocaleDateString('es-PE', { day:'numeric', month:'long', year:'numeric' });
    showReceipt('depositModal', 'depReceipt');
    renderAll();
});

// La constancia sustituye al formulario en la misma hoja y se cierra sola.
function showReceipt(modalId, receiptId) {
    const receipt = document.getElementById(receiptId);
    const sheet = receipt.parentElement;
    const previousHeight = sheet.offsetHeight;
    receipt.hidden = false;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        sheet.animate([{ height: previousHeight + 'px' }, { height: sheet.offsetHeight + 'px' }], {
            duration: 360, easing: 'cubic-bezier(.22, .72, .26, 1)'
        });
    }
    receipt.querySelector('button').focus({ preventScroll: true });
    clearTimeout(receiptTimer);
    receiptTimer = setTimeout(() => closeM(modalId), 3600);
}

// El teclado del iPhone tapa una hoja pegada abajo: se ajusta a la parte visible.
function keepAboveKeyboard(modal) {
    const viewport = window.visualViewport;
    const fields = modal.querySelector('.dep-body, .modal-bd');
    let fitFrame = 0;
    const fit = () => {
        if (!viewport || !modal.classList.contains('active')) return;
        modal.style.setProperty('--dep-visible-height', viewport.height + 'px');
        modal.style.setProperty('--dep-visible-top', viewport.offsetTop + 'px');
        const field = document.activeElement;
        if (!fields.contains(field) || !field.matches('input[type="text"], input[type="number"], textarea')) return;
        const overflow = field.getBoundingClientRect().bottom - fields.getBoundingClientRect().bottom + 10;
        if (overflow > 0) fields.scrollTop += overflow;
    };
    const schedule = () => {
        if (fitFrame || !modal.classList.contains('active')) return;
        fitFrame = requestAnimationFrame(() => { fitFrame = 0; fit(); });
    };
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    modal.addEventListener('focusin', schedule);
    return schedule;
}
// Las demás hojas con campos tampoco quedan tapadas por el teclado.
document.querySelectorAll('.modal-bg:not(#depositModal, #expenseModal, #loginModal)').forEach(modal => {
    if (!modal.querySelector('.modal-bd .mi')) return;
    const fit = keepAboveKeyboard(modal);
    new MutationObserver(fit).observe(modal, { attributes: true, attributeFilter: ['class'] });
});

{
    const modal = document.getElementById('depositModal');
    const description = document.getElementById('depositDescription');
    const recentConcepts = document.getElementById('depositRecentConcepts');
    const presetButtons = [...modal.querySelectorAll('[data-concept]')];
    const conceptKey = value => value.trim().toLocaleLowerCase('es');
    const predefined = new Set(presetButtons.map(button => conceptKey(button.dataset.concept)));
    function renderRecentConcepts() {
        const seen = new Set(predefined);
        recentConcepts.replaceChildren();
        for (let index = deposits.length - 1; index >= 0 && recentConcepts.childElementCount < 3; index--) {
            const concept = deposits[index].description?.trim();
            if (!concept || concept.length > description.maxLength || seen.has(conceptKey(concept))) continue;
            seen.add(conceptKey(concept));
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.concept = concept;
            button.textContent = concept;
            recentConcepts.append(button);
        }
        recentConcepts.hidden = !recentConcepts.childElementCount;
    }
    function syncDepositConcept() {
        modal.querySelectorAll('[data-concept]').forEach(button => {
            if (button.dataset.concept) {
                button.setAttribute('aria-pressed', String(button.dataset.concept === description.value.trim()));
            }
        });
    }
    modal.addEventListener('click', event => {
        const button = event.target.closest('button[data-concept]');
        if (!button) return;
        const concept = button.dataset.concept;
        if (concept) {
            description.value = concept;
        } else {
            if (predefined.has(conceptKey(description.value))) {
                description.value = '';
            }
            description.focus({ preventScroll:true });
        }
        syncDepositConcept();
    });
    description.addEventListener('input', syncDepositConcept);
    description.addEventListener('keydown', event => {
        if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
        event.preventDefault();
        event.stopPropagation();
        description.blur();
    });
    const scheduleDepositFit = keepAboveKeyboard(modal);
    new MutationObserver(() => {
        if (!modal.classList.contains('active')) return;
        renderRecentConcepts();
        syncDepositConcept();
        scheduleDepositFit();
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
}

// ====== EVENTS: EXPENSE ======
// `from` repite un gasto: mismos datos, fecha de hoy y sin comprobante. Solo falta confirmar.
const openNewExpense = requireAuth(from => {
    const $ = id => document.getElementById(id);
    editExpenseId = null;
    $('expenseModalTitle').textContent = from ? 'Repetir gasto' : 'Nuevo gasto';
    $('expenseDate').value = today();
    $('expenseAmount').value = from ? formatMoneyInput(from.amount) : '';
    $('expenseDescription').value = from?.description || '';
    $('expenseWallet').value = from ? from.wallet || 'efectivo' : 'bcp';
    populateCatSelect();
    if (from && categories.includes(from.category)) $('expenseCategory').value = from.category;
    resetImageUI();
    openM('expenseModal');
    if (!from) setTimeout(() => $('expenseAmount').focus({ preventScroll: true }), 120);
});
document.getElementById('openExpenseModal').addEventListener('click', () => openNewExpense());
async function saveExpense({ quiet = false } = {}) {
    if (!currentUser) { toast('Inicia sesión para guardar.', 'err'); return false; }
    if (document.getElementById('saveExpense').disabled || imagenesProcesando) return false;
    const date=document.getElementById('expenseDate').value,category=document.getElementById('expenseCategory').value,description=document.getElementById('expenseDescription').value.trim(),amount=parseMoney(document.getElementById('expenseAmount').value),wallet=document.getElementById('expenseWallet').value;
    if (!Number.isFinite(amount) || amount <= 0) {
        const hero = document.querySelector('#expenseModal .dep-hero'), label = hero.querySelector('.dep-money');
        hero.classList.remove('is-shake'); void hero.offsetWidth; hero.classList.add('is-shake');
        label.textContent = 'Ingresa un importe'; label.classList.add('is-err');
        document.getElementById('expenseAmount').focus();
        return false;
    }
    if (!date || !category || !(window.WALLET_IDS || ['bcp','yape','efectivo']).includes(wallet)) {
        toast(!category ? 'Elige un rubro' : !date ? 'Elige una fecha' : 'Elige cómo pagaste', 'err');
        return false;
    }
    
    const btn = document.getElementById('saveExpense');
    const originalText = btn.textContent;
    btn.textContent = 'Guardando...';
    btn.disabled = true;

    try {
        let finalImageUrls = [];
        
        if (pendingImagesData && pendingImagesData.length > 0) {
            const newImgs = pendingImagesData.filter(img => img.startsWith('data:image'));
            const oldUrls = pendingImagesData.filter(img => !img.startsWith('data:image'));
            
            // Keep existing URLs as-is
            finalImageUrls.push(...oldUrls);
            
            if (newImgs.length > 0) {
                btn.textContent = 'Subiendo foto(s)...';
                let idToken = null;
                try {
                    idToken = (auth && auth.currentUser) ? await auth.currentUser.getIdToken() : null;
                } catch (e) { /* sin sesión */ }

                if (!idToken) {
                    toast('Inicia sesión para subir comprobantes.', 'err');
                    return false;
                } else {
                    // Las fotos viajan a la vez, no una detrás de otra: con tres
                    // comprobantes, en serie se sumaban tres esperas completas.
                    // La miniatura de cada una se marca como "subiendo" mientras
                    // va y vuelve.
                    newImgs.forEach(img => imagenesSubiendo.add(pendingImagesData.indexOf(img)));
                    renderPendingImages();

                    const subidas = await Promise.all(newImgs.map(async (img) => {
                        try {
                            const res = await fetch(`${BACKEND_URL}/api/comprobantes`, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${idToken}`
                                },
                                body: JSON.stringify({ image: img, mimeType: 'image/jpeg' })
                            });
                            const data = await res.json();
                            if (res.ok && data.fileId) {
                                // Guardamos la URL del proxy: el render existente la muestra tal cual.
                                return `${BACKEND_URL}/api/comprobantes/${data.fileId}`;
                            }
                            throw new Error(data.error || 'Error backend');
                        } catch (e) {
                            console.error('❌ Error subiendo foto:', e.message);
                            return null;
                        } finally {
                            imagenesSubiendo.delete(pendingImagesData.indexOf(img));
                            renderPendingImages();
                        }
                    }));

                    // El orden se mantiene: Promise.all devuelve en el mismo
                    // orden en que se pidieron, no en el que respondieron.
                    const ok = subidas.filter(Boolean);
                    finalImageUrls.push(...ok);
                    pendingImagesData = [...oldUrls, ...subidas.map((url, i) => url || newImgs[i])];
                    renderPendingImages();
                    if (ok.length < newImgs.length) {
                        toast('Alguna foto no se pudo subir. Verifica tu conexión.', 'err');
                        return false;
                    }
                }
                btn.textContent = 'Guardando...';
            }
        }

        if(editExpenseId){
            const exp=expenses.find(e=>e.id===editExpenseId);
            if(exp){
                // Borrar de Drive los comprobantes que se quitaron al editar
                const oldImgs = exp.imageUrls || (exp.imageUrl ? [exp.imageUrl] : []);
                deleteDriveComprobantes(oldImgs.filter(u => !finalImageUrls.includes(u)));
                exp.date=date;exp.category=category;exp.description=description;exp.amount=amount;exp.wallet=wallet;
                if(finalImageUrls.length > 0) {
                    exp.imageUrls = finalImageUrls;
                } else {
                    delete exp.imageUrls;
                }
                delete exp.imageUrl; // migrate old field
            }
            editExpenseId=null;
            persist();renderAll();
            if (quiet) closeM('expenseModal'); else showExpenseReceipt('Gasto actualizado', { date, category, amount, wallet });
        }
        else{
            const nx={id:uid(),date,category,description,amount,wallet};
            if (pendingScanHash) nx.receiptHash = pendingScanHash;
            if(finalImageUrls.length > 0) nx.imageUrls = finalImageUrls;
            expenses.push(nx);
            persist();renderAll();
            if (quiet) closeM('expenseModal'); else showExpenseReceipt('Gasto registrado', nx);
            return nx.id;
        }
        return true;
    } catch (error) {
        toast('No se pudo guardar el gasto. Intenta nuevamente.', 'err');
        return false;
    } finally {
        btn.textContent = originalText;
        btn.disabled = false;
    }
}
document.getElementById('saveExpense').addEventListener('click', () => {
    if (document.getElementById('expReceipt').hidden) saveExpense();
});

function showExpenseReceipt(title, expense) {
    document.getElementById('expReceiptTitle').textContent = title;
    document.getElementById('expReceiptAmount').textContent = money(expense.amount);
    const rows = [['Rubro', expense.category], ['Pagaste con', window.getWalletName(expense.wallet)], ['Fecha', d2(expense.date).toLocaleDateString('es-PE', { day:'numeric', month:'long', year:'numeric' })]];
    document.getElementById('expReceiptRows').replaceChildren(...rows.map(([term, value]) => {
        const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = term; dd.textContent = value; row.append(dt, dd);
        return row;
    }));
    showReceipt('expenseModal', 'expReceipt');
}

// ====== HOJA DE GASTO: rubro, método y fecha a un toque ======
const syncExpenseForm = (() => {
    const $ = id => document.getElementById(id);
    const modal = $('expenseModal'), category = $('expenseCategory'), wallet = $('expenseWallet'), date = $('expenseDate'), amount = $('expenseAmount');
    const isoDay = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('sv'); };
    const chip = (value, name, mark) => {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'exp-chip'; button.dataset.value = value;
        button.append(mark, name);
        return button;
    };
    // Con muchos rubros solo salen los que más usas; el resto, en «Ver todos».
    const FEW = 7;
    const countBy = key => expenses.reduce((uses, expense) => { uses[expense[key]] = (uses[expense[key]] || 0) + 1; return uses; }, {});
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'exp-chip exp-more';
    let allCats = false;
    function build() {
        const used = countBy('category');
        allCats = categories.length <= FEW + 1;
        const cats = categories.map((name, index) => ({ name, index }));
        if (!allCats) cats.sort((a, b) => (used[b.name] || 0) - (used[a.name] || 0));
        more.textContent = `Ver todos (${categories.length})`;
        $('expenseCats').replaceChildren(...cats.map(({ name, index }) => {
            const dot = document.createElement('i');
            dot.style.background = COLORS[index % COLORS.length];
            return chip(name, name, dot);
        }), more);
        // Primero los métodos que más usas.
        const uses = countBy('wallet');
        const ids = [...wallet.options].map(option => option.value).sort((a, b) => (uses[b] || 0) - (uses[a] || 0));
        $('expensePays').replaceChildren(...ids.map(id => {
            const icon = document.createElement('span');
            icon.innerHTML = window.getWalletIcon(id, 28);
            return chip(id, window.getWalletName(id), icon);
        }));
    }
    function sync() {
        [['expenseCats', category], ['expensePays', wallet]].forEach(([box, select]) => {
            for (const button of $(box).querySelectorAll('[data-value]')) button.setAttribute('aria-pressed', String(button.dataset.value === select.value));
        });
        $('expenseCats').querySelectorAll('[data-value]').forEach((button, index) => { button.hidden = !allCats && index >= FEW && button.dataset.value !== category.value; });
        more.hidden = allCats;
        modal.querySelectorAll('[data-exp-day]').forEach(button => button.setAttribute('aria-pressed', String(isoDay(+button.dataset.expDay) === date.value)));
        date.classList.toggle('is-on', !!date.value && !modal.querySelector('[data-exp-day][aria-pressed="true"]'));
        const value = parseMoney(amount.value);
        $('saveExpense').classList.toggle('is-empty', !(value > 0));
        if (value > 0 || !modal.classList.contains('active')) {
            const label = modal.querySelector('.dep-money');
            label.textContent = 'Importe del gasto'; label.classList.remove('is-err');
        }
    }
    modal.addEventListener('click', event => {
        const button = event.target.closest('.exp-chip, [data-exp-day]');
        if (!button) return;
        if (button === more) allCats = true;
        else if (button.dataset.expDay) date.value = isoDay(+button.dataset.expDay);
        else (button.parentElement.id === 'expenseCats' ? category : wallet).value = button.dataset.value;
        sync();
    });
    modal.addEventListener('input', sync);
    modal.addEventListener('change', sync);
    $('expenseDescription').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) event.target.blur(); });
    const fit = keepAboveKeyboard(modal);
    let wasOpen = false;
    new MutationObserver(() => {
        const open = modal.classList.contains('active');
        if (open && !wasOpen) {
            build(); sync(); fit();
            modal.querySelector('.dep-body').scrollTop = 0;
            const pays = $('expensePays'), on = pays.querySelector('[aria-pressed="true"]');
            const left = on ? on.offsetLeft - pays.offsetLeft : 0;
            pays.scrollLeft = on && left + on.offsetWidth > pays.clientWidth ? left - 40 : 0;
        }
        wasOpen = open;
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    return sync;
})();

document.getElementById('expenseDescription').addEventListener('input', (e) => {
    const text = e.target.value.trim().toLowerCase();
    if (!text || text.length < 3) return;
    
    // Find the most recent expense matching this description substring
    const match = [...expenses].reverse().find(exp => (exp.description || '').toLowerCase().includes(text));
    
    if (match && match.category) {
        const catSelect = document.getElementById('expenseCategory');
        // Only update if it actually changes, to avoid jitter
        if (catSelect.value !== match.category && categories.includes(match.category)) {
            catSelect.value = match.category;
            syncExpenseForm();
        }
    }
});

// ====== EVENTS: CATEGORY ======
const addCat=requireAuth(()=>{const inp=document.getElementById('newCategoryInput'),nm=inp.value.trim();if(!nm){toast('Escribe un nombre','err');return;}if(categories.includes(nm)){toast('Ya existe','err');return;}categories.push(nm);persist();inp.value='';renderAll();toast(`Rubro "${nm}" agregado`);});
document.getElementById('addCategoryBtn').addEventListener('click',addCat);
document.getElementById('newCategoryInput').addEventListener('keydown',e=>{if(e.key==='Enter')addCat();});
document.getElementById('monthFilter').addEventListener('change',(e)=>{ 
    cycleFilterInitialized = true;
    try{localStorage.setItem('ct_selected_cycle',e.target.value);}catch{}
    const mobSel = document.getElementById('mobileMonthFilter');
    if(mobSel) mobSel.value = e.target.value;
    renderDaily(); renderKPIs(); renderCharts(); renderCatBreakdown(); renderCalendar(); renderSidebarInsights();
});
const mobSel = document.getElementById('mobileMonthFilter');
if(mobSel) mobSel.addEventListener('change',(e)=>{ 
    cycleFilterInitialized = true;
    try{localStorage.setItem('ct_selected_cycle',e.target.value);}catch{}
    document.getElementById('monthFilter').value = e.target.value;
    renderDaily(); renderKPIs(); renderCharts(); renderCatBreakdown(); renderCalendar();
    setTimeout(()=>closeM('filterModal'), 150);
});
document.getElementById('sidebarToggle').addEventListener('click',()=>{
    const sb=document.getElementById('sidebar');
    const ov=document.getElementById('sidebarOverlay');
    sb.classList.toggle('open');
    ov.classList.toggle('active');
});
document.getElementById('sidebarOverlay').addEventListener('click',()=>{
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarOverlay').classList.remove('active');
});
document.getElementById('sidebarClose').addEventListener('click', () => {
    document.getElementById('sidebarOverlay').click();
    const trigger = window.matchMedia('(max-width: 768px)').matches
        ? document.getElementById('bnavMenu') : document.getElementById('sidebarToggle');
    trigger?.focus();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){
    document.querySelectorAll('.modal-bg.active').forEach(m=>closeM(m.id));
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarOverlay').classList.remove('active');
    document.body.style.overflow = '';
}});

// ====== CLOCK ======
function updateClock(){
    const now=new Date();
    document.getElementById('clockH').textContent=String(now.getHours()).padStart(2,'0');
    document.getElementById('clockM').textContent=String(now.getMinutes()).padStart(2,'0');
    document.getElementById('clockS').textContent=String(now.getSeconds()).padStart(2,'0');
}
setInterval(updateClock,1000);
updateClock();

// ====== CALENDAR ======
let calMonth=new Date().getMonth(), calYear=new Date().getFullYear();

function renderCalendar(){
    const titleEls=document.querySelectorAll('.cal-title-sync');
    titleEls.forEach(t=>t.textContent=`${MES[calMonth]} ${calYear}`);
    const daysEls=document.querySelectorAll('.cal-days-sync');
    const firstDay=new Date(calYear,calMonth,1).getDay();
    const daysInMonth=new Date(calYear,calMonth+1,0).getDate();
    const daysInPrev=new Date(calYear,calMonth,0).getDate();
    const todayD=new Date(), isCurrentMonth=todayD.getMonth()===calMonth&&todayD.getFullYear()===calYear;
    
    const dailyData = {};
    let maxDailyExp = 1;
    expenses.forEach(e=>{
        const ed=d2(e.date);
        if(ed.getMonth()===calMonth&&ed.getFullYear()===calYear){
            const d=ed.getDate();
            if(!dailyData[d]) dailyData[d] = {exp:0, dep:0};
            dailyData[d].exp += +e.amount;
            if(dailyData[d].exp > maxDailyExp) maxDailyExp = dailyData[d].exp;
        }
    });
    deposits.forEach(d=>{
        const dd=d2(d.date);
        if(dd.getMonth()===calMonth&&dd.getFullYear()===calYear){
            const d=dd.getDate();
            if(!dailyData[d]) dailyData[d] = {exp:0, dep:0};
            dailyData[d].dep += +d.amount;
        }
    });

    let html = '';
    for(let i=firstDay-1;i>=0;i--){html+=`<span class="cal-day" style="opacity:0; pointer-events:none;"></span>`;}
    for(let d=1;d<=daysInMonth;d++){
        let cls='cal-day heatmap-cell';
        if(isCurrentMonth&&d===todayD.getDate())cls+=' today';
        let styleStr = '';
        if(dailyData[d]){
            if(dailyData[d].exp > 0){
                const opacity = Math.max(0.15, dailyData[d].exp / maxDailyExp);
                styleStr = `background-color: rgba(10, 67, 196, ${opacity}); color: ${opacity > 0.5 ? '#fff' : 'var(--ink-black)'}; border: none; font-weight: ${opacity > 0.5 ? '700' : '500'};`;
            } else if(dailyData[d].dep > 0){
                styleStr = `background-color: rgba(22, 163, 74, 0.2); color: #16a34a; border: none; font-weight: 700;`;
            }
        }
        const dtStr = `${calYear}-${String(calMonth+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
        html+=`<span class="${cls}"${styleStr?` style="${styleStr}"`:''} onclick="window.scrollToDate('${dtStr}')">${d}</span>`;
    }
    const totalCells=firstDay+daysInMonth;const remaining=totalCells%7===0?0:7-totalCells%7;
    for(let i=1;i<=remaining;i++){html+=`<span class="cal-day" style="opacity:0; pointer-events:none;"></span>`;}
    
    daysEls.forEach(el=>el.innerHTML=html);
}
document.querySelectorAll('.cal-nav-prev').forEach(b=>b.addEventListener('click',()=>{calMonth--;if(calMonth<0){calMonth=11;calYear--;}renderCalendar();}));
document.querySelectorAll('.cal-nav-next').forEach(b=>b.addEventListener('click',()=>{calMonth++;if(calMonth>11){calMonth=0;calYear++;}renderCalendar();}));

window.scrollToDate = function(dt) {
    const card = document.querySelector(`.day-card[data-date="${dt}"]`);
    if (card) {
        closeM('calendarModal');
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        card.style.transition = 'background-color 0.5s ease';
        card.style.backgroundColor = 'var(--signal-orange)';
        setTimeout(() => {
            card.style.backgroundColor = '';
        }, 800);
    } else {
        toast('No hay registros para este día', 'err');
    }
};

// ====== REMINDERS ======
const MESES_ES = ['enero','febrero','marzo','abril','mayo','junio',
    'julio','agosto','septiembre','octubre','noviembre','diciembre'];

// ====== PANEL DERECHO: velocímetro del saldo (balance-gauge.js) ======
function renderSidebarInsights(){
    if (typeof window.renderBalanceGauge === 'function') window.renderBalanceGauge();
}

function renderReminders(){
    const list=document.getElementById('remindersList');
    const deck=document.getElementById('remindersDeck');
    if(!list) return;
    list.innerHTML='';

    const hoy=new Date();
    const todayDate=hoy.getDate();
    // Día en que efectivamente cae cada recordatorio este mes. Los de tipo
    // "fin" no tienen día fijo: dependen de cuántos tenga el mes en curso.
    const ultimoDia=new Date(hoy.getFullYear(), hoy.getMonth()+1, 0).getDate();
    const diaEfectivo=rem=>rem.repeat==='fin'?ultimoDia:Math.min(rem.day, ultimoDia);

    const filas=reminders.map(rem=>{
        const dia=diaEfectivo(rem);
        const diff=dia-todayDate;
        // Los recordatorios antiguos no tienen monto: se muestran igual, pero
        // no suman al acumulado. Nunca hay que inventarles un importe.
        const monto=(rem.amount!==undefined && rem.amount!==null && rem.amount!=='')?+rem.amount:null;
        let estado='normal', cuando;
        if(rem.repeat==='inicio')      cuando=`Día ${rem.day} — inicio de mes`;
        else if(rem.repeat==='fin')    cuando=`Último día del mes (${ultimoDia})`;
        else                           cuando=`Cada día ${rem.day}`;
        if(diff===0){ estado='hoy';      cuando+=' — ¡hoy!'; }
        else if(diff>0&&diff<=3){ estado='pronto'; cuando+=` — en ${diff} día${diff>1?'s':''}`; }
        else if(diff<0){ estado='done';  cuando+=' — ya pasó este mes'; }
        return {rem, dia, diff, monto, estado, cuando, pendiente: diff>=0};
    });

    // Pendientes primero y por cercanía; los ya pasados al final.
    filas.sort((a,b)=>{
        if(a.pendiente!==b.pendiente) return a.pendiente?-1:1;
        return a.dia-b.dia;
    });

    const pend=filas.filter(f=>f.pendiente);
    const hechos=filas.filter(f=>!f.pendiente);
    const suma=arr=>arr.reduce((s,f)=>s+(f.monto||0),0);
    const totalPend=suma(pend), totalHecho=suma(hechos);
    const conMonto=filas.some(f=>f.monto!==null);

    // Resumen compacto: la tarjeta grande apilada pasó a "Último depósito",
    // y tener dos en el mismo panel restaba fuerza a ambas.
    if(deck){
        if(!filas.length){
            deck.innerHTML='';
        }else{
            const mes=MESES_ES[hoy.getMonth()];
            deck.innerHTML=`<div class="rem-sum">
                <span class="rem-sum-cnt">${pend.length}</span>
                <span class="rem-sum-l">Pendiente en ${mes}</span>
                <span class="rem-sum-v">${conMonto?money(totalPend):''}</span>
            </div>`;
        }
    }

    filas.forEach(f=>{
        const ic = f.estado==='hoy'?'notifications_active'
                 : f.estado==='pronto'?'schedule'
                 : f.estado==='done'?'check_circle':'event';
        const div=document.createElement('div');
        div.className=`rem-item is-${f.estado}`;
        div.dataset.rec=f.rem.id;
        div.innerHTML=`<div class="rem-icon ${f.estado}"><span class="material-symbols-outlined">${ic}</span></div>`
            + `<div class="rem-info"><div class="rem-desc">${esc(f.rem.desc)}</div><div class="rem-when">${esc(f.cuando)}</div></div>`
            + (f.monto!==null?`<div class="rem-amt">${money(f.monto)}</div>`:'')
            + `<button class="rem-del" onclick="deleteReminder(${escJs(f.rem.id)})" aria-label="Eliminar recordatorio"><span class="material-symbols-outlined">close</span></button>`;
        list.appendChild(div);
    });
}
window.deleteReminder=requireAuth(function(id){
    const rem=reminders.find(r=>r.id===id);if(!rem)return;
    confirm_('¿Eliminar este recordatorio?','Ya no te avisará.',()=>{reminders=reminders.filter(r=>r.id!==id);persist();renderReminders();toast('Recordatorio eliminado');},
        {rec:id,item:{icon:symbolIcon('alarm'),name:rem.desc,sub:rem.repeat==='inicio'?'Inicio de mes':rem.repeat==='fin'?'Fin de mes':`Día ${rem.day} de cada mes`,amount:rem.amount!=null?money(rem.amount):''}});
});
document.getElementById('addReminderBtn')?.addEventListener('click',requireAuth(()=>{document.getElementById('reminderModalTitle').textContent='Nuevo Recordatorio';document.getElementById('reminderDesc').value='';document.getElementById('reminderDay').value='';document.getElementById('reminderAmount').value='';document.getElementById('reminderRepeat').value='mensual';openM('reminderModal');setTimeout(()=>document.getElementById('reminderDesc').focus(),120);}));
document.getElementById('saveReminder').addEventListener('click',()=>{
    const desc=document.getElementById('reminderDesc').value.trim();const day=parseInt(document.getElementById('reminderDay').value);const repeat=document.getElementById('reminderRepeat').value;
    if(!desc||isNaN(day)||day<1||day>31){toast('Completa correctamente','err');return;}
    // El monto es opcional: si se deja vacío el recordatorio se guarda sin él
    // y simplemente no suma al acumulado del mes.
    const raw=document.getElementById('reminderAmount').value;
    const amount=(raw===''||isNaN(parseFloat(raw)))?null:parseFloat(raw);
    if(amount!==null&&amount<0){toast('El monto no puede ser negativo','err');return;}
    const nuevo={id:uid(),desc,day,repeat};
    if(amount!==null) nuevo.amount=amount;
    reminders.push(nuevo);persist();closeM('reminderModal');renderReminders();toast('Recordatorio agregado');
});

// ====== EXPORT / IMPORT ======
document.getElementById('exportBtn').addEventListener('click', () => {
    const data = { version:1, exportedAt:new Date().toISOString(), deposits, expenses, categories, reminders, loans, lenders, card, cardTxns };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');a.href = url;
    const d = new Date();
    a.download = `contacontrol_backup_${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.json`;
    document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url);
    toast('Datos exportados');
});
document.getElementById('importBtn').addEventListener('click', requireAuth(() => document.getElementById('importFile').click()));
document.getElementById('importFile').addEventListener('change', (e) => {
    const file = e.target.files[0]; if(!file)return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        try {
            const data = JSON.parse(String(ev.target.result || ''));
            const isValid =
                data &&
                typeof data === 'object' &&
                Array.isArray(data.deposits) &&
                Array.isArray(data.expenses) &&
                Array.isArray(data.categories);
            if(!isValid){toast('Archivo no válido','err');return;}
            confirm_('¿Reemplazar todos los datos?',`Lo que tienes ahora se cambiará por lo que hay en “${file.name}”.`,()=>{
                deposits = data.deposits;
                expenses = data.expenses;
                categories = data.categories;
                reminders = Array.isArray(data.reminders) ? data.reminders : reminders;
                loans   = Array.isArray(data.loans)   ? data.loans   : [];
                lenders = Array.isArray(data.lenders) ? data.lenders : DEF_LENDERS;
                if (Array.isArray(data.cardTxns)) cardTxns = data.cardTxns;
                if (data.card && typeof data.card === 'object') card = data.card;
                persist();
                renderAll();
                toast(`Importados: ${deposits.length} depósitos, ${expenses.length} gastos`);
            });
        } catch(err){toast('Error al leer archivo','err');}
    };
    reader.onerror = () => toast('No se pudo leer el archivo','err');
    reader.readAsText(file);
    e.target.value = '';
});

// ====== IMAGE HANDLING ======
let pendingImagesData = [];
let pendingScanHash = null;

// Compresión máxima: 1000px lado mayor + calidad JPEG adaptativa hasta ~130 KB.
// Mantiene legible el texto del comprobante mientras minimiza el almacenamiento.
const IMG_MAX_DIM = 1000;        // lado más largo en px
const IMG_TARGET_BYTES = 130000; // objetivo ~130 KB por imagen
const IMG_MIN_QUALITY = 0.45;    // piso de calidad para no perder legibilidad

function dataUrlBytes(dataUrl) {
    const b64 = (dataUrl.split(',')[1] || '');
    return Math.floor(b64.length * 3 / 4);
}

// Cuántas evidencias se están comprimiendo y cuáles se están subiendo:
// la vista previa las pinta como huecos de cristal en cuanto se eligen, sin
// esperar a que estén listas.
let imagenesProcesando = 0;
let imagenesSubiendo = new Set();

// Comprimir con createImageBitmap y toBlob, que descodifican y codifican fuera
// del hilo que pinta. Con FileReader + <img> + toDataURL —el camino de abajo,
// que sigue ahí como respaldo— una foto de 12 MP congelaba la interfaz medio
// segundo, y eso era la mitad de la espera.
async function comprimir(file) {
    if (!self.createImageBitmap || !HTMLCanvasElement.prototype.toBlob) return resizeToThumb(file);
    try {
        const bmp = await createImageBitmap(file);
        const MAX = IMG_MAX_DIM;
        let w = bmp.width, h = bmp.height;
        if (w > h && w > MAX) { h = Math.round(h * MAX / w); w = MAX; }
        else if (h >= w && h > MAX) { w = Math.round(w * MAX / h); h = MAX; }

        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';                 // fondo para PNG con transparencia
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(bmp, 0, 0, w, h);
        if (bmp.close) bmp.close();

        const aBlob = q => new Promise(r => canvas.toBlob(r, 'image/jpeg', q));
        let q = 0.72;
        let blob = await aBlob(q);
        // Tres intentos como mucho: cada pasada vuelve a codificar la imagen
        // entera y el cuarto recorte ya no se nota en pantalla.
        for (let i = 0; i < 3 && blob && blob.size > IMG_TARGET_BYTES && q > IMG_MIN_QUALITY; i++) {
            q = Math.max(IMG_MIN_QUALITY, q - 0.1);
            blob = await aBlob(q);
        }
        if (!blob) return resizeToThumb(file);
        return await new Promise(r => {
            const fr = new FileReader();
            fr.onload = () => r(fr.result);
            fr.onerror = () => r(null);
            fr.readAsDataURL(blob);
        });
    } catch (e) {
        return resizeToThumb(file);
    }
}

function resizeToThumb(file) {
    return new Promise(resolve => {
        const reader = new FileReader();
        reader.onerror = () => resolve(null);
        reader.onload = e => {
            const img = new Image();
            img.onerror = () => resolve(null);
            img.onload = () => {
                const MAX = IMG_MAX_DIM;
                let w = img.width, h = img.height;
                if (w > h && w > MAX) { h = Math.round(h * MAX / w); w = MAX; }
                else if (h >= w && h > MAX) { w = Math.round(w * MAX / h); h = MAX; }
                const canvas = document.createElement('canvas');
                canvas.width = w; canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#fff';            // fondo blanco para PNG con transparencia
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                // Baja la calidad por pasos hasta alcanzar el tamaño objetivo
                let q = 0.72;
                let out = canvas.toDataURL('image/jpeg', q);
                while (dataUrlBytes(out) > IMG_TARGET_BYTES && q > IMG_MIN_QUALITY) {
                    q = Math.max(IMG_MIN_QUALITY, q - 0.08);
                    out = canvas.toDataURL('image/jpeg', q);
                }
                resolve(out);
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

function resetImageUI() {
    pendingScanHash = null;
    pendingImagesData = [];
    // Los contadores de estado también se vacían: si no, un modal cerrado a
    // medias dejaba huecos de cristal fantasma en el siguiente gasto.
    imagenesProcesando = 0;
    imagenesSubiendo.clear();
    const container = document.getElementById('multiImgPreviewContainer');
    const inp = document.getElementById('expenseImage');
    if (container) container.innerHTML = '';
    if (inp) inp.value = '';
}

function renderPendingImages() {
    const container = document.getElementById('multiImgPreviewContainer');
    if (!container) return;
    container.innerHTML = '';

    pendingImagesData.forEach((data, index) => {
        const wrap = document.createElement('div');
        wrap.className = 'evd';

        const img = document.createElement('img');
        img.className = 'evd-img';
        setReceiptImage(img, data, true);
        img.alt = '';
        wrap.appendChild(img);

        if (imagenesSubiendo.has(index)) {
            /* Mientras viaja al servidor, la miniatura se queda bajo una
               lámina de cristal con su aro girando: se ve qué foto es y que
               todavía no está guardada. */
            wrap.classList.add('evd--subiendo');
            wrap.insertAdjacentHTML('beforeend',
                '<span class="evd-velo"><span class="evd-aro"></span></span>');
        } else {
            const rm = document.createElement('button');
            rm.type = 'button';
            rm.className = 'evd-x';
            rm.setAttribute('aria-label', 'Quitar comprobante');
            rm.innerHTML = '<span class="material-symbols-outlined">close</span>';
            rm.onclick = (e) => {
                e.stopPropagation();   // el botón vive dentro de un label
                pendingImagesData.splice(index, 1);
                renderPendingImages();
            };
            wrap.appendChild(rm);
        }

        container.appendChild(wrap);
    });

    /* Un hueco de cristal por cada foto que aún se está comprimiendo. Antes
       no aparecía nada hasta que estaban todas listas y parecía que el toque
       no había hecho nada. */
    for (let n = 0; n < imagenesProcesando; n++) {
        const hueco = document.createElement('div');
        hueco.className = 'evd evd--carga';
        hueco.innerHTML = '<span class="evd-brillo"></span>' +
            '<span class="material-symbols-outlined evd-ic">imagesmode</span>';
        container.appendChild(hueco);
    }
}

document.getElementById('imgUploadBtn').addEventListener('click', (e) => {
    e.stopPropagation(); // Prevent label from double-triggering the file input
    document.getElementById('expenseImage').click();
});
document.getElementById('expenseImage').addEventListener('change', async e => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    e.target.value = '';   // para poder volver a elegir la misma foto

    const rotulo = document.getElementById('imgUploadBtn').querySelector('span:last-child');
    rotulo.textContent = files.length > 1 ? 'Preparando fotos...' : 'Preparando foto...';
    imagenesProcesando += files.length;
    renderPendingImages();

    for (const file of files) {
        const data = await comprimir(file);
        imagenesProcesando = Math.max(0, imagenesProcesando - 1);
        if (data) pendingImagesData.push(data);
        renderPendingImages();   // aparece ésta sin esperar a las demás
    }

    rotulo.textContent = 'Adjuntar fotos';
});

window.openLightbox = function(url) {
    if (!url) return;
    setReceiptImage(document.getElementById('lightboxImg'), url);
    openM('lightboxModal');
    document.querySelector('#lightboxModal .lightbox').scrollTop = 0;
};

// ====== SEARCH ======
(function(){
    const inp = document.getElementById('searchInput');
    const clr = document.getElementById('searchClear');
    const mInp = document.getElementById('mobileSearchInput');
    const mClr = document.getElementById('mobileSearchClear');

    const handleSearch = (val) => {
        searchQuery = val.trim();
        if (clr) clr.style.display = searchQuery ? '' : 'none';
        if (mClr) mClr.style.display = searchQuery ? '' : 'none';
        if (inp && inp.value !== val) inp.value = val;
        if (mInp && mInp.value !== val) mInp.value = val;
        renderDaily();
    };

    if (inp) inp.addEventListener('input', (e) => handleSearch(e.target.value));
    if (mInp) mInp.addEventListener('input', (e) => handleSearch(e.target.value));

    const handleClear = () => { handleSearch(''); };

    if (clr) clr.addEventListener('click', handleClear);
    if (mClr) mClr.addEventListener('click', handleClear);
})();

// ====== BOTTOM NAV ======
const bnavMenu = document.getElementById('bnavMenu');
const bnavSearch = document.getElementById('bnavSearch');
const bnavExpense = document.getElementById('bnavExpense');

if (bnavMenu) bnavMenu.addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    const ov = document.getElementById('sidebarOverlay');
    sb.classList.toggle('open');
    ov.classList.toggle('active');
    document.body.style.overflow = sb.classList.contains('open') ? 'hidden' : '';
});
const sbOverlay = document.getElementById('sidebarOverlay');
if (sbOverlay) sbOverlay.addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('open');
    sbOverlay.classList.remove('active');
    document.body.style.overflow = '';
});
// Hoja de depósito: frecuencia en botones, fechas rápidas y montos rápidos.
(function depositSheet(){
    const typeSel=document.getElementById('depositType'), dateIn=document.getElementById('depositDate'), amt=document.getElementById('depositAmount');
    if(!typeSel||!dateIn||!amt)return;
    const segs=document.querySelectorAll('#depositModal .dep-seg [data-type]'), days=document.querySelectorAll('#depositModal .dep-dates [data-day]');
    const isoOffset=n=>{const d=new Date();d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
    const syncType=()=>segs.forEach(b=>b.setAttribute('aria-checked',String(b.dataset.type===typeSel.value)));
    const dateTxt=document.getElementById('depositDateTxt'), dateChip=document.getElementById('depositDateBtn');
    const syncDate=()=>{
        let quick=false;
        days.forEach(b=>{const on=isoOffset(+b.dataset.day)===dateIn.value;quick=quick||on;b.setAttribute('aria-pressed',String(on));});
        // Fecha elegida en el calendario: se muestra legible en la píldora.
        if(dateTxt){
            if(dateIn.value&&!quick){const d=new Date(dateIn.value+'T12:00:00');dateTxt.textContent=d.toLocaleDateString('es-PE',{weekday:'short',day:'numeric',month:'short'}).replace(/\./g,'');}
            else dateTxt.textContent='Otra fecha';
        }
        if(dateChip)dateChip.classList.toggle('is-on',!!dateIn.value&&!quick);
    };
    segs.forEach(b=>b.addEventListener('click',()=>{typeSel.value=b.dataset.type;syncType();}));
    days.forEach(b=>b.addEventListener('click',()=>{dateIn.value=isoOffset(+b.dataset.day);syncDate();}));
    dateIn.addEventListener('change',syncDate);
    dateIn.addEventListener('input',syncDate);
    // Calendario propio, con el estilo de la app, que se despliega bajo las fechas.
    const cal=document.getElementById('depositCal');
    const calendarOverlay = document.getElementById('depositCalOverlay');
    const depositModal = calendarOverlay.closest('.modal-bg');
    const formSections = depositModal.querySelectorAll('.dep-toolbar, .dep-body, .dep-foot');
    const MESES=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    let view=null;
    const pad=n=>String(n).padStart(2,'0');
    const renderCal=()=>{
        const {y,m}=view, first=(new Date(y,m,1).getDay()+6)%7, total=new Date(y,m+1,0).getDate(), hoy=isoOffset(0);
        let h=`<div class="dep-cal-hd"><button type="button" class="cal-nav" data-nav="-1" aria-label="Mes anterior"><span class="material-symbols-outlined">chevron_left</span></button><span class="cal-title">${MESES[m]} ${y}</span><button type="button" class="cal-nav" data-nav="1" aria-label="Mes siguiente"><span class="material-symbols-outlined">chevron_right</span></button></div><div class="dep-cal-grid">`;
        h+=['L','M','M','J','V','S','D'].map(d=>`<span class="cal-dow">${d}</span>`).join('');
        for(let i=0;i<first;i++)h+='<span></span>';
        for(let d=1;d<=total;d++){
            const iso=`${y}-${pad(m+1)}-${pad(d)}`;
            h+=`<button type="button" class="dep-cal-day${iso===dateIn.value?' is-sel':''}${iso===hoy?' is-today':''}" data-date="${iso}" aria-pressed="${iso===dateIn.value}">${d}</button>`;
        }
        cal.innerHTML=h+'</div>';
    };
    const setCal = (open, returnFocus = false) => {
        if (open === !calendarOverlay.inert) return;
        if (open) {
            const base = dateIn.value ? new Date(dateIn.value + 'T12:00:00') : new Date();
            view = { y: base.getFullYear(), m: base.getMonth() };
            renderCal();
        }
        calendarOverlay.inert = !open;
        calendarOverlay.classList.toggle('is-open', open);
        formSections.forEach(section => { section.inert = open; });
        dateChip.setAttribute('aria-expanded', String(open));
        dateChip.classList.toggle('is-open', open);
        if (open) (cal.querySelector('.is-sel') || cal.querySelector('button'))?.focus({ preventScroll:true });
        else if (returnFocus) dateChip.focus({ preventScroll:true });
    };
    dateChip.addEventListener('click', () => setCal(true));
    calendarOverlay.addEventListener('click', event => {
        if (event.target === calendarOverlay) setCal(false, true);
    });
    calendarOverlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            setCal(false, true);
        }
    });
    cal?.addEventListener('click',e=>{
        const nav=e.target.closest('[data-nav]');
        if(nav){const d=new Date(view.y,view.m+(+nav.dataset.nav),1);view={y:d.getFullYear(),m:d.getMonth()};renderCal();cal.querySelector('[data-nav="' + nav.dataset.nav + '"]')?.focus({ preventScroll:true });return;}
        const day=e.target.closest('[data-date]');
        if(day){dateIn.value=day.dataset.date;syncDate();setCal(false,true);}
    });
    days.forEach(b=>b.addEventListener('click',()=>setCal(false)));
    // El botón muestra el monto a guardar y se apaga mientras no hay monto.
    const saveLbl=document.getElementById('depositSaveLbl'), saveBtn=document.getElementById('saveDeposit');
    const syncSave=()=>{
        const v=parseMoney(amt.value);
        const ok=Number.isFinite(v)&&v>0;
        if(saveLbl)saveLbl.textContent=ok?`Guardar ${money(v)}`:'Guardar depósito';
        if(saveBtn)saveBtn.classList.toggle('is-empty',!ok);
    };
    amt.addEventListener('input',syncSave);
    document.querySelectorAll('#depositModal [data-add]').forEach(b=>b.addEventListener('click',()=>{
        const cur=parseMoney(amt.value);amt.value=formatMoneyInput((Number.isFinite(cur)?cur:0)+(+b.dataset.add));syncSave();
    }));
    // Cada vez que se abre (nuevo o editar), los botones reflejan los valores cargados.
    new MutationObserver(() => {
        setCal(false);
        if (depositModal.classList.contains('active')) { syncType(); syncDate(); syncSave(); }
    }).observe(depositModal, { attributes:true, attributeFilter:['class'] });
})();
if (bnavExpense) bnavExpense.addEventListener('click', () => document.getElementById('openExpenseModal').click());
if (bnavSearch) bnavSearch.addEventListener('click', () => {
    openM('searchModal');
    setTimeout(() => {
        const inp = document.getElementById('mobileSearchInput');
        if (inp) inp.focus();
    }, 100);
});

// ====== LOANS ======
function renderLoans() {
    const totalLoaned   = loans.reduce((s,l) => s + +l.amount, 0);
    const totalDevolved = loans.reduce((s,l) => s + (l.devolutions||[]).reduce((ds,d) => ds + +d.amount, 0), 0);
    const totalDebt     = Math.max(0, totalLoaned - totalDevolved);

    // Toolbar button text
    const loansBtnText = document.getElementById('loansBtnText');
    if (loansBtnText) {
        if (totalDebt > 0)        loansBtnText.textContent = `Préstamos  ${money(totalDebt)}`;
        else if (totalLoaned > 0) loansBtnText.textContent = 'Préstamos ✓';
        else                      loansBtnText.textContent = 'Préstamos';
    }
    // Bottom nav badge
    const bnavBadge = document.getElementById('bnavLoansBadge');
    if (bnavBadge) {
        bnavBadge.textContent = 'Préstamos';
        const button=bnavBadge.closest('button');
        button.classList.toggle('has-debt',totalDebt>0);
        button.setAttribute('aria-label',totalDebt>0?`Préstamos: ${money(totalDebt)} pendiente`:'Préstamos');
    }

    const body = document.getElementById('loansModalBody');
    if (!body) return;

    if (loans.length === 0) {
        body.innerHTML = `<div style="text-align:center;padding:48px 20px 36px;">
            <span class="material-symbols-outlined" style="font-size:52px;opacity:0.15;display:block;margin-bottom:14px;color:var(--ink-black);">account_balance_wallet</span>
            <p style="font-weight:700;font-size:15px;color:var(--ink-black);margin-bottom:6px;">Sin préstamos registrados</p>
            <p style="font-size:12px;color:var(--slate-gray);">Toca "Nuevo Préstamo" cuando alguien te preste dinero.</p>
        </div>`;
        return;
    }

    const pct     = totalLoaned > 0 ? Math.min(totalDevolved / totalLoaned * 100, 100) : 0;
    const settled = totalDebt === 0;
    let html = '';

    // ── Summary 3-chip strip ──
    html += `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px;">
        <div class="loan-chip" style="--i:0;text-align:center;padding:12px 6px;background:var(--canvas-cream);border-radius:var(--radius-lg);border:1px solid rgba(20,20,19,0.06);">
            <div style="font-size:14px;font-weight:900;color:var(--ink-black);letter-spacing:-0.02em;">${money(totalLoaned)}</div>
            <div style="font-size:9px;color:var(--slate-gray);text-transform:uppercase;letter-spacing:0.07em;margin-top:3px;font-weight:700;">Prestado</div>
        </div>
        <div class="loan-chip" style="--i:1;text-align:center;padding:12px 6px;background:var(--canvas-cream);border-radius:var(--radius-lg);border:1px solid rgba(20,20,19,0.06);">
            <div style="font-size:14px;font-weight:900;color:#16a34a;letter-spacing:-0.02em;">${money(totalDevolved)}</div>
            <div style="font-size:9px;color:var(--slate-gray);text-transform:uppercase;letter-spacing:0.07em;margin-top:3px;font-weight:700;">Devuelto</div>
        </div>
        <div class="loan-chip" style="--i:2;text-align:center;padding:12px 6px;background:${settled?'#f0fdf4':'#fef2f2'};border-radius:var(--radius-lg);border:1px solid ${settled?'#bbf7d0':'#fecaca'};">
            <div style="font-size:14px;font-weight:900;color:${settled?'#16a34a':'#dc2626'};letter-spacing:-0.02em;">${settled?'¡OK!':money(totalDebt)}</div>
            <div style="font-size:9px;color:var(--slate-gray);text-transform:uppercase;letter-spacing:0.07em;margin-top:3px;font-weight:700;">Pendiente</div>
        </div>
    </div>`;

    // ── Overall progress bar ──
    html += `<div style="height:3px;background:rgba(20,20,19,0.06);border-radius:2px;margin-bottom:20px;overflow:hidden;">
        <div style="height:100%;width:${pct.toFixed(1)}%;background:linear-gradient(90deg,#16a34a,#4ade80);border-radius:2px;transition:width 0.6s ease;"></div>
    </div>`;

    // ── Group by person (preserving newest-first order within each group) ──
    const personOrder = [];
    const personGroups = {};
    [...loans].sort((a,b) => d2(b.date) - d2(a.date)).forEach(l => {
        if (!personGroups[l.person]) { personGroups[l.person] = []; personOrder.push(l.person); }
        personGroups[l.person].push(l);
    });

    personOrder.forEach((person, personIdx) => {
        const pLoans    = personGroups[person];
        const pLoaned   = pLoans.reduce((s,l) => s + +l.amount, 0);
        const pDevolved = pLoans.reduce((s,l) => s + (l.devolutions||[]).reduce((ds,d) => ds + +d.amount, 0), 0);
        const pDebt     = Math.max(0, pLoaned - pDevolved);
        const pSettled  = pDebt === 0;
        const pPct      = pLoaned > 0 ? Math.min(pDevolved / pLoaned * 100, 100) : 0;

        // ── Person group header ──
        html += `<div class="loan-group" style="--i:${personIdx};border:1px solid ${pSettled?'rgba(22,163,74,0.2)':'rgba(220,38,38,0.12)'};border-radius:var(--radius-lg);overflow:hidden;margin-bottom:14px;">
            <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:${pSettled?'rgba(22,163,74,0.04)':'rgba(220,38,38,0.03)'};">
                <div style="display:flex;align-items:center;gap:8px;">
                    <div style="width:32px;height:32px;border-radius:50%;background:${pSettled?'#dcfce7':'#fef2f2'};border:1.5px solid ${pSettled?'#bbf7d0':'#fecaca'};display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:900;color:${pSettled?'#16a34a':'#dc2626'};flex-shrink:0;">${esc(person.charAt(0).toUpperCase())}</div>
                    <div>
                        <div style="font-size:14px;font-weight:800;color:var(--ink-black);">${esc(person)}</div>
                        <div style="font-size:10px;color:var(--slate-gray);">${pLoans.length} préstamo${pLoans.length>1?'s':''}</div>
                    </div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:16px;font-weight:900;letter-spacing:-0.03em;color:${pSettled?'#16a34a':'#dc2626'};">${pSettled?'✓ Saldado':money(pDebt)}</div>
                    <div style="font-size:10px;color:var(--slate-gray);">de ${money(pLoaned)}</div>
                </div>
            </div>
            ${!pSettled?`<div style="padding:0 14px 6px;background:${pSettled?'rgba(22,163,74,0.04)':'rgba(220,38,38,0.03)'};"><div style="height:3px;background:rgba(20,20,19,0.06);border-radius:2px;overflow:hidden;"><div style="height:100%;width:${pPct.toFixed(1)}%;background:linear-gradient(90deg,#16a34a,#4ade80);border-radius:2px;transition:width 0.6s;"></div></div></div>`:''}
            ${!pSettled?`<div style="padding:6px 14px 10px;background:${pSettled?'rgba(22,163,74,0.04)':'rgba(220,38,38,0.03)'};">
                <button onclick="openAddDevolution(${escJs(person)})" style="width:100%;background:#f0fdf4;color:#16a34a;border:1px solid #bbf7d0;border-radius:var(--radius-md);padding:8px 10px;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;transition:background 0.15s;"><span class="material-symbols-outlined" style="font-size:15px;">payments</span>Registrar devolución de ${esc(person)}</button>
            </div>`:''}

            <div style="border-top:1px solid rgba(20,20,19,0.06);">`;

        // ── Roadmap: línea de tiempo cronológica (préstamos + devoluciones) ──
        const events = [];
        pLoans.forEach(l => {
            events.push({ t:'loan', date:l.date, amount:+l.amount, desc:l.description||'', id:l.id });
            (l.devolutions||[]).forEach(d => events.push({ t:'dev', date:d.date, amount:+d.amount, desc:d.description||'', loanId:l.id, devId:d.id }));
        });
        events.sort((a,b) => (d2(a.date) - d2(b.date)) || (a.t==='loan'?-1:1)); // antiguo → reciente
        let running = 0;
        html += `<div class="loan-tl">`;
        events.forEach((ev, i) => {
            const isLoan = ev.t === 'loan';
            running = Math.max(0, running + (isLoan ? ev.amount : -ev.amount));
            const acts = isLoan
                ? `<button class="loan-tl-act" onclick="editLoan(${escJs(ev.id)})" title="Editar"><span class="material-symbols-outlined">edit</span></button><button class="loan-tl-act loan-tl-act--del" onclick="deleteLoan(${escJs(ev.id)})" title="Eliminar"><span class="material-symbols-outlined">delete</span></button>`
                : `<button class="loan-tl-act loan-tl-act--del" onclick="deleteDevolution(${escJs(ev.loanId)},${escJs(ev.devId)})" title="Eliminar devolución"><span class="material-symbols-outlined">close</span></button>`;
            html += `<div class="loan-tl-item${i===events.length-1?' is-last':''}" data-rec="${esc(isLoan?ev.id:ev.devId)}">
                <div class="loan-tl-dot loan-tl-dot--${isLoan?'in':'out'}"><span class="material-symbols-outlined">${isLoan?'south_west':'check'}</span></div>
                <div class="loan-tl-content">
                    <div class="loan-tl-top">
                        <span class="loan-tl-label">${isLoan?'Prestado':'Devuelto'}</span>
                        <span class="loan-tl-amt loan-tl-amt--${isLoan?'in':'out'}">${isLoan?'+':'−'}${money(ev.amount)}</span>
                    </div>
                    <div class="loan-tl-meta">${fmtDate(ev.date)}${ev.desc?' · '+esc(ev.desc):''}</div>
                    <div class="loan-tl-bottom">
                        <span class="loan-tl-bal">Debe ${money(running)}</span>
                        <span class="loan-tl-actions">${acts}</span>
                    </div>
                </div>
            </div>`;
        });
        html += `</div>`;

        html += `</div></div>`;
    });

    body.innerHTML = html;
}

function populateLenderSelect() {
    const sel = document.getElementById('loanPerson');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '';
    lenders.forEach(l => {
        const o = document.createElement('option');
        o.value = l; o.textContent = l;
        sel.appendChild(o);
    });
    if (prev && lenders.includes(prev)) sel.value = prev;
}

function renderLendersModal() {
    const body = document.getElementById('lendersModalBody');
    if (!body) return;
    body.innerHTML = `
        <div style="padding-bottom:16px;">
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
                ${lenders.length === 0
                    ? `<p style="font-size:12px;color:var(--slate-gray);padding:8px 0;">Sin prestadores aún.</p>`
                    : lenders.map((name,i) => `
                        <div style="display:inline-flex;align-items:center;gap:3px;background:var(--canvas-cream);border:1px solid rgba(20,20,19,0.09);border-radius:999px;padding:4px 8px 4px 12px;font-size:12px;font-weight:600;color:var(--ink-black);">
                            ${esc(name)}
                            <button onclick="deleteLender(${i})" style="background:none;border:none;cursor:pointer;color:rgba(20,20,19,0.3);padding:0;margin-left:2px;display:flex;line-height:1;" title="Eliminar">
                                <span class="material-symbols-outlined" style="font-size:13px;">close</span>
                            </button>
                        </div>`).join('')
                }
            </div>
            <div style="display:flex;gap:8px;">
                <input type="text" id="newLenderInput" class="mi" placeholder="Nuevo prestador..." style="flex:1;margin:0;" onkeydown="if(event.key==='Enter')addLender()">
                <button onclick="addLender()" style="background:var(--ink-black);color:var(--canvas-cream);border:none;border-radius:var(--radius-md);padding:0 14px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;">Agregar</button>
            </div>
        </div>`;
}

window.addLender = requireAuth(function() {
    const inp  = document.getElementById('newLenderInput');
    const name = inp ? inp.value.trim() : '';
    if (!name) { toast('Escribe un nombre', 'err'); return; }
    if (lenders.map(l=>l.toLowerCase()).includes(name.toLowerCase())) { toast('Ya existe', 'err'); return; }
    lenders.push(name);
    persist();
    populateLenderSelect();
    renderLendersModal();
    toast(`"${name}" agregado como prestador`);
});

window.deleteLender = requireAuth(function(idx) {
    const name  = lenders[idx];
    const inUse = loans.some(l => l.person === name);
    const doIt  = () => {
        lenders.splice(idx, 1);
        persist();
        populateLenderSelect();
        renderLendersModal();
        toast(`Prestador "${name}" eliminado`);
    };
    if (inUse) confirm_('¿Eliminar este prestador?', `“${name}” tiene préstamos registrados. Se conservarán en la lista.`, doIt);
    else doIt();
});

let currentDevLoanId = null;

window.openAddDevolution = requireAuth(function(person) {
    // Find loans for this person sorted oldest-first; attach to oldest with remaining balance
    const pLoans  = loans.filter(l => l.person === person);
    const pLoaned = pLoans.reduce((s,l) => s + +l.amount, 0);
    const pDev    = pLoans.reduce((s,l) => s + (l.devolutions||[]).reduce((ds,d) => ds + +d.amount, 0), 0);
    const remaining = Math.max(0, pLoaned - pDev);

    const sorted = [...pLoans].sort((a,b) => d2(a.date) - d2(b.date));
    const target = sorted.find(l => {
        const ld = (l.devolutions||[]).reduce((s,d) => s + +d.amount, 0);
        return +l.amount > ld;
    }) || sorted[sorted.length - 1];
    if (!target) return;

    currentDevLoanId = target.id;
    const info = document.getElementById('devLoanInfo');
    if (info) info.innerHTML = `<span style="font-weight:400;color:var(--slate-gray);font-size:11px;">Devolución a</span> <strong>${esc(person)}</strong> &nbsp;·&nbsp; <span style="color:#dc2626;font-weight:700;">Total pendiente: ${money(remaining)}</span>`;
    document.getElementById('devDate').value   = today();
    document.getElementById('devAmount').value = '';
    document.getElementById('devDesc').value   = '';
    openM('devolutionModal');
    setTimeout(() => document.getElementById('devAmount').focus(), 120);
});

if (document.getElementById('saveDevolution')) {
    document.getElementById('saveDevolution').addEventListener('click', () => {
        const date        = document.getElementById('devDate').value;
        const amount      = parseFloat(document.getElementById('devAmount').value);
        const description = document.getElementById('devDesc').value.trim();
        if (!date || isNaN(amount) || amount <= 0) { toast('Completa correctamente', 'err'); return; }
        const loan = loans.find(l => l.id === currentDevLoanId);
        if (!loan) return;
        if (!loan.devolutions) loan.devolutions = [];
        loan.devolutions.push({ id: uid(), date, amount, description });
        persist();
        closeM('devolutionModal');
        renderLoans();
        toast(`Devolución de ${money(amount)} registrada`);
    });
}

window.deleteDevolution = requireAuth(function(loanId, devId) {
    const loan = loans.find(l => l.id === loanId);
    if (!loan || !loan.devolutions) return;
    const dev = loan.devolutions.find(d => d.id === devId);
    if (!dev) return;
    confirm_('¿Eliminar esta devolución?', 'La deuda volverá a subir por ese monto.', () => {
        loan.devolutions = loan.devolutions.filter(d => d.id !== devId);
        persist();
        renderLoans();
        toast('Devolución eliminada');
    }, { rec: devId, item: { icon: symbolIcon('payments'), name: loan.person, sub: confirmDate(dev.date), amount: money(dev.amount) } });
});

if (document.getElementById('addLoanBtn')) {
    document.getElementById('addLoanBtn').addEventListener('click', requireAuth(() => {
        editLoanId = null;
        const t = document.getElementById('loanModalTitle'); if(t) t.textContent = 'Registrar Préstamo';
        document.getElementById('loanDate').value   = today();
        document.getElementById('loanAmount').value = '';
        document.getElementById('loanDesc').value   = '';
        populateLenderSelect();
        openM('loanModal');
        setTimeout(() => document.getElementById('loanAmount').focus(), 120);
    }));
}
if (document.getElementById('saveLoan')) {
    document.getElementById('saveLoan').addEventListener('click', () => {
        const date        = document.getElementById('loanDate').value;
        const person      = document.getElementById('loanPerson').value.trim();
        const amount      = parseMoney(document.getElementById('loanAmount').value);
        const description = document.getElementById('loanDesc').value.trim();
        if (!date || !person || isNaN(amount) || amount <= 0) { toast('Completa correctamente', 'err'); return; }
        if (editLoanId) {
            const loan = loans.find(l => l.id === editLoanId);
            if (loan) { loan.date=date; loan.person=person; loan.amount=amount; loan.description=description; }
            editLoanId = null;
            persist(); closeM('loanModal'); renderLoans();
            toast('Préstamo actualizado');
        } else {
            loans.push({ id: uid(), date, person, amount, description, devolutions: [] });
            persist(); closeM('loanModal'); renderLoans();
            toast(`Préstamo de ${money(amount)} registrado`);
        }
    });
}
if (document.getElementById('openLoansModal')) {
    document.getElementById('openLoansModal').addEventListener('click', () => openM('loansModal'));
}
if (document.getElementById('openLendersModal')) {
    document.getElementById('openLendersModal').addEventListener('click', () => {
        renderLendersModal();
        openM('lendersModal');
    });
}

// ====== INIT ======
renderAll();
initFirebase();

// Handle PWA shortcuts (?open=deposit|expense)
const _urlParams = new URLSearchParams(window.location.search);
const _openAction = _urlParams.get('open');
if (_openAction === 'deposit') setTimeout(() => document.getElementById('openDepositModal').click(), 400);
if (_openAction === 'expense') setTimeout(() => document.getElementById('openExpenseModal').click(), 400);

// Setup Login/Logout buttons
if (document.getElementById('loginBtn')) {
    document.getElementById('loginBtn').addEventListener('click', () => {
        document.getElementById('sidebar').classList.remove('open');
        const overlay = document.getElementById('sidebarOverlay');
        if(overlay) overlay.classList.remove('active');
        document.body.style.overflow = '';
        document.getElementById('loginEmail').value = '';
        const pw = document.getElementById('loginPassword');
        pw.value = '';
        pw.type = 'password';
        const icon = document.getElementById('togglePasswordIcon');
        if(icon) icon.textContent = 'visibility_off';
        openM('loginModal');
    });
}
if (document.getElementById('togglePasswordBtn')) {
    document.getElementById('togglePasswordBtn').addEventListener('click', () => {
        const input = document.getElementById('loginPassword');
        const icon = document.getElementById('togglePasswordIcon');
        if (input.type === 'password') {
            input.type = 'text';
            icon.textContent = 'visibility';
        } else {
            input.type = 'password';
            icon.textContent = 'visibility_off';
        }
    });
}
if (document.getElementById('logoutBtn')) {
    document.getElementById('logoutBtn').addEventListener('click', () => {
        if (auth) auth.signOut();
    });
}

// ====== DARK MODE TOGGLE ======
(function(){
    const btn = document.getElementById('themeToggleBtn');
    const icon = document.getElementById('themeIcon');
    const root = document.documentElement;
    // Restore saved preference
    const saved = localStorage.getItem('ct_theme') || 'light';
    if (saved === 'dark') {
        root.setAttribute('data-theme', 'dark');
        if (icon) icon.textContent = 'light_mode';
    }
    if (btn) {
        btn.addEventListener('click', () => {
            const isDark = root.getAttribute('data-theme') === 'dark';
            if (isDark) {
                root.removeAttribute('data-theme');
                localStorage.setItem('ct_theme', 'light');
                if (icon) icon.textContent = 'dark_mode';
                btn.title = 'Modo Oscuro';
            } else {
                root.setAttribute('data-theme', 'dark');
                localStorage.setItem('ct_theme', 'dark');
                if (icon) icon.textContent = 'light_mode';
                btn.title = 'Modo Claro';
            }
            // Re-render line chart so grid colors update
            setTimeout(() => renderLineChart(), 50);
        });
    }
})();
