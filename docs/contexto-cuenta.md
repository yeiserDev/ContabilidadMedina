# Contexto de Cuenta para futuros modelos

Actualizado el 15 de diciembre de 2026, tras el commit 83e7040. Revisa Git antes de editar porque el usuario también modifica el proyecto.

## Proyecto y publicación

Cuenta, también llamada Conta Medina, usa principalmente public/index.html, public/app.js y public/styles.css, con módulos adicionales en public/. También tiene rutas Next.js. Sigue AGENTS.md y lee la guía instalada de Next.js correspondiente antes de escribir código.

El repositorio remoto es yeiserDev/ContabilidadMedina, rama master. La aplicación está en https://contabilidad-medina.vercel.app. En esta sesión los commits publicados en master activaron Vercel. Revisa el estado remoto y conserva los cambios del usuario.

El service worker está en public/sw.js. Al cambiar recursos del shell, actualiza las versiones de sus URL en public/index.html y public/sw.js, incrementa el nombre de caché y verifica la publicación.

## Historial móvil

La flecha abre #mhist, un panel derecho con esquinas izquierdas redondeadas. Se revela como una gota desde la flecha y vuelve a ella al cerrar con la X, el fondo o al terminar un deslizamiento. El panel sigue el dedo y permanece abierto si el gesto no alcanza para cerrarlo.

La lógica está en public/mobile-shell.js y las reglas history-unfold, history-settle, history-rain y history-return en public/styles.css. La transición actual dura 460 ms y coordina el panel con la barra inferior. Conserva el foco, inert, el gesto y la preferencia de movimiento reducido. El usuario prefiere una transición suave sin saltos.

## Personal Yei

La tarjeta móvil bajo los gráficos resume los gastos de hoy correspondientes a PERSONAL_CATS, actualmente «Gastos yeiser Uni». renderPersonalDay en public/app.js usa la fecha local y actualiza el total cuando cambian los gastos, al volver a la aplicación y al cambiar de día. No incluye otros rubros.

La figura descansa si no hay gasto, está feliz por debajo del límite y se preocupa al alcanzarlo o superarlo. El límite inicial es S/ 30, se cambia en la tarjeta y se guarda en localStorage bajo ct_yei_daily_limit_cents, en centavos. Es local al dispositivo. El importe se oculta junto con el saldo.

Las imágenes son public/yei-descanso.webp, yei-activo.webp y yei-preocupado.webp. Los estados se funden al cambiar. La figura respira, las expresiones de ojos abiertos parpadean y al tocarla reacciona según su estado. La figura del sillón ya tiene los ojos cerrados. Se respeta la preferencia de reducir movimiento y el botón de la figura es independiente del límite.

En el historial, varios gastos personales de un día se agrupan en «Personal Yei». El usuario eligió la cara de la figura feliz para el icono. renderDaily genera el marcado y .grp-avatar aplica el recorte.

## Atajo de comprobantes

El atajo de iPhone «Guardar en Cuenta con comprobante» se usa mediante doble toque o la hoja de compartir para registrar gastos de Yape y BCP con comprobante y elegir rubro. Es una interacción iniciada por el usuario.

La plantilla se genera con scripts/build-yape-shortcut.py y el archivo instalable está en public/Guardar en Cuenta con comprobante.shortcut. El lector del servidor está en lib/yapeShortcut.ts y sus pruebas en tests/yape-email.test.cjs. La pantalla BCP «Transferencia exitosa» puede carecer de logo o comisión en el texto reconocido. Se admite con origen, destino, número de operación y las demás validaciones. El usuario también registra como gasto ciertas transferencias entre cuentas propias. No crear movimientos reales durante pruebas.

El iPhone realiza una primera comprobación antes de enviar el texto. Si cambia esa comprobación, hay que regenerar y firmar el atajo y entregar la versión actualizada para instalar. La firma anterior se hizo con Shortcuty usando una plantilla sin clave ni comprobante. No incluir claves, tokens, capturas ni datos reales en el repositorio o servicios de firma.

## Verificación y preferencias

Los cambios de interfaz se probaron con tamaños móviles y datos simulados. Eso no sustituye una prueba real en el iPhone. Los comprobantes, el correo y Scotiabank son integraciones existentes. Revisa su código y documentación antes de modificarlas. El usuario pidió conservar Scotiabank al trabajar en Yape y BCP.

Consulta también docs/receipt-scanning.md, docs/tarjeta-correos.md y docs/agente-configurar-gmail.md.
