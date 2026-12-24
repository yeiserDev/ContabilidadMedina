/* Receipt capture with stable layout, cancellable reading and preserved evidence. */
(() => {
    'use strict';
    const get = id => document.getElementById(id);
    const paths = {
        scan: '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3M7 9h10M7 12h10M7 15h6"/>',
        camera: '<path d="M4 7h4l1.5-2h5L16 7h4v12H4z"/><circle cx="12" cy="13" r="3"/>',
        image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/>',
        close: '<path d="m7 7 10 10M17 7 7 17"/>',
        check: '<path d="m5 12 4.5 4.5L19 7"/>',
        alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/>',
    };
    const icon = name => `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">${paths[name]}</svg>`;
    const modal = document.createElement('div');
    modal.id = 'scanModal';modal.className = 'modal-bg';
    modal.innerHTML = `<section class="modal scan-sheet" role="dialog" aria-modal="true" aria-labelledby="scanTitle" data-stage="empty">
        <div class="scan-hero">
            <div class="scan-handle" aria-hidden="true"></div>
            <header class="scan-header"><div><h2 id="scanTitle">Escanear gasto</h2><p>Boletas, facturas y transferencias</p></div><button type="button" id="scanClose" class="scan-close" aria-label="Cerrar escáner">${icon('close')}</button></header>
            <div class="scan-visual">
                <span class="scan-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                <span class="scan-paper" aria-hidden="true"><i></i><b></b><b></b><b></b><em></em></span>
                <img id="scanPreview" alt="Comprobante seleccionado" hidden>
                <span class="scan-beam" aria-hidden="true"></span>
                <button type="button" id="scanPickArea" class="scan-pick-area" aria-label="Elegir una imagen del comprobante"></button>
            </div>
            <p class="scan-tip">Que se vean el importe y la fecha</p>
            <div class="scan-done"><span class="scan-done-ic" aria-hidden="true">${icon('check')}</span><strong id="scanDoneTitle"></strong><div class="scan-done-amt" id="scanDoneAmount"></div></div>
        </div>
        <div class="scan-content">
            <div class="scan-card scan-actions"><button type="button" id="scanCamera" class="is-main"><i>${icon('camera')}</i>Tomar foto</button><button type="button" id="scanGallery"><i>${icon('image')}</i>Elegir imagen</button></div>
            <input id="scanCameraInput" type="file" accept="image/*" capture="environment" hidden>
            <input id="scanGalleryInput" type="file" accept="image/*" hidden>
            <div class="scan-card scan-feedback" hidden role="status" aria-live="polite" aria-atomic="true"><span class="scan-feedback-icon" aria-hidden="true">${icon('scan')}</span><div><strong id="scanStageTitle"></strong><p id="scanStatus"></p><small id="scanReference" hidden></small></div></div>
            <dl class="scan-card scan-result" id="scanResult"></dl>
            <label class="scan-card scan-auto"><span>Guardar automáticamente<small>Solo si todos los datos están completos</small></span><input id="scanAuto" type="checkbox" role="switch" checked></label>
        </div>
        <footer class="scan-footer"><button type="button" id="scanEdit" class="scan-primary" hidden>Ver gasto</button><button type="button" id="scanRead" class="scan-primary"></button><button type="button" id="scanManual" class="scan-second" hidden>Completar a mano con esta foto</button><button type="button" id="scanAgain" class="scan-second" hidden>Escanear otro</button></footer>
        <div class="scan-processing" aria-hidden="true" inert>
            <div class="scan-processing-paper" aria-hidden="true"><img id="scanProcessingPhoto" alt=""><span class="scan-beam"></span></div>
            <div class="scan-processing-copy" role="status" aria-live="polite" aria-atomic="true"><h3 id="scanProcessingTitle"></h3><p id="scanProcessingStatus"></p></div>
            <ol class="scan-steps" aria-hidden="true"><li>Preparar la foto</li><li>Leer los datos</li><li id="scanLastStep"></li></ol>
            <button type="button" id="scanProcessingCancel" class="scan-processing-cancel">Cancelar lectura</button>
        </div>
    </section>`;
    document.body.appendChild(modal);
    const sheet = modal.querySelector('.scan-sheet');
    let image = null, hash = null, savedId = null, busy = false, previewUrl = null;
    let epoch = 0, controller = null, deadline = 0, readingNotice = 0;
    const stageTitles = { empty: '', preparing: 'Preparando tu foto', ready: 'Foto lista', reading: 'Leyendo el comprobante', saving: 'Guardando tu gasto', success: 'Gasto registrado', error: 'No se completó la lectura' };
    const steps = [...sheet.querySelectorAll('.scan-steps li')];
    function status(message) { get('scanStatus').textContent = message;get('scanProcessingStatus').textContent = message; }
    // Constancia: el importe en la cabecera y los datos del gasto que quedó guardado.
    function showSaved() {
        const expense = expenses.find(exp => exp.id === savedId);
        if (!expense) return;
        paintBalance(get('scanDoneAmount'), Number(expense.amount));
        const rows = [['Descripción', expense.description], ['Rubro', expense.category], ['Pagaste con', getWalletName(expense.wallet)], ['Fecha', fmtDate(expense.date)]];
        get('scanResult').replaceChildren(...rows.filter(row => row[1]).map(([term, value]) => {
            const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
            dt.textContent = term;dd.textContent = value;
            if (term === 'Pagaste con') dd.insertAdjacentHTML('afterbegin', getWalletIcon(expense.wallet, 24));
            row.append(dt, dd);
            return row;
        }));
    }
    function setStage(stage, message, title = stageTitles[stage]) {
        sheet.dataset.stage = stage;
        ['scanStageTitle', 'scanProcessingTitle', 'scanDoneTitle'].forEach(id => { get(id).textContent = title; });
        get('scanPickArea').hidden = sheet.classList.contains('has-photo');
        if (message) status(message);
        if (stage === 'success') showSaved();
        const step = ['preparing', 'reading', 'saving'].indexOf(stage);
        steps.forEach((item, index) => { item.className = index < step ? 'is-done' : index === step ? 'is-current' : ''; });
        get('scanLastStep').textContent = get('scanAuto').checked ? 'Guardar el gasto' : 'Revisar los datos';
        modal.querySelector('.scan-feedback').hidden = stage === 'empty';
        modal.querySelector('.scan-feedback-icon').innerHTML = icon(stage === 'success' ? 'check' : stage === 'error' ? 'alert' : 'scan');
        get('scanReference').hidden = true;get('scanRead').hidden = stage === 'success' || stage === 'empty';
        get('scanEdit').hidden = get('scanAgain').hidden = stage !== 'success';
        get('scanManual').hidden = stage !== 'error' || !image;
        get('scanRead').textContent = stage === 'error' ? (image ? 'Reintentar lectura' : 'Elegir otra imagen') : 'Leer comprobante';
        get('scanClose').setAttribute('aria-label', ['reading', 'preparing'].includes(stage) ? 'Cancelar lectura y cerrar' : 'Cerrar escáner');
    }
    function setBusy(value) {
        busy = value;
        ['scanCamera', 'scanGallery', 'scanRead', 'scanAuto', 'scanManual'].forEach(id => get(id).disabled = value);
        get('scanClose').disabled = value && sheet.dataset.stage === 'saving';
        get('scanProcessingCancel').disabled = value && sheet.dataset.stage === 'saving';
        get('scanProcessingCancel').textContent = sheet.dataset.stage === 'saving' ? 'Guardando de forma segura…' : 'Cancelar lectura';
        const splash = modal.querySelector('.scan-processing');
        const hadSplashFocus = splash.contains(document.activeElement);
        splash.inert = !value;splash.setAttribute('aria-hidden', String(!value));
        for (const panel of modal.querySelectorAll('.scan-visual, .scan-content, .scan-footer')) { panel.inert = value;panel.setAttribute('aria-hidden', String(value)); }
        sheet.classList.toggle('is-busy', value);
        if (value) {
            get('scanProcessingPhoto').src = get('scanPreview').src;
            if (!get('scanProcessingCancel').disabled) get('scanProcessingCancel').focus({ preventScroll: true });
        } else if ((hadSplashFocus || sheet.dataset.stage === 'success') && modal.classList.contains('active')) {
            (get('scanEdit').hidden ? get('scanRead') : get('scanEdit')).focus({ preventScroll: true });
        }
    }
    function releasePreview() { if (previewUrl) URL.revokeObjectURL(previewUrl);previewUrl = null; }
    function clearPhoto() { image = null;hash = null;savedId = null;releasePreview();get('scanPreview').hidden = true;sheet.classList.remove('has-photo'); }
    function reset() { clearPhoto();setStage('empty');sheet.querySelector('.scan-content').scrollTop = 0; }
    function close() {
        if (busy && sheet.dataset.stage === 'saving') return;
        epoch++;controller?.abort();controller = null;clearTimeout(deadline);clearTimeout(readingNotice);
        if (busy) setStage(image ? 'ready' : 'empty', image ? 'La lectura se canceló. Puedes reintentarlo con esta foto.' : 'Elige un comprobante para comenzar.');
        if (!image && sheet.dataset.stage !== 'success') reset();
        setBusy(false);closeM('scanModal');get('bnavScan').focus();
    }
    get('bnavScan').addEventListener('click', requireAuth(() => {
        if (busy) return;
        if (sheet.dataset.stage === 'success') reset();
        openM('scanModal');get('scanCamera').focus();
    }));
    get('scanClose').addEventListener('click', close);
    get('scanProcessingCancel').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) { e.stopImmediatePropagation();close(); } }, true);
    document.addEventListener('keydown', e => {
        if (!modal.classList.contains('active')) return;
        if (e.key === 'Escape') { e.preventDefault();e.stopImmediatePropagation();close(); }
        if (e.key === 'Tab') {
            const controls = [...modal.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(el => !el.hidden && el.offsetParent && !el.closest('[inert]'));
            const first = controls[0], last = controls.at(-1);
            if (!first) { e.preventDefault();return; }
            if (e.shiftKey && document.activeElement === first) { e.preventDefault();last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault();first.focus(); }
        }
    }, true);
    function openDraft(data = {}) {
        editExpenseId = null;resetImageUI();populateCatSelect();
        get('expenseModalTitle').textContent = data.date ? 'Revisar gasto escaneado' : 'Completar gasto';
        get('expenseDate').value = data.date || '';get('expenseAmount').value = formatMoneyInput(data.amount);get('expenseDescription').value = data.description || '';get('expenseCategory').value = data.category || '';get('expenseWallet').value = data.wallet || '';
        pendingImagesData = image ? [image] : [];pendingScanHash = hash;renderPendingImages();closeM('scanModal');openM('expenseModal');get('expenseDate').focus();
    }
    get('scanManual').addEventListener('click', () => { if (!busy && image) openDraft(); });
    get('scanPickArea').addEventListener('click', () => { if (!busy) get('scanGalleryInput').click(); });
    ['Camera', 'Gallery'].forEach(kind => {
        get('scan' + kind).addEventListener('click', () => get('scan' + kind + 'Input').click());
        get('scan' + kind + 'Input').addEventListener('change', async e => {
            const file = e.target.files[0];e.target.value = '';
            if (!file || busy) return;
            const run = ++epoch;clearPhoto();
            if (!file.type.startsWith('image/') || file.size > 25 * 1024 * 1024) { setStage('error', 'Elige una imagen de hasta 25 MB.');return; }
            previewUrl = URL.createObjectURL(file);get('scanPreview').src = previewUrl;get('scanPreview').hidden = false;sheet.classList.add('has-photo');
            setStage('preparing', 'Solo toma un momento.');setBusy(true);
            try {
                const [prepared, digest] = await Promise.all([comprimir(file), file.arrayBuffer().then(buffer => crypto.subtle.digest('SHA-256', buffer))]);
                if (run !== epoch) return;
                if (!prepared) throw new Error('No pudimos abrir la foto. Prueba con JPEG o PNG.');
                image = prepared;hash = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');get('scanPreview').src = image;releasePreview();
                const duplicate = expenses.find(exp => exp.receiptHash === hash);
                if (duplicate) { savedId = duplicate.id;setStage('success', 'Este comprobante ya tenía un gasto. No se duplicó.', 'Ya estaba registrado');return; }
                setStage('ready', 'La foto está lista para leer.');
            } catch (error) { if (run === epoch) setStage('error', error.message || 'No se pudo preparar la foto.'); }
            finally { if (run === epoch) setBusy(false); }
            if (run === epoch && image && sheet.dataset.stage === 'ready') await readReceipt();
        });
    });
    get('scanEdit').addEventListener('click', () => { if (savedId) { closeM('scanModal');window.viewRecord('expense', savedId); } });
    get('scanAgain').addEventListener('click', () => { reset();get('scanCamera').focus(); });
    async function readReceipt() {
        if (busy) return;
        if (!image) { get('scanGalleryInput').click();return; }
        const existing = expenses.find(exp => exp.receiptHash === hash);
        if (existing) { savedId = existing.id;setStage('success', 'Este comprobante ya tenía un gasto. No se duplicó.', 'Ya estaba registrado');return; }
        const run = ++epoch;controller = new AbortController();const signal = controller.signal;let timedOut = false;
        setStage('reading', 'Buscando el importe, la fecha y a quién pagaste.');setBusy(true);
        deadline = setTimeout(() => { timedOut = true;controller?.abort(); }, 65_000);
        readingNotice = setTimeout(() => { if (run === epoch && sheet.dataset.stage === 'reading') status('La lectura sigue en curso. Conservamos tu foto mientras esperamos.'); }, 10_000);
        try {
            if (!auth?.currentUser) throw new Error('Inicia sesión nuevamente para leer el comprobante. Tu foto está conservada.');
            const token = await auth.currentUser.getIdToken();
            if (run !== epoch) return;
            if (signal.aborted) throw new DOMException('Reading cancelled', 'AbortError');
            const response = await fetch(`${BACKEND_URL}/api/scan-receipt`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ image, categories }) });
            let data;try { data = await response.json(); } catch { throw new Error('El servidor no devolvió una lectura válida. Tu foto sigue conservada.'); }
            if (run !== epoch) return;
            clearTimeout(deadline);clearTimeout(readingNotice);
            if (!response.ok) {
                setStage('error', data.error || 'No se pudo leer el comprobante. Tu foto sigue aquí.');
                if (data.requestId) { get('scanReference').textContent = `Referencia: ${String(data.requestId).slice(0, 16)}`;get('scanReference').hidden = false; }
                return;
            }
            if (!data.isExpense) throw new Error('No identificamos un pago enviado. Revisa la imagen o completa el gasto manualmente.');
            if (data.currency !== 'PEN') throw new Error('No se confirmó el importe en soles. Completa el gasto para revisar la moneda.');
            const duplicate = expenses.some(exp => exp.date === data.date && Number(exp.amount) === data.amount && exp.description === data.description);
            if (data.needsReview || duplicate || !get('scanAuto').checked) {
                setStage('ready', 'Los datos están preparados para que los revises.');openDraft(data);toast(duplicate ? 'Hay un gasto similar. Revísalo antes de guardar.' : data.note || 'Revisa los datos antes de guardar.');return;
            }
            editExpenseId = null;resetImageUI();populateCatSelect();
            get('expenseModalTitle').textContent = 'Gasto escaneado';
            get('expenseDate').value = data.date;get('expenseAmount').value = formatMoneyInput(data.amount);get('expenseDescription').value = data.description;get('expenseCategory').value = data.category;get('expenseWallet').value = data.wallet;
            pendingImagesData = [image];pendingScanHash = hash;renderPendingImages();
            setStage('saving', 'Guardando el gasto con su comprobante.');setBusy(true);
            const result = await saveExpense({ quiet: true });
            if (!result) { setStage('error', 'No se pudo guardar. Tu comprobante sigue adjunto para reintentar.');closeM('scanModal');openM('expenseModal');return; }
            savedId = result;setStage('success', 'Se guardó con su comprobante.');get('scanEdit').focus();
        } catch (error) {
            if (run === epoch) setStage('error', timedOut ? 'El servidor no respondió a tiempo. Reintenta o completa el gasto con esta foto.' : error.message || 'No hay conexión. Tu foto sigue conservada.');
        } finally {
            if (run === epoch) { clearTimeout(deadline);clearTimeout(readingNotice);controller = null;setBusy(false); }
        }
    }
    get('scanRead').addEventListener('click', readReceipt);setStage('empty');
})();
