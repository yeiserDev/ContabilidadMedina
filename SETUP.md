# Conta Medina — App + Backend en Next.js (Fase 1)

Proyecto **único** (frontend + backend en el mismo Next.js) para desplegar fácil en Vercel.
La base de datos sigue siendo el **mismo Firebase Realtime Database** (tu historial NO se toca).

## Estructura

```
/ (raíz = proyecto Next.js)
├─ public/            ← tu app actual (index.html, app.js, styles.css, sw.js, ...)
│                       se sirve en la raíz "/"
├─ app/api/comprobantes/
│  ├─ route.ts        ← POST: sube imagen comprimida a tu Drive (requiere login email)
│  └─ [id]/route.ts   ← GET: sirve la imagen (proxy desde Drive)
├─ lib/               ← drive.ts, verifyToken.ts (jose), cors.ts, firebaseClient.ts
├─ next.config.ts     ← rewrite "/" → "/index.html"
└─ .env.local         ← credenciales (NO se sube a git)
```

Como app y backend están en el **mismo origen**, las llamadas son relativas
(`/api/comprobantes`) y **no hace falta CORS ni BACKEND_URL**.

## 1. Variables de entorno (.env.local)

Copia `.env.example` → `.env.local` y rellena:

- **`NEXT_PUBLIC_FIREBASE_*`** — valores de tu `firebase-config.js` (públicos). Ya prellenados.
- **Google Drive (OAuth2 de tu cuenta — los 15 GB):**
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `DRIVE_FOLDER_ID`.
  - El refresh token se obtiene en [OAuth Playground](https://developers.google.com/oauthplayground)
    (usa tus propias credenciales, scope `https://www.googleapis.com/auth/drive`).

> El login se verifica con las **claves públicas de Google** (`jose`). La integración de Apple Pay sí usa una cuenta de servicio para guardar cuando la app está cerrada.

## 2. Correr en local

```bash
npm install
npm run dev
```
Abre http://localhost:3000 — se sirve tu app, y el backend está en `/api/comprobantes`.

## 3. Desplegar en Vercel (un solo proyecto)

Opción A — desde GitHub (recomendada):
1. Sube el repo a GitHub.
2. En Vercel → **Add New Project** → importa el repo. Detecta Next.js solo.
3. **Settings → Environment Variables**: carga todas las de `.env.local`
   (las `NEXT_PUBLIC_FIREBASE_*` + las `GOOGLE_*` + `DRIVE_FOLDER_ID`).
4. Deploy.

Opción B — CLI:
```bash
npx vercel          # vincula
npx vercel --prod   # despliega
```

Tras desplegar, tu app y el backend viven en la misma URL de Vercel. Inicia sesión
y sube un comprobante: debe aparecer en tu carpeta de Drive y verse en la app.

## 4. Tarjeta de crédito (lectura de correos de Scotiabank)

Ver [`docs/tarjeta-correos.md`](docs/tarjeta-correos.md): activar la API de Gmail, generar
`GMAIL_REFRESH_TOKEN` con el scope `gmail.readonly` y definir `CARD_ALLOWED_EMAILS`.

## 5. Registrar pagos de Apple Pay con Atajos

En el despliegue HTTPS, define `FIREBASE_SERVICE_ACCOUNT` junto a
`NEXT_PUBLIC_FIREBASE_PROJECT_ID` y `NEXT_PUBLIC_FIREBASE_DATABASE_URL`. Usa el JSON
de una cuenta de servicio de ese proyecto Firebase con acceso de lectura y
escritura en Realtime Database. Se admite JSON en una línea o codificado en Base64.
La creación y la revocación de claves usan la sesión de Firebase del usuario y
los permisos existentes de escritura en `contacontrol`.

1. Inicia sesión en la versión publicada de Conta Medina. En la vista **Cuenta**, abre **Privacidad → Apple Pay en iPhone** (en móvil, desde **Rubros**) y toca **Generar clave**. Copia la URL y la clave antes de cerrar la ventana.
2. En **Atajos** crea una automatización personal para **Wallet (Cartera) → Cuando se acerca una tarjeta o pase**. Selecciona las tarjetas con las que pagas en soles. En iOS 27, entra en **Biblioteca → Automatización → +** y selecciona **Editor** si aparece la pantalla para describir un atajo. En versiones anteriores, entra en **Automatización → +** y selecciona **Ejecutar inmediatamente**.
3. Añade **Fecha actual** y **Formatear fecha**. Elige **ISO 8601** y activa **Incluir hora** para que el resultado incluya fecha, hora y zona horaria.
4. Añade **Obtener contenido de URL**, pega la URL copiada de Conta Medina y selecciona el método **POST**. En **Cabeceras** agrega `Authorization` con el valor `Bearer TU_CLAVE`, incluido el espacio. En **Cuerpo de la solicitud**, selecciona **JSON** y agrega estos campos de tipo **Texto**.

   | Campo | Valor |
   | --- | --- |
   | `amount` | Variable de Wallet **Transacción → Importe** |
   | `merchant` | Variable de Wallet **Transacción → Comercio** |
   | `currency` | `PEN` |
   | `occurredAt` | Variable **Fecha formateada** del paso anterior |

   Para seleccionar un dato de Wallet, toca **Seleccionar variable**, elige la
   ficha **Transacción** que aparece debajo del activador en iOS 27
   (**Entrada del atajo** en versiones anteriores), y toca la ficha en el campo
   para elegir su propiedad.
5. Si aparece la opción **Permitir ejecución con el dispositivo bloqueado** en la información del atajo, actívala. Guarda y comprueba que tu próxima compra presencial se vea en el historial. Si iOS pide permiso para conectarse al dominio de Conta Medina, concédelo en el iPhone.

Conta Medina guarda el pago como gasto en soles con método **Apple Pay**. Busca
un rubro que ya se haya usado para el mismo comercio. Los comercios sin
coincidencia quedan en **Por clasificar**. El servidor ignora un reenvío con la
misma hora, importe y comercio de la misma cuenta. Si cambias o desactivas la
clave desde Conta Medina, la clave anterior deja de aceptar pagos.

[Activador de Wallet en Atajos](https://support.apple.com/es-us/guide/shortcuts/apd65c67538a/ios) · [Solicitudes HTTP desde Atajos](https://support.apple.com/en-lamr/guide/shortcuts/apd58d46713f/ios)

El registro directo de esta sección aparece en **Cuenta**. El atajo por correo de la sección anterior sigue importando consumos a **Tarjeta**.

## 6. Importar yapeos enviados desde Gmail

Puedes usar la conexión de Gmail de Tarjeta si el buzón coincide. Si los avisos
llegan a otro Gmail, genera un refresh token con el mismo cliente OAuth de Gmail,
el permiso `gmail.readonly` y la cuenta donde llegan los yapeos. Guarda ese token
como `YAPE_GMAIL_REFRESH_TOKEN` en Vercel. Conserva `GMAIL_REFRESH_TOKEN` para
Tarjeta.

En Vercel,
configura `YAPE_EMAIL_SENDER` con el remitente de Yape, `YAPE_EMAIL_MAILBOX`
con la dirección del buzón conectado y `YAPE_EMAIL_START_AT` con la fecha y hora
ISO 8601 desde la que quieres importar. Configura `CRON_SECRET` como secreto de
producción. Para pausar el importador de Yape, configura
`YAPE_EMAIL_SYNC_ENABLED=false` y despliega de nuevo.

Cuando el importador está activo, Vercel lo revisa una vez al día entre las 9 y las 10 p. m. de Lima. También
busca avisos al abrir Conta Medina con una sesión autorizada para Gmail, con
cinco minutos entre revisiones. Solo se guardan avisos autenticados de yapeos
enviados. Cuenta usa la nota como descripción si el aviso la incluye. En los
demás casos usa el destinatario. Los importes se extraen directamente del correo. Los movimientos
guardados anteriormente y los correos de abonos quedan fuera de la importación.

[Notificaciones de yapeos enviados](https://www.yape.com.pe/preguntas-frecuentes/sobre-tu-cuenta-yape/como-recibo-un-correo-de-aviso-cada-vez-que-envie-un-yapeo)

## 7. Guardar un yapeo con el toque posterior del iPhone

1. En Conta Medina, inicia sesión. En **Rubros → Privacidad → Yape en iPhone**, genera una clave si todavía no tienes una.
2. Descarga **Guardar gasto**, ábrelo en Atajos y pega tu clave de Yape al agregarlo.
3. Ve a **Configuración → Accesibilidad → Tocar → Toque posterior → Toque doble** y elige **Guardar gasto**.
4. Con la constancia en pantalla, toca dos veces la parte posterior del iPhone. Solo pide el rubro si la persona es nueva o tuvo rubros distintos. Si iOS lo solicita, permite la conexión a Conta Medina.

El atajo anterior, **Guardar en Cuenta con comprobante**, sigue disponible y pide el rubro siempre: lee la captura en el iPhone y muestra los rubros actuales de Cuenta. También se puede abrir desde **Compartir** en la constancia. Si hay una nota, Cuenta la usa como descripción. El número de operación evita duplicados. Puedes usar el atajo sobre una constancia ya registrada para asignarle un rubro si aún figura **Por clasificar**. Puedes reemplazar o desactivar la clave desde **Yape en iPhone**.

La imagen se guarda en el Drive de Cuenta y aparece como **Comprobante** en el gasto al iniciar sesión con una cuenta autorizada. `YAPE_EVIDENCE_ALLOWED_EMAILS` permite dar acceso de solo lectura a las constancias. Repite el atajo sobre la constancia original de un yapeo ya guardado para adjuntar la imagen al gasto existente.

El mismo atajo admite constancias BCP en soles de cargos a comercios, transferencias enviadas y transferencias entre tus cuentas. Elegir un rubro registra el gasto con el comprobante. Cancela la selección si se trata de un traslado que no quieres registrar.

El archivo de distribución está firmado. Para actualizarlo, genera el flujo con `python scripts/build-yape-shortcut.py nombre.unsigned.shortcut` y vuelve a firmarlo antes de sustituir `public/Guardar en Cuenta con comprobante.shortcut`.
