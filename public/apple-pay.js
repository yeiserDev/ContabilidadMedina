(() => {
    const get = id => document.getElementById(id);
    get('applePayUrl').value = new URL('/api/apple-pay', location.origin).href;

    function setupKeyDialog(name, openButton, endpoint, label) {
        const modal = get(name + 'Modal');
        const status = get(name + 'Status');
        const generate = get(name + 'Generate');
        const disable = get(name + 'Disable');
        const keyPanel = get(name + 'KeyPanel');
        const key = get(name + 'Key');
        let busy = false;
        let enabled = false;

        async function manageKey(method) {
            if (busy) return;
            const user = currentUser;
            if (!user) return;
            busy = true;
            generate.disabled = disable.disabled = true;
            status.textContent = 'Comprobando tu clave…';
            keyPanel.hidden = true;
            key.value = '';
            try {
                const token = await user.getIdToken();
                const response = await fetch(endpoint, {
                    method, cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || data.message || `No se pudo actualizar ${label}.`);
                if (user !== currentUser) return;
                enabled = data.enabled;
                if (data.key && modal.classList.contains('active')) {
                    key.value = data.key;
                    keyPanel.hidden = false;
                    status.textContent = 'Copia la clave antes de cerrar esta ventana. Esta clave solo se muestra una vez.';
                } else {
                    status.textContent = enabled
                        ? 'Hay una clave activa. Reemplazarla desactiva la anterior.'
                        : 'Genera una clave para que tu iPhone pueda registrar gastos.';
                }
                generate.disabled = false;
            } catch (error) {
                status.textContent = error.message || 'No se pudo conectar con Conta Medina.';
                generate.disabled = method === 'GET';
            } finally {
                generate.textContent = enabled ? 'Reemplazar clave' : 'Generar clave';
                disable.hidden = !enabled;
                disable.disabled = false;
                busy = false;
            }
        }

        get(openButton).addEventListener('click', () => {
            get('sidebarOverlay').click();
            if (!currentUser) {
                if (auth) openM('loginModal');
                else toast(`Inicia sesión para configurar ${label}.`, 'err');
                return;
            }
            enabled = false;
            disable.hidden = true;
            openM(modal.id);
            manageKey('GET');
        });
        generate.addEventListener('click', () => manageKey('POST'));
        disable.addEventListener('click', () => manageKey('DELETE'));
        get(name + 'Copy').addEventListener('click', async () => {
            if (!key.value) return;
            try {
                await navigator.clipboard.writeText(key.value);
                status.textContent = 'Clave copiada.';
            } catch {
                key.focus();
                key.select();
                status.textContent = 'Copia la clave seleccionada.';
            }
        });
    }

    setupKeyDialog('applePay', 'openApplePay', '/api/apple-pay/key', 'Apple Pay');

    // Yape en iPhone: la ventana va por pasos y el estado de la clave decide qué
    // bloque se ve (loading, none, active, replace, disable, new, error).
    function setupYapeShortcut() {
        const modal = get('yapeShortcutModal');
        const box = modal.querySelector('.sc-modal');
        const key = get('yapeShortcutKey');
        const copy = get('yapeShortcutCopy');
        const CHIPS = { loading: 'Comprobando…', none: 'Sin clave', active: 'Activa', replace: 'Activa', disable: 'Activa', new: 'Clave nueva', error: 'Sin conexión' };
        const ASK = {
            replace: ['El atajo que usas ahora dejará de guardar gastos hasta que le pegues la clave nueva.', 'Crear otra', 'POST'],
            disable: ['Tu iPhone dejará de guardar gastos hasta que crees otra clave.', 'Desactivar', 'DELETE'],
        };
        let request = 0;

        function show(state) {
            box.dataset.state = state;
            get('yapeShortcutStatus').textContent = CHIPS[state];
            if (state !== 'new') key.value = '';
            if (ASK[state]) [get('yapeShortcutAsk').textContent, get('yapeShortcutConfirm').textContent] = ASK[state];
        }

        async function manageKey(method) {
            const user = currentUser;
            if (!user) return;
            const id = ++request;
            show('loading');
            try {
                const token = await user.getIdToken();
                const response = await fetch('/api/yape-shortcut/key', {
                    method, cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || data.message);
                if (id !== request || user !== currentUser) return;
                show(data.key ? 'new' : data.enabled ? 'active' : 'none');
                if (data.key) {
                    key.value = data.key;
                    copy.textContent = 'Copiar clave';
                }
            } catch (error) {
                if (id !== request) return;
                show('error');
                get('yapeShortcutError').textContent = error instanceof TypeError || !error.message
                    ? 'No se pudo conectar. Revisa tu internet.' : error.message;
            }
        }

        get('openYapeShortcut').addEventListener('click', () => {
            get('sidebarOverlay').click();
            if (!currentUser) {
                if (auth) openM('loginModal');
                else toast('Inicia sesión para configurar el atajo.', 'err');
                return;
            }
            openM(modal.id);
            manageKey('GET');
        });
        get('yapeShortcutGenerate').addEventListener('click', () => manageKey('POST'));
        get('yapeShortcutRetry').addEventListener('click', () => manageKey('GET'));
        get('yapeShortcutCancel').addEventListener('click', () => show('active'));
        get('yapeShortcutConfirm').addEventListener('click', () => manageKey(ASK[box.dataset.state][2]));
        box.querySelectorAll('[data-ask]').forEach(button => button.addEventListener('click', () => show(button.dataset.ask)));
        copy.addEventListener('click', async () => {
            if (!key.value) return;
            try {
                await navigator.clipboard.writeText(key.value);
                copy.textContent = 'Copiada ✓';
            } catch {
                key.focus();
                key.select();
                copy.textContent = 'Mantén presionada la clave para copiarla';
            }
        });
        // La clave no queda en la página al cerrar la ventana.
        new MutationObserver(() => {
            if (modal.classList.contains('active')) return;
            request++;
            key.value = '';
        }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    }
    setupYapeShortcut();
})();
