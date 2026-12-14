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
            status.textContent = 'Conectando con Firebase…';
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
    setupKeyDialog('yapeShortcut', 'openYapeShortcut', '/api/yape-shortcut/key', 'Guardar en Cuenta');
})();
