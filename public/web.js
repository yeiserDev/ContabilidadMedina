/* Portada de la computadora (web.css). No guarda datos ni repite lógica: refleja nodos que ya
   existen y pulsa los botones de siempre (los data-go los conecta mobile-shell.js). */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const root = document.documentElement, wide = window.matchMedia('(min-width: 769px)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

    /** Copia lo que otro nodo muestre, ahora y cada vez que cambie. */
    function mirror(from, paint) {
        if (!from) return;
        paint();
        new MutationObserver(paint).observe(from, { childList: true, subtree: true, characterData: true });
    }
    const copy = (from, to) => mirror($(from), () => { $(to).textContent = $(from).textContent.trim(); });
    copy('mcardCycle', 'webCycle');
    copy('mobileCreditName', 'webCardName');
    copy('mobileCreditDebt', 'webCardDebt');
    copy('currentBalance', 'webMiniBal');
    const logo = document.querySelector('.mwallet-credit-icon');
    mirror(logo, () => { $('webCardIcon').innerHTML = logo.innerHTML; $('webCardIcon').classList.toggle('has-logo', logo.classList.contains('has-logo')); });

    /* ---------- Columnas ----------
       Con pantalla ancha hay tres: los gastos van al centro y los gráficos a la derecha. Se mueven los
       mismos nodos (no hay copias) y en el celular cada uno vuelve a su sitio. */
    const three = window.matchMedia('(min-width: 1280px)'), two = window.matchMedia('(min-width: 901px)');
    const left = $('webLeft'), right = $('webRight');
    const pieces = [$('chartsSection'), document.querySelector('.sidebar-right'), document.querySelector('.sidebar-right .gauge-card')].map(node => {
        const home = document.createComment('');
        node.before(home);
        return { node, home };
    });
    function arrange() {
        const [charts, aside, gauge] = pieces;
        const place = (piece, column) => (column ? column.append(piece.node) : piece.home.after(piece.node));
        place(charts, !wide.matches ? null : three.matches || !two.matches ? right : left);
        place(aside, !wide.matches ? null : two.matches ? left : right);
        place(gauge, three.matches ? right : null);
    }
    [wide, two, three].forEach(query => query.addEventListener('change', arrange));
    arrange();
    // Cada lado se queda a la vista al bajar; si es más alto que la pantalla, se detiene en su final.
    const sizes = new ResizeObserver(entries => entries.forEach(({ target }) => target.style.setProperty('--side-h', `${target.offsetHeight}px`)));
    sizes.observe(left);
    sizes.observe(right);

    /* ---------- Saludo ---------- */
    const names = user => (user?.displayName || '').trim().split(/\s+/)[0] || '';
    function greet() {
        const user = typeof currentUser === 'undefined' ? null : currentUser, name = names(user), signed = user && !user.isAnonymous;
        $('webHello').textContent = name ? `Hola, ${name}` : 'Hola, te damos la bienvenida';
        $('webInitial').textContent = (name || 'M')[0].toUpperCase();
        $('webAccount').textContent = user?.displayName || 'Conta Medina';
        const session = $('webSession');
        session.lastElementChild.textContent = signed ? 'Cerrar sesión' : 'Iniciar sesión';
        session.firstElementChild.textContent = signed ? 'logout' : 'lock_open';
    }
    $('webSession').addEventListener('click', () => {
        const signed = typeof currentUser !== 'undefined' && currentUser && !currentUser.isAnonymous;
        $(signed ? 'logoutBtn' : 'loginBtn').click();
    });
    // updateAuthUI (app.js) escribe el nombre en el panel cada vez que cambia la sesión.
    new MutationObserver(greet).observe($('userProfile'), { attributes: true, childList: true, subtree: true, characterData: true });
    greet();

    function tick() {
        const now = new Date(), day = now.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
        $('webNow').textContent = `${day[0].toUpperCase()}${day.slice(1)}, ${now.toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
    }
    tick();
    setInterval(tick, 10_000);

    function paintToday() {
        const date = today(), rows = expenses.filter(e => e.date === date), total = rows.reduce((sum, e) => sum + (+e.amount || 0), 0);
        const amount = document.createElement('b');
        amount.className = 'web-money';
        amount.textContent = money(total);
        $('webToday').replaceChildren(...(rows.length ? ['Hoy gastaste ', amount, ` en ${rows.length} ${rows.length === 1 ? 'movimiento' : 'movimientos'}.`] : ['Hoy todavía no registras gastos.']));
    }
    // renderDaily rehace la lista con cada cambio de datos.
    mirror($('dailyView'), paintToday);

    /* ---------- Menú del perfil ---------- */
    const user = $('webUser'), menu = $('webMenu');
    function toggleMenu(open) {
        if (menu.hidden === !open) return;
        menu.hidden = !open;
        user.setAttribute('aria-expanded', String(open));
    }
    user.addEventListener('click', () => toggleMenu(menu.hidden));
    menu.addEventListener('click', e => { if (e.target.closest('button')) toggleMenu(false); });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.web-user')) toggleMenu(false); });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || menu.hidden) return;
        toggleMenu(false);
        user.focus();
    });
    document.querySelector('.web-user').addEventListener('focusout', e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) toggleMenu(false); });

    /* ---------- Secciones ---------- */
    const setMode = mode => document.querySelector(`#acctSwitch [data-mode="${mode}"]`).click();
    const isCard = () => document.body.classList.contains('card-mode');
    let opener = null;
    const go = {
        home: () => window.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }),
        moves: () => jump('webMoves'),
        charts: () => jump('chartsSection'),
        resumen: button => {
            opener = button.closest('.web-menu') ? user : button;
            $('sidebarToggle').click();
            $('sidebarClose').focus({ preventScroll: true });
        },
    };
    function jump(id) {
        if (isCard()) setMode('cuenta');
        $(id).scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
    }
    document.querySelectorAll('[data-web]').forEach(b => b.addEventListener('click', () => go[b.dataset.web](b)));
    // El resumen es una ventana lateral: al cerrarla, el foco vuelve a donde estaba.
    new MutationObserver(() => {
        if (!$('sidebar').classList.contains('open') && opener) { opener.focus({ preventScroll: true }); opener = null; }
    }).observe($('sidebar'), { attributes: true, attributeFilter: ['class'] });

    const products = document.querySelectorAll('[data-product]');
    products.forEach(b => b.addEventListener('click', () => setMode(b.dataset.product)));
    const paintMode = () => products.forEach(b => b.setAttribute('aria-pressed', String((b.dataset.product === 'tarjeta') === isCard())));
    new MutationObserver(paintMode).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    paintMode();

    // Mismo ajuste que el ojo del celular (mobile-shell.js).
    const eye = $('webEye'), phoneEye = $('mcardEye');
    eye.addEventListener('click', () => phoneEye.click());
    mirror(phoneEye, () => {
        eye.setAttribute('aria-label', phoneEye.getAttribute('aria-label'));
        eye.firstElementChild.textContent = phoneEye.querySelector('.material-symbols-outlined').textContent;
    });

    const tabs = $('webTabs');
    tabs.addEventListener('click', e => {
        const tab = e.target.closest('[data-only]');
        if (!tab) return;
        tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === tab)));
        $('dailyView').dataset.only = tab.dataset.only;
        if (!calm.matches) $('dailyView').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    });

    /* ---------- Acciones ---------- */
    // Las ventanas nacen (y se guardan) hacia el lugar donde se hizo clic.
    document.addEventListener('pointerdown', e => {
        if (!wide.matches || document.querySelector('.modal-bg.active')) return;
        root.style.setProperty('--from-x', `${Math.round((e.clientX - innerWidth / 2) * .22)}px`);
        root.style.setProperty('--from-y', `${Math.round((e.clientY - innerHeight / 2) * .22)}px`);
    }, true);

    // Lo recién guardado, editado o sincronizado se resalta en la lista. Si se guardó desde una
    // ventana, espera a que se cierre y baja hasta la fila.
    const stamp = r => [r.date, r.amount, r.description, r.category, r.wallet, r.type].join('|');
    let known = null, fresh = new Map();
    function track() {
        const now = new Map([...expenses, ...deposits].map(r => [String(r.id), stamp(r)]));
        const changed = known?.size ? [...now].filter(([id, mark]) => known.get(id) !== mark).map(([id]) => id) : [];
        const bulk = changed.length > 3;   // una carga o una copia restaurada, no una acción
        if (!bulk) changed.forEach(id => fresh.set(id, { added: !known.has(id), saved: document.body.classList.contains('modal-open') }));
        known = now;
        if (!document.body.classList.contains('modal-open')) reveal();
    }
    function reveal() {
        const items = fresh;
        fresh = new Map();
        if (!wide.matches) return;
        items.forEach(({ added, saved }, id) => {
            const row = document.querySelector(`#dailyView [data-rec="${CSS.escape(id)}"]`);
            if (!row?.offsetHeight) return;
            const box = row.getBoundingClientRect();
            if (saved && (box.top < 90 || box.bottom > innerHeight - 20)) row.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
            row.classList.add(added ? 'web-added' : 'web-edited');
            setTimeout(() => row.classList.remove('web-added', 'web-edited'), 2600);
        });
    }
    mirror($('dailyView'), track);
    new MutationObserver(() => { if (fresh.size && !document.body.classList.contains('modal-open')) reveal(); })
        .observe(document.body, { attributes: true, attributeFilter: ['class'] });

    /* ---------- Al bajar ---------- */
    const mini = $('webMini');
    new IntersectionObserver(([entry]) => {
        const away = wide.matches && !entry.isIntersecting && entry.boundingClientRect.top < 0;
        root.classList.toggle('web-down', away);
        mini.inert = !away;
    }, { rootMargin: '-72px 0px 0px' }).observe(document.querySelector('.web-prods'));

    const links = [...document.querySelectorAll('.web-nav [data-web]')];
    let queued = false;
    function spy() {
        queued = false;
        if (!wide.matches) return;
        const above = id => { const box = $(id).getBoundingClientRect(); return box.height && box.top < innerHeight * .4; };
        const end = scrollY > 0 && innerHeight + scrollY >= root.scrollHeight - 4;
        const now = above('webMoves') || (end && !isCard()) ? 'moves' : !three.matches && !two.matches && above('chartsSection') ? 'charts' : 'home';
        links.forEach(b => (b.dataset.web === now ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    }
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(spy); } }, { passive: true });

    /* Lo que está más abajo entra cuando se llega a él. Sin animación, nada se oculta. */
    if (!calm.matches && wide.matches) {
        const seen = new IntersectionObserver(entries => entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.replace('web-wait', 'web-rise');
            seen.unobserve(entry.target);
        }), { rootMargin: '0px 0px -40px' });
        document.querySelectorAll('.charts-section > .chart-card, .web-side .sr-block').forEach(box => { box.classList.add('web-wait'); seen.observe(box); });
    }
})();
