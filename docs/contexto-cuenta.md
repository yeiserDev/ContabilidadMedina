# Contexto de Cuenta para futuros modelos

Actualizado el 16 de diciembre de 2026 (hoja de depósito y detalle de gasto). Revisión anterior: 15 de diciembre, commit 83e7040. Revisa Git antes de editar porque el usuario también modifica el proyecto.

## Proyecto y publicación

Cuenta, también llamada Conta Medina, usa principalmente public/index.html, public/app.js y public/styles.css, con módulos adicionales en public/. También tiene rutas Next.js. Sigue AGENTS.md y lee la guía instalada de Next.js correspondiente antes de escribir código.

El repositorio remoto es yeiserDev/ContabilidadMedina, rama master. La aplicación está en https://contabilidad-medina.vercel.app. En esta sesión los commits publicados en master activaron Vercel. Revisa el estado remoto y conserva los cambios del usuario.

El service worker está en public/sw.js. Al cambiar recursos del shell, actualiza las versiones de sus URL en public/index.html y public/sw.js, incrementa el nombre de caché y verifica la publicación.

## Historial móvil

El botón Historial abre #mhist, un panel derecho con esquinas izquierdas redondeadas. Entra como una cortina líquida: dos capas de color (.ola, luz y marca) van por delante, las tres llevan un canto en forma de ola que se estira al moverse, y los movimientos a la vista entran en cascada. Al cerrar se marcha primero el panel. Al deslizar, la ola sigue el dedo a su altura; si el gesto no alcanza, el panel vuelve a su sitio. Si se toca a mitad de camino, sigue desde donde está.

El usuario descartó la gota recortada (se veía trabada en el iPhone) y el panel que crecía desde el botón («muy simple, no quiero un cuadrado ni un círculo», 25 de diciembre de 2026).

La animación está en cortina() (public/mobile-shell.js), que comparten el historial, Mi resumen y Personal Yei, y usa sólo transform y opacity: la forma de la ola no cambia, sólo se escala. No animes clip-path ni pongas clases en body o variables en el panel que recalculen todos los días. Los días fuera de la vista no se dibujan (content-visibility), e inert se pone al terminar de cerrar. Conserva el foco, inert, el gesto y la preferencia de movimiento reducido. El usuario prefiere una transición suave sin saltos.

## Mi resumen en el celular

El botón Rubros abre #sidebar con la misma cortina, desde la izquierda (resumen() en public/mobile-shell.js; el usuario la pidió el 26 de diciembre de 2026). app.js lo abre y lo cierra desde varios sitios con la clase open; resumen() sólo observa esa clase. Al abrir, los tramos de la dona se dibujan uno tras otro y el total cuenta (playAnnualGauge en public/balance-gauge.js). En la computadora sigue siendo la ventana lateral de web.css.

## Personal Yei

Desde el 24 de diciembre de 2026 no está en la portada: el usuario pidió que aparezca al deslizar de izquierda a derecha. Es el panel #yeiPanel (panelYei en public/mobile-shell.js, estilos .yeip en public/bank.css), el reverso del historial, que entra por la derecha. Usa la misma cortina líquida, y la ola sigue el dedo (26 de diciembre de 2026). El gesto no empieza sobre los gráficos (son un carrusel) ni sobre la barra inferior; #yeiOpen da la misma entrada al teclado y al lector de pantalla. Debajo de lo de hoy va la semana (renderYeiWeek: una barra por día, línea del límite, naranja si lo pasó) y luego el mes con cada gasto a la vista bajo su día, con logo y nombre de la billetera (renderYeiMonth). El usuario la eligió entre tres propuestas porque no quería tocar para ver con qué pagó. Tocar una barra deja en la lista solo ese día (yeiPick); tocarla otra vez, «Ver todo el mes» o volver a abrir el panel lo deshace.

La tarjeta resume los gastos de hoy correspondientes a PERSONAL_CATS, actualmente «Gastos yeiser Uni». renderPersonalDay en public/app.js usa la fecha local y actualiza el total cuando cambian los gastos, al volver a la aplicación y al cambiar de día. No incluye otros rubros.

La figura descansa si no hay gasto, está feliz por debajo del límite y se preocupa al alcanzarlo o superarlo. El límite inicial es S/ 30, se cambia en la tarjeta y se guarda en localStorage bajo ct_yei_daily_limit_cents, en centavos. Es local al dispositivo. En grande muestra el gasto de hoy (#yeiAmount, «N gastos») y sobre la lista el total del mes o del día elegido (#yeiCardMonthTotal). Debajo del monto de hoy hay una barra del límite diario (#yeiBar: verde, naranja desde el 75 % con una marca en ese punto, roja y pulsando al pasarlo; a su derecha el límite #yeiLimit. «quedan S/ …» o «pasaste S/ …» va junto al número de gastos, en #yeiLeft). Los montos cuentan hacia su valor con yeiCountUp y todo respeta reducir movimiento. Los importes (.yei-money) se ocultan junto con el saldo.

Las imágenes son public/yei-descanso.webp, yei-activo.webp y yei-preocupado.webp. Los estados se funden al cambiar. La figura respira, las expresiones de ojos abiertos parpadean y al tocarla reacciona según su estado. La figura del sillón ya tiene los ojos cerrados. Se respeta la preferencia de reducir movimiento y el botón de la figura es independiente del límite.

En el historial, varios gastos personales de un día se agrupan en «Personal Yei». El usuario eligió la cara de la figura feliz para el icono. renderDaily genera el marcado y .grp-avatar aplica el recorte.

## Detalle de gasto

viewRecord en public/app.js arma el modal #viewRecordModal. Lo que sigue describe la vista de pantallas anchas; la del celular está en «Tema visual». La escena (escenas.js) y la etiqueta del precio viven juntas en .vr-escena, que viewRecord mueve a la columna del comprobante (#viewRecordSceneSide dentro de .vr-side).

- Con comprobante: la escena se oculta y el precio queda sobre el comprobante (clase vr-has-photos en el modal).
- Sin comprobante: la escena ocupa la columna del comprobante con el precio colgado (clase vr-has-scene).
- Entrada: la escena rebota, el precio cae y se balancea (vrPrecioCuelga), la moneda gira y salen las chispas. Respeta reducir movimiento.

## Hoja de depósito

#depositModal en public/index.html, estilos «Nuevo depósito: hoja moderna» y «Calendario propio del depósito» en public/styles.css, y la función depositSheet en public/app.js. Los ids que leen guardar y editar no cambiaron (depositAmount, depositType, depositDate, depositDescription, depositCycleStart, saveDeposit).

- Monto grande con botones rápidos +50/+100/+200/+500.
- Frecuencia con un selector segmentado; #depositType es un select oculto que guarda el valor.
- Fecha: botones Hoy y Ayer y la píldora «Otra fecha», que despliega un calendario propio con el estilo de la app (no el del sistema, que en escritorio se veía como Chrome). #depositDate es un input oculto con la fecha ISO.
- El botón Guardar es negro (claro en modo oscuro), muestra el monto («Guardar S/ 600.00») y se apaga sin monto. Al guardar dibuja un check con «Depósito guardado», el monto late y la hoja se cierra sola; ya no hay banner. Sin monto o fecha, el monto se sacude y el aviso aparece en rojo sobre él.
- Al abrir (nuevo o editar), un MutationObserver sincroniza frecuencia, fecha, botón y cierra el calendario.

## Tema visual

public/bank.css es el tema de la app y se carga después de los demás estilos. Desde el 24 de diciembre de 2026 sigue la app nueva del BCP, según capturas del usuario: degradado naranja, azul y azul noche en las cabeceras, fichas claras y azul vivo para actuar. En móvil el degradado es body.is-mshell::before y .mcap pinta la franja de la hora (Safari desde iOS 26 ignora theme-color y toma el color de un elemento fijo y opaco pegado arriba); por eso todos los degradados empiezan arriba en `--night` liso.

La portada móvil va en este orden: barra con buscar y tema, pestañas Mi cuenta / Tarjeta (.acct-mini, card.js), la ficha de la cuenta con sus acciones y la tarjeta de crédito asomando por debajo (card.js escribe la deuda), los cuatro últimos movimientos en filas compactas (renderRecent en app.js, de cualquier ciclo; el usuario las quiere así, sin texto grande) y los gráficos. El usuario quitó de la portada los botones Escanear y Reporte: se escanea desde la barra inferior y el PDF se descarga en «Mi resumen». Los accesos con `data-go` solo pulsan el botón que ya existía con ese id.

El escáner (receipt-scan.js y receipt-scan.css) es una hoja con cabecera de degradado y visor. Al leer, .scan-processing la cubre con los tres pasos; al terminar, muestra la constancia con el importe y los datos del gasto guardado, y un comprobante repetido dice «Ya estaba registrado» sin duplicarlo. En móvil, hojaArrastrable() en mobile-shell.js cierra cualquier .modal-bg (menos el acceso) al deslizarla hacia abajo: usa su propio botón de cerrar, no actúa si el contenido está desplazado y con el teclado abierto solo lo guarda. Las ventanas llevan overscroll-behavior none porque el rebote de iOS abría un hueco bajo la cabecera.

La barra inferior es una sola cápsula flotante de cristal líquido (.bnav-glass: centro difuminado, canto más nítido y filo de luz; Safari no permite refractar el fondo de verdad). El usuario pidió menos transparencia: no bajes las opacidades de --glass. Chromium sin GPU dibuja mal backdrop-filter a escala 2 (deja ver el texto nítido): revisa la barra a escala 1. Botones: Inicio, Rubros, Gasto, Escanear e Historial (el usuario probó una anclada al borde y no le gustó). lente() en mobile-shell.js mueve la gota bajo el dedo y permite deslizar de un botón a otro. En la vista de tarjeta no aparece.

El detalle de un movimiento (#viewRecordModal) tiene dos vistas: en móvil la hoja .vd (cabecera con degradado, Editar / Repetir / Eliminar, ficha y comprobantes), que llena paintDetailSheet en public/app.js; en pantallas anchas la de dos paneles .vr-*, con la escena. «Repetir» abre el gasto nuevo con los mismos datos, la fecha de hoy y sin comprobante (openNewExpense).

Con una ventana abierta, body.modal-open cambia el color de fondo de la página a azul noche para que iOS no aclare la franja de la hora (sin confirmar en iPhone; subir .mcap por encima del velo no sirvió y tapaba la X). Las hojas de gasto y depósito dejan libre esa franja (--cap). Con más de ocho rubros, el gasto muestra los siete más usados y «Ver todos».

Los depósitos llevan comprobantes igual que los gastos: `imageUrls` en el registro, `uploadPendingImages` en public/app.js para subirlos desde cualquiera de las dos hojas y `receiptsOf` para leerlos. Desde el detalle de un movimiento sin comprobante, «Agregar comprobante» (`pickReceipt`, `attachReceipt`) lo adjunta sin abrir el formulario. Al quitar una foto o eliminar el movimiento, también se borra de Drive.

Las fotos entran al detalle de escritorio ya cargadas (`receiptPhoto`): mientras tanto se ve la silueta .vr-wait, y si fallan, «Reintentar». Al abrir la app se adelantan las 15 vistas previas privadas más recientes, de tres en tres; quedan sólo en memoria y se borran al cambiar de cuenta.

Los logos de bancos y billeteras son los iconos oficiales de sus apps en la App Store de Perú (Plin, de plin.pe; Apple Pay, del paquete @xsolla/xui-logos-brand) y están en public/logos como WebP de 176 px. Son marcas de sus dueños: no los redibujes. walletLogo (app.js) los pinta, getBankLogo (payments.js) elige el de la tarjeta por su nombre y el efectivo es un dibujo propio. Un banco nuevo necesita su archivo y su línea en public/sw.js. Desde el 25 de diciembre de 2026 no se ofrecen Banco Pichincha, Mibanco ni Caja Arequipa (`data-old` en #expenseWallet): siguen en el catálogo para que los gastos antiguos conserven su nombre y su logo. El efectivo es un dibujo propio de un billete de 100 soles (logos/efectivo.webp).

Préstamos (#loansModal, renderLoans en public/app.js, estilos .ln-* en public/bank.css): cabecera con lo que falta devolver, una tarjeta por persona y sus movimientos del más reciente al más antiguo, cada uno con la deuda que quedaba. Se ven 6 y «Ver los N movimientos» muestra el resto. Los tres puntos reutilizan rowMenu con los tipos `loan` y `devolution`.

El reporte PDF está en public/report.js (jsPDF, sin autoTable): #openReportModal abre #reportModal para elegir ciclo, año o todo. La primera hoja resume (Tenías + Ingresó - Gastaste = Te queda, que en el ciclo actual coincide con el saldo de la app; rubros, medios de pago y gastos más altos o mes a mes) y las siguientes listan los movimientos. Usa public/fonts/report-*.ttf, versiones estáticas de las mismas letras porque jsPDF no admite woff2 ni fuentes variables; no traen emojis y clean() los quita. En pantallas táctiles abre el menú de compartir del sistema (navigator.share con el archivo) y en computadora descarga; iOS exige que se comparta en el mismo toque, por eso los recursos se cargan al abrir la hoja y, si aun así lo rechaza, el botón pide tocar otra vez.

Letra: Source Sans 3 para el texto y Exo 2 para títulos e importes, alojadas en public/fonts (licencias en public/licenses) y guardadas por el service worker.

### Ventanas y borrados

- En el celular todas las ventanas (`.modal-bg`) suben desde abajo con cabecera azul; las reglas están en `bank.css` («Todas las ventanas suben desde abajo»). En computadora siguen centradas. `keepAboveKeyboard` las ajusta al teclado.
- `confirm_(título, mensaje, fn, { item, rec, action })` pregunta antes de borrar. `item` muestra lo que se borra, `rec` es el `data-rec` de sus filas (se pliegan) y `action` cambia el botón cuando no es un borrado.
- `fn` se ejecuta una sola vez, al terminar la animación (cerca de 1,2 s) o al instante si se sale de la app o hay movimiento reducido.

## Icono y pantalla de carga

El icono es una M blanca sobre azul cuyo último palo es una barra naranja (public/icon.svg y los PNG; la versión va en ?v= porque los navegadores guardan los iconos). El splash (#splash en public/index.html) usa el mismo degradado en claro y en oscuro: la barra sube, aparecen el nombre y un indicador de carga, y entra la app en cerca de un segundo al abrir; al recargar en la misma sesión (sessionStorage ct_splash) o con movimiento reducido no espera.

El usuario vio una parte blanca de la mitad hacia abajo al abrir (24 de diciembre de 2026). Para que no vuelva: html lleva la clase `sp` (fondo azul y todo lo demás oculto) hasta que la app está lista y pintada debajo; las hojas de estilo van detrás de #splash para no retrasarlo; las tarjetas de la cuenta entran subiendo (bankRise), nunca desde transparentes. sw.js abre la página desde la copia guardada y la renueva por detrás: por eso hay que cambiar CACHE_NAME en cada publicación, que es lo que hace que la app se recargue con la versión nueva.

Los iconos salen de public/fonts/iconos.woff2, que solo trae los que usa la app (36 KB en vez de 4 MB). Al usar uno nuevo ejecuta `node scripts/build-icons.cjs` y sube el ?v= de la fuente; tests/icons.test.cjs avisa si falta.

Las imágenes de public/splash/ son el arranque de iOS y deben coincidir con el primer cuadro del splash: tras cambiarlo, ejecuta scripts/build-splash.cjs, que lo fotografía. iOS toma el icono y esas imágenes al agregar la app a inicio: para verlas hay que quitarla y volver a agregarla.

## Atajo de comprobantes

El atajo de iPhone «Guardar en Cuenta con comprobante» se usa mediante doble toque o la hoja de compartir para registrar gastos de Yape y BCP con comprobante y elegir rubro. Es una interacción iniciada por el usuario.

La plantilla se genera con scripts/build-yape-shortcut.py y el archivo instalable está en public/Guardar en Cuenta con comprobante.shortcut. El lector del servidor está en lib/yapeShortcut.ts y sus pruebas en tests/yape-email.test.cjs. La pantalla BCP «Transferencia exitosa» puede carecer de logo o comisión en el texto reconocido. Se admite con origen, destino, número de operación y las demás validaciones. El usuario también registra como gasto ciertas transferencias entre cuentas propias. No crear movimientos reales durante pruebas.

Desde el 17 de diciembre de 2026 la constancia BCP de transferencia dice «Enviar a» en vez de «Enviado a» y pone el monto después de la fecha (la pantalla del app lo etiqueta «Monto transferido»). parseBcpShortcutReceipt acepta ambos formatos y busca el monto antes o después de la fecha. Desde esa fecha la comprobación del atajo en scripts/build-yape-shortcut.py (BCP_RECEIPT) es amplia: solo exige que el texto mencione BCP, transferencia, operación o «monto enviado» (y no sea un yapeo). La validación real la hace el servidor, así que un nuevo cambio de diseño de BCP se corrige en parseBcpShortcutReceipt sin volver a firmar el atajo.

Desde el 19 de diciembre de 2026 también se registran las constancias «Pagaste con Plin» de la app de Scotiabank. Entran por la rama BCP del atajo (el texto dice «N° de operación»), así que no hizo falta volver a firmarlo; el atajo todavía pregunta el rubro «de BCP». El servidor las distingue con isPlinShortcutReceipt y las lee con parsePlinShortcutReceipt (lib/yapeShortcut.ts): nombre recortado con ***, monto, fecha sin año («19 dic., 09:17 a. m.», se usa el año de Lima o el anterior si la fecha aún no llega) y número de operación con puntos (se quitan). Se guardan con método plin, id pl_ y source plin-shortcut; la app reconoce ese source como importado. El registro de duplicados comparte bcpShortcutReceipts con la clave «plin:fecha».

Desde el 20 de diciembre de 2026 el servidor también rescata los yapeos que el atajo manda por la rama BCP. La comprobación amplia de BCP solo descarta el texto si encuentra la palabra «yapeaste», pero el OCR suele leer «¡Yapeaste!» como «iYapeaste» (sin límite de palabra), y «Pago enviado» o «Enviaste un yapeo» tampoco la contienen. Esos yapeos pedían el rubro «de BCP» sin mostrar el precio y el servidor los rechazaba. Ahora la ruta, si un envío versión 7 tiene un título de yapeo enviado, lo lee con lib/yapeOcr.ts, que aplica las mismas expresiones del atajo (una prueba comprueba que son idénticas a las de scripts/build-yape-shortcut.py) y además entiende el separador de miles. Si cambian esas expresiones en el atajo, hay que cambiarlas también en lib/yapeOcr.ts.

Si la lectura estricta del monto falla, lib/yapeOcr.ts prueba una más tolerante: decimales separados por espacio («S/ 28 50»), la S leída como «$» y dígitos partidos («2 8.50»). Los decimales en superíndice («28⁵⁰») se convierten en «28.50» antes de normalizar con NFKC, que los volvería «2850». Cada constancia rechazada deja en Vercel → Logs una línea yape_shortcut_rejected con la rama, el motivo y la forma del texto (letras como «a», dígitos como «9»), sin nombres ni montos.

Desde el 23 de diciembre de 2026 Yape muestra debajo de la constancia un anuncio («Más en Yape … S/10 DSCTO.»). La captura lo incluye y la expresión del monto del atajo también lo encuentra, así que el atajo enviaba «11↵10» y el servidor respondía «Escribe el importe en soles…». parseSeparatedFields toma la primera línea del importe, la fecha, el destinatario y la operación (la de la constancia, que está arriba). La nota sí puede tener varias líneas.

Desde el 24 de diciembre de 2026 «Guardar gasto» nunca toma el monto de un anuncio. Antes, si el OCR leía mal el «S/» pequeño («$ 12.50», «8/12.50»), la búsqueda seguía hacia abajo y guardaba el 10 de «S/10 DSCTO.». El atajo no envía el tamaño de la letra, así que «el precio más grande» se reconoce por su sitio: en Yape, entre el título y la fecha (readAmount en lib/yapeOcr.ts, tolerante con el símbolo); en BCP y Plin, antes del número de operación. withoutOffers corta lo que sigue y quita las ofertas de más arriba. No elegir el de mayor valor: un anuncio de «S/50 DSCTO.» ganaría a un pago de S/ 12.50. Si no se lee, se responde un error. El atajo anterior (versión 6) solo manda los campos ya elegidos en el iPhone, y ahí el servidor no puede distinguirlo.

El nombre se leía solo si estaba pegado a la fecha, y el icono del calendario leído como «8» o «E3» lo rompía («No pude leer el destinatario»). Si esa lectura falla, readRecipient toma la primera línea con un nombre entre el título y la fecha; sin ninguno queda «Yapeo» (nombre genérico: no enseña el rubro y siempre pregunta).

La lista de rubros del atajo empieza con «Automático» (AUTOMATIC_CATEGORY en lib/yapeExpenses.ts). No es un rubro real ni se guarda: el servidor usa la nota y, si no alcanza, el último rubro usado con la misma persona o comercio en Yape, BCP o Plin (lastCategoryFor compara sin signos ni tildes). Sin historial queda en «Por clasificar» y el mensaje lo dice. Los movimientos de BCP y Plin guardan bankRecipient para reconocer a la persona aunque se edite la descripción. Nombres genéricos como «Cargo BCP» no se usan para aprender.

El correo no sirve como fuente única: el usuario indicó que Yape y BCP no avisan los importes pequeños. El atajo es la vía principal.

El iPhone realiza una primera comprobación antes de enviar el texto. Si cambia esa comprobación, hay que regenerar y firmar el atajo y entregar la versión actualizada para instalar. La firma anterior se hizo con Shortcuty usando una plantilla sin clave ni comprobante. No incluir claves, tokens, capturas ni datos reales en el repositorio o servicios de firma.

### «Guardar gasto», el atajo de un solo gesto (versión 8)

Desde el 23 de diciembre de 2026 el atajo recomendado es public/Guardar gasto.shortcut (plantilla en scripts/build-one-tap-shortcut.py). El iPhone solo captura, reconoce el texto y envía {version:"8", text, image}. La ruta lo lee como la versión 7 (Yape, Plin o BCP según el texto) y decide el rubro: si la nota lo indica o los últimos 4 pagos a esa persona comparten rubro, guarda; si la persona es nueva, tuvo rubros distintos o el gasto ya existía «Por clasificar», no guarda nada y responde `categories` con la pregunta en `message`. El atajo muestra la lista y reenvía con `category`. «Por clasificar» va al final para decidir después.

Un banco nuevo o un cambio de diseño se arregla en el servidor, sin firmar otra vez. A diferencia del atajo anterior no pide a mano un dato que no se pudo leer: responde el motivo. El anterior sigue publicado y funcionando.

Un pago ya registrado responde en qué rubro, fecha y monto está. Si se registró pero ya no está en el historial (se borró en la app), los correos y el atajo anterior no lo reviven; «Guardar gasto» lo avisa y lo vuelve a guardar solo si se elige un rubro (`restore`).

Desde la v2 del archivo, si la respuesta trae `url` el atajo la abre: public/guardado.html con los datos tras el # (e=ok|ya|error|duda, m, p, r, d, x), que no viajan a ningún servidor. iOS no deja que esa ventana se cierre sola y al usuario le pesaba cerrarla en cada pago, así que la ruta la manda solo cuando falla (error, o duda en un 5xx); lo guardado y lo repetido van como notificación, que desaparece sola. El atajo la abre con «Mostrar página web»; si no hay `url` muestra `message` como notificación, así que se elige desde la ruta, sin reinstalar. La M del logo se convierte en el check y su barra dibuja el aro. sw.js ignora esa página para no guardarla como si fuera el inicio de la app.

Los .shortcut no pasan por sw.js y next.config.ts los envía como descarga (attachment, nosniff): dentro de la app instalada, el iPhone los guardaba como «Guardar gasto.shortcut.html» y Atajos no los abría.

Firma: POST de la plantilla sin clave a https://sign.shortcuty.app/api/v1/sign (campo file). El nombre del atajo sale del nombre del archivo. El contenido firmado se comprobó idéntico a la plantilla. Generar una clave nueva en la app desactiva la anterior: para cambiar de atajo, copia la clave del primer cuadro de texto del que ya se usa.

La ventana «Yape en iPhone» va por pasos. `data-state` en `.sc-modal` (loading, none, active, replace, disable, new, error) decide qué bloque `data-show` se ve; lo maneja setupYapeShortcut en public/apple-pay.js. Reemplazar o desactivar la clave pide confirmación, porque deja sin servicio al atajo instalado, y la clave se borra de la página al cerrar.

## Apple Pay (automatización Transacción)

El atajo de Wallet envía amount, merchant, currency y occurredAt a /api/apple-pay (lib/applePay.ts). El aviso «Se realizó el atajo» de iOS aparece aunque el servidor rechace el pago, porque el atajo no muestra la respuesta. Desde el 17 de diciembre de 2026 el servidor acepta los formatos de importe del iPhone (S/ 2.50, S/2.50, S/. 2.50, PEN 2.50, 2.50 PEN, 2,50) y variantes de fecha ISO; si la fecha falta o no se entiende usa la hora del servidor. Sigue rechazando dólares, negativos y más de dos decimales. Cada rechazo deja en Vercel → Logs una línea apple_pay_rejected con el motivo, sin clave ni datos del pago. El pago se identifica por hora, importe y comercio, así que dos compras distintas en el mismo comercio se guardan por separado.

El atajo se genera con scripts/build-applepay-shortcut.py (reproduce el original: clave, fecha ISO y envío de Amount y Merchant de la transacción de Wallet) y termina con una notificación «Conta Medina» que muestra el campo message de la respuesta: «Guardado en Conta Medina: S/ 2.50 · …», «Ya estaba guardado: …» o «No se guardó: <motivo>». El servidor incluye message en todas sus respuestas. Tras cambiar el atajo hay que firmarlo (Shortcuty, plantilla sin clave) y reemplazar public/Conta-Medina-Apple-Pay.shortcut; en el iPhone, la automatización Transacción debe apuntar al atajo nuevo.

## Verificación y preferencias

Los cambios de interfaz se probaron con tamaños móviles y datos simulados. Eso no sustituye una prueba real en el iPhone. Los comprobantes, el correo y Scotiabank son integraciones existentes. Revisa su código y documentación antes de modificarlas. El usuario pidió conservar Scotiabank al trabajar en Yape y BCP.

La vista de Scotiabank (card.js, card.css) se rehízo el 24 de diciembre de 2026 porque el usuario la veía recargada: tarjeta compacta, cuatro accesos redondos, una ficha con lo que toca pagar y el corte, y los movimientos en filas como las de la portada. El banco no avisa los consumos por correo: se traen con «Actualizar» y capturas (docs/tarjeta-correos.md). Si no se sabe la deuda dice «Por actualizar», nunca US$ 0.00.

Jalar hacia abajo desde arriba del todo actualiza la cuenta (jalarParaActualizar en mobile-shell.js, estilos .ptr en bank.css). El usuario lo pidió porque el rebote de iOS dejaba un hueco claro: html lleva overscroll-behavior-y none y solo se mueve .center con transform, que se quita al terminar. window.refreshApp (app.js) revisa los correos de Yape (o los de la tarjeta en su vista, 4 s como mucho), lee contacontrol por REST con pullLedger y busca una versión nueva de la app, que se instala y recarga sola cuando no hay una ventana abierta. ledgerSeq descarta esa lectura si mientras tanto llegó o se guardó algo.

Pagos fijos (public/fixed.js, 24 de diciembre de 2026) se deduce de los gastos cada vez que se pinta: no se guarda ninguna lista. Un pago fijo se repite en tres meses (dos si es un servicio conocido, como internet), con día y monto parecidos. La descripción manda sobre el rubro, para que otra compra del rubro nunca cuente como el alquiler, y lo cotidiano (DAILY) no cuenta. Solo se guarda lo que el usuario quita (fixedPays.hidden en contacontrol). Los recordatorios de antes (reminders) ahora son los pagos agregados a mano y se unen al detectado que diga lo mismo; los tres de ejemplo se ignoran. Un pago del 30 puede cubrir el mes que empieza el 1 (monthOf).

Pregúntale a tu cuenta (public/ask.js) es la lupa de la barra. Entiende la pregunta con reglas y suma en el teléfono: no usa IA, no manda nada fuera y no inventa; si no encuentra una palabra, lo dice. Una palabra que nombra un rubro es ese rubro completo; si no, se busca en las descripciones. Los consumos de la tarjeta van aparte porque no salen de la cuenta. Al agregar una forma de preguntar, añade su caso en tests/ask.test.cjs. searchModal y fixedModal van primero en index.html para que el detalle de un gasto se abra encima.

Consulta también docs/receipt-scanning.md, docs/tarjeta-correos.md y docs/agente-configurar-gmail.md.

## Textos dentro de plantillas HTML

Todo texto guardado (descripción, rubro, tipo, persona, recordatorio, identificador) pasa por `esc()` antes de entrar en una plantilla con `innerHTML`, y por `escJs()` si es argumento de un `onclick`. `tests/escape-html.test.cjs` falla si una plantilla vuelve a imprimirlos sin escapar.

## Colores y hojas

Azul vivo (`--action`, `#165FFA`) para confirmar y elegir; `--brand` (`#0F49CC`) para texto e iconos; círculos en `--brand-soft`. El naranja (`#D2540A`) solo va en los degradados y en la marca. Historial, Mi resumen, Personal Yei, depósito y gasto comparten `--mesh-bar`. El detalle de gasto en móvil conserva sus colores y letra de siempre. El degradado se repite en `public/guardado.html` y en el splash: si cambia, hay que cambiarlo en los tres.

`COLORS` (public/app.js) es la paleta de rubros; el orden está comprobado para que dos colores seguidos se distingan también con daltonismo.

Depósito y gasto usan las mismas reglas (`:is(#depositModal, #expenseModal)` en styles.css y bank.css). En el gasto, los `<select>` ocultos `expenseCategory` y `expenseWallet` guardan el valor y los botones los reflejan: quien cambie el valor con la hoja abierta debe llamar a `syncExpenseForm()`. Al guardar sale la constancia (`showReceipt`), que se cierra sola a los 3,6 s; el guardado automático del escáner no la muestra.

Un pago del atajo o del correo que nadie editó se muestra como «Yapeo - Persona» («Plin - …», «BCP - …»). Lo pone window.expenseName (app.js) solo al mostrar: la descripción guardada sigue siendo el nombre, porque con él se aprende el rubro. Si el usuario la edita, se ve tal cual. En BCP no dice «Transferencia» porque el gasto no guarda si fue a una persona o a un comercio.

El aviso y la pregunta de rubro del atajo usan la misma etiqueta (paymentLabel en lib/yapeExpenses.ts). «Repetir» copia el destinatario del gasto original para conservarla.

## Portada de la computadora (`public/web.css`, `public/web.js`)

- Desde 769px la app usa un diseño propio con portada azul. Desde 1280px son tres columnas a lo ancho:
  accesos, calendario y pagos fijos; productos y movimientos al centro (a la vista al entrar); gráficos y
  medidor a la derecha. `web.js` (`arrange`) mueve esos nodos y en el celular los devuelve a su sitio. `index.html` carga `web.css` con
  `media="(min-width: 769px)"`, así que **nada de ahí llega al celular**.
- Lo exclusivo de la computadora lleva la clase `web-only`: `bank.css` lo oculta y `web.css` lo muestra.
- `web.js` no guarda datos: copia lo que ya muestran otros nodos y pulsa los botones existentes. El nombre
  del saludo («Hola, Yeiser, te damos la bienvenida») está fijo en index.html a pedido del dueño; no escribir otros datos personales.
- `#currentBalance` vive en "Mis productos"; en el celular `mobile-shell.js` lo mueve a su tarjeta.
- El resumen anual (`#sidebar`) es una ventana lateral también en la computadora.
- Las animaciones respetan "reducir movimiento".
- El detalle de un movimiento usa la misma ficha (`.vd`, `paintDetailSheet`) en todas las pantallas; en la
  computadora se le suma a la derecha el comprobante (`.vr-side`). Junto a "Distribución por rubro", si no
  hay ancho, `vd-narrow` deja solo la ficha.
- `track`/`reveal` (`web.js`) iluminan la fila recién guardada, editada o sincronizada; más de tres cambios a
  la vez se toman como una carga y no se animan.
- Medidas de la portada: en pantallas de 1560px o más el contenido ocupa `--web-w` (78% del ancho, entre 1440 y
  1600px) y queda centrado con margen a los lados. Desde 1280px el selector de ciclo sube a la línea del título.
  El rubro va siempre debajo del nombre: en una columna al centro no gustó.
- Ojo de "Distribución por rubro" (`off` en `distribution.js`, solo en la computadora): deja de contar un rubro en
  esa tarjeta para ver cuánto se habría ahorrado, y el saldo de "Mi cuenta" sube lo mismo (`shownBal`). No se guarda,
  se borra al cambiar de ciclo o recargar, y no toca los gastos, `totalBal` ni los reportes. En el celular la lista se arma sin el ojo.
