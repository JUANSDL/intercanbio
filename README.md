# Intercambio de regalos por WhatsApp o SMS

Aplicación para organizar el intercambio de regalos de la familia: anotas a los participantes con su celular, defines restricciones ("a Ana no le puede tocar Beto"), y el sorteo le da a cada persona su resultado de una de dos formas:

- **Liga privada por WhatsApp (gratis, sin Twilio).** La página crea una liga por persona y la mandas con el botón "Mandar por WhatsApp". Al abrirla, cada quien ve solo a quién le regala.
- **SMS automático con Twilio (de paga).** El servidor manda un SMS a cada celular.

En ambos casos **nadie ve los resultados**: ni la página, ni quien organiza, ni los logs del servidor.

```
intercanbio/
├── frontend/                  React + Vite → GitHub Pages
├── backend/                   Node.js + Express + Twilio → Render / Railway / tu PC con túnel
├── .github/workflows/deploy.yml   Publica el frontend al hacer push a main
└── render.yaml                Blueprint opcional para Render
```

## Ligas privadas por WhatsApp (gratis)

1. Prueba el sorteo y pulsa **Realizar sorteo y crear ligas** (`POST /api/links`). El servidor hace las mismas revisiones que para los SMS (sin Twilio) y, si algo no cuadra, no crea ninguna liga.
2. Para cada integrante, la página muestra **Mandar por WhatsApp**: abre WhatsApp con el mensaje y la liga ya escritos para su número. Las ligas de los niños sin celular van al WhatsApp de quien los cuida.
3. Cada quien abre su liga, confirma que es para él o ella y ve a quién le regala, con presupuesto, fecha y notas.

Cómo se protege el secreto:

- Cada resultado se cifra con su propia llave (AES-256-GCM) y la llave va en la liga después del `#` (`…/intercanbio/#ver=<id>.<datos>.<llave>`). Esa parte nunca se manda a GitHub Pages ni al servidor: el resultado se descifra en el teléfono de quien abre la liga.
- El servidor **no guarda resultados ni llaves**. Solo registra en `backend/data/ligas.json` (ignorado por git) los nombres y cuándo se abrió cada liga, para que veas en "Ver quién ya la abrió" cuántos faltan.
- Si alguien abre una liga antes que su dueño, al dueño le aparece "Esta liga ya se había abierto antes (fecha)". Quien organiza puede mandar las ligas, pero no debe abrirlas.
- Las ligas funcionan aunque el servidor esté apagado; solo el registro de quién ya abrió necesita que esté encendido.

## Cómo funciona (SMS)

| Paso | Qué pasa |
| --- | --- |
| Probar sorteo | `POST /api/dry-run`. Hace todas las revisiones de abajo sin enviar nada, sin guardar nada y sin devolver asignaciones. El botón de enviar solo se activa cuando esta prueba sale bien y no se ha cambiado nada después. |
| Realizar sorteo | `POST /api/draw`. Vuelve a hacer todas las revisiones; si alguna falla responde `422` y **no envía ningún SMS**. Si todo cuadra, envía un SMS por persona (500 ms entre cada uno) y responde solo con el estado de cada envío, las revisiones superadas y un `drawId`. |
| Reintentar fallidos | `POST /api/draw/:id/retry`. Reenvía solo a quienes faltan, con el mismo resultado del sorteo. Permite corregir el número de esas personas (se valida otra vez, también con Twilio). |
| Comprobar entrega | `GET /api/draw/:id?refresh=1`. Pregunta a Twilio si los SMS llegaron o si el operador los rechazó. |
| Terminar | `DELETE /api/draw/:id`. Borra el sorteo de la memoria del servidor. |

El sorteo:

- Mezcla con Fisher-Yates (con aleatoriedad criptográfica) y reintenta hasta 1000 veces hasta que nadie se saque a sí mismo, cada quien reciba un solo regalo y se respeten todas las restricciones.
- Si en 1000 mezclas no encuentra combinación, hace una búsqueda completa (emparejamiento bipartito): si existe alguna combinación la usa, y si no existe responde con un error claro. Antes de sortear también detecta casos evidentes, como "Ana no tiene a nadie a quien regalarle".
- Pide al menos 3 participantes (con 2, cada uno sabría quién le tocó al otro).

Integrantes sin celular (p. ej. niños): al agregarlos se marca "No tiene celular" y se elige a quién le llega su mensaje (alguien con celular propio, como su mamá). Ese SMS dice "¡Hola Lupe! Este mensaje es para Mateo… A Mateo le tocó regalarle a: …". Como esa persona verá a quién le regala el niño, el sorteo agrega una restricción automática para que **a ese niño nunca le toque regalarle a ella** y no se le arruine su sorpresa.

Revisiones antes de enviar (si cualquiera falla, no sale ningún SMS):

1. Datos: nombres sin repetir y cada celular de una sola persona (no se permiten números repetidos, porque esa persona vería dos resultados; para niños sin celular se usa la opción de arriba), en formato internacional.
2. Resultado del sorteo, revisado de forma independiente al algoritmo: cada integrante regala exactamente una vez, cada integrante recibe exactamente un regalo (sin duplicados), nadie se tocó a sí mismo y se respetan todas las restricciones.
3. Hay un mensaje listo para cada integrante.
4. Twilio: la cuenta está activa, el número remitente es de tu cuenta, Twilio confirma que cada celular es un número válido (Lookup v2, validación básica gratuita) y, si la cuenta es de prueba, que todos los números estén verificados.

Si durante el envío aparece un error que afectaría a todos (credenciales, número remitente, límite de Twilio), el envío se detiene y el resto queda pendiente para reintentar. Al terminar, la página muestra "¡Sorteo completado! Los N integrantes fueron sorteados sin duplicados y los N SMS se enviaron sin errores" solo cuando todo salió bien; si falta alguno, dice cuántos y por qué.

Sobre el anonimato:

- Las asignaciones solo viven en la memoria del servidor, para poder reintentar envíos. Se borran al pulsar "Terminar y borrar del servidor", al vencer el plazo (`DRAW_TTL_HOURS`, 24 h por defecto) o al reiniciarse el servidor.
- La API nunca devuelve quién le tocó a quién y los logs solo dicen `Enviado a Ana` o `Error al enviar a Beto (código 21211)`. Las pruebas automáticas (`npm test`) verifican ambas cosas.
- Quien tiene acceso a la consola de Twilio sí puede leer los mensajes enviados (Monitor > Logs > Messaging). Si quien organiza también participa, que no la abra, o que otra persona administre la cuenta de Twilio.

---

## 1. Configurar Twilio

1. Crea una cuenta en <https://www.twilio.com/try-twilio>.
2. En la consola, consigue un número: **Phone Numbers > Manage > Buy a number**, con la capacidad **SMS**. Un número de EE. UU. sirve para enviar a México.
3. Activa el país de destino: **Messaging > Settings > Geo permissions** y marca **Mexico** (y cualquier otro país donde tengas familia).
4. Copia de la página principal de la consola el **Account SID** y el **Auth Token**.

Si tu cuenta está en modo de prueba (trial):

- Solo puedes enviar a números verificados: agrégalos en **Phone Numbers > Manage > Verified Caller IDs**.
- Los mensajes llegan con el prefijo "Sent from your Twilio trial account".
- Para la familia completa conviene actualizar la cuenta (Upgrade) con un saldo pequeño.

Costo: el mensaje lleva acentos, así que se envía en Unicode (70 caracteres por segmento) y normalmente ocupa 3 segmentos. La página muestra cuántos segmentos ocupará con tus notas. Consulta el precio por segmento de tu país en <https://www.twilio.com/sms/pricing>.

Formato de los teléfonos: internacional (E.164). Para México, `+52` seguido de los 10 dígitos, sin el antiguo `1` (`+52 55 1234 5678`). En la página puedes escribir solo los 10 dígitos y elegir la lada del país.

### Variables de entorno del backend

Copia `backend/.env.example` a `backend/.env` y rellénalo:

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `TWILIO_ACCOUNT_SID` | Sí | Account SID de Twilio (`AC…`). |
| `TWILIO_AUTH_TOKEN` | Sí | Auth Token de Twilio. |
| `TWILIO_PHONE_NUMBER` | Sí | Tu número de Twilio en E.164, p. ej. `+15551234567`. |
| `PORT` | No | Puerto local (3000 por defecto). Render y Railway lo ponen solos. |
| `ALLOWED_ORIGIN` | Sí, en producción | Orígenes que pueden usar la API, separados por coma. Para GitHub Pages es `https://tu-usuario.github.io`, **sin** el nombre del repositorio ni `/` final. `localhost` siempre está permitido. |
| `ACCESS_KEY` | Muy recomendable | Clave que escribes en la página para poder sortear. Sin ella, cualquiera que descubra la URL del backend podría mandar SMS con tu saldo. |
| `SMS_MODE` | No | `mock` simula los envíos sin gastar saldo; los números que terminan en `0000` fallan a propósito para probar los reintentos. |
| `DRAW_TTL_HOURS` | No | Horas que se guarda un sorteo para reintentar (24). |
| `LINKS_FILE` | No | Archivo del registro de ligas abiertas (`backend/data/ligas.json`). Solo guarda nombres y fechas. |
| `LINK_TTL_DAYS` | No | Días que se guarda ese registro (60). |
| `MAX_PARTICIPANTS` | No | Máximo de participantes por sorteo (60). |
| `RATE_LIMIT_MAX` | No | Peticiones de escritura por IP cada 15 minutos (30). |

> El Auth Token es secreto: nunca lo pongas en el frontend, en `render.yaml` ni en un commit. `.env` ya está en `.gitignore`.

---

## 2. Probar todo en tu computadora

Requisitos: Node.js 20 o superior.

```bash
# Terminal 1: backend
cd backend
npm install
cp .env.example .env      # y rellénalo (o pon SMS_MODE=mock para probar sin Twilio)
npm start                 # http://localhost:3000
```

```bash
# Terminal 2: frontend
cd frontend
npm install
npm run dev               # http://localhost:5173
```

En la página abre **Servidor**, escribe `http://localhost:3000`, la clave de `ACCESS_KEY` si la definiste, y pulsa **Comprobar conexión**.

Pruebas del backend (sorteo, restricciones, CORS, reintentos y que nada filtre resultados):

```bash
cd backend
npm test
```

---

## 3. Publicar el frontend en GitHub Pages

1. Sube el repositorio a GitHub (rama `main`).
2. En el repositorio: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
3. (Opcional) Define la URL del backend para que la página ya la traiga: **Settings > Secrets and variables > Actions > Variables > New repository variable**, nombre `VITE_API_URL`, valor p. ej. `https://intercambio-api.onrender.com`. Si no la defines, se pega en la página en **Servidor**.
4. Haz push a `main` (o ejecuta el workflow a mano desde **Actions > Publicar frontend en GitHub Pages > Run workflow**).

El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) se ejecuta en cada push a `main` que cambie `frontend/`: instala dependencias, compila con `VITE_BASE_PATH=/<nombre-del-repo>/` (lo que GitHub Pages necesita para servir en `https://tu-usuario.github.io/<repo>/`) y publica `frontend/dist`.

Al terminar, la página queda en `https://tu-usuario.github.io/<nombre-del-repo>/`. Recuerda poner `https://tu-usuario.github.io` en `ALLOWED_ORIGIN` del backend.

Alternativa sin Actions: `cd frontend && npm run deploy` compila con rutas relativas y sube `dist/` a la rama `gh-pages` con el paquete `gh-pages`. En ese caso elige **Source: Deploy from a branch > gh-pages**. Para incluir la URL del backend, crea antes `frontend/.env` con `VITE_API_URL=…`.

---

## 4. Levantar el backend

### Opción A: en tu computadora con un túnel (rápido, sin desplegar)

Ideal para hacer el sorteo una sola vez. El backend corre en tu PC y un túnel le da una URL pública con HTTPS para que la página de GitHub Pages lo alcance.

1. Arranca el backend (`cd backend && npm start`).
2. Abre un túnel al puerto 3000 con **una** de estas herramientas:

   **Cloudflare Tunnel** (sin cuenta):

   ```bash
   # Windows: winget install --id Cloudflare.cloudflared    macOS: brew install cloudflared
   cloudflared tunnel --url http://localhost:3000
   ```

   Muestra una URL como `https://palabras-al-azar.trycloudflare.com`.

   **ngrok** (requiere cuenta gratuita y `ngrok config add-authtoken <token>`):

   ```bash
   # Windows: winget install ngrok.ngrok    macOS: brew install ngrok
   ngrok http 3000
   ```

   Muestra una URL como `https://abcd-1234.ngrok-free.app`. La página ya envía la cabecera que evita la pantalla de aviso de ngrok.

3. Pega esa URL en la página, en **Servidor > Dirección del servidor**, y pulsa **Comprobar conexión**.
4. Mantén abiertos el backend y el túnel hasta terminar los reintentos: si los cierras, el sorteo se borra de la memoria.

Como la URL del túnel cambia cada vez, no hace falta tocar `ALLOWED_ORIGIN` por ella: lo que cuenta es el origen de la página (`https://tu-usuario.github.io`, o `localhost` si usas `npm run dev`).

### Opción B: Render (gratis)

Con el blueprint:

1. En <https://dashboard.render.com>: **New > Blueprint** y elige tu repositorio. Render lee [`render.yaml`](render.yaml).
2. Rellena `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` y `ALLOWED_ORIGIN`. `ACCESS_KEY` se genera sola: cópiala desde **Environment** del servicio.

O a mano: **New > Web Service**, conecta el repositorio y usa **Root Directory** `backend`, **Build Command** `npm ci`, **Start Command** `npm start`, **Instance Type** Free, y agrega las variables de entorno.

Notas del plan gratuito: el servicio se duerme tras 15 minutos sin uso y tarda cerca de un minuto en despertar (pulsa **Comprobar conexión** antes de sortear). Al dormirse se borra la memoria, así que haz los reintentos poco después del sorteo.

### Opción C: Railway

1. En <https://railway.com>: **New Project > Deploy from GitHub repo**.
2. En el servicio: **Settings > Source > Root Directory** `backend`. Railway detecta Node y usa `npm start`.
3. En **Variables** agrega las de la tabla de arriba.
4. En **Settings > Networking > Generate Domain** obtienes la URL pública.

Railway ya no tiene plan gratuito permanente (da un crédito de prueba); revisa sus precios actuales.

### ¿Y Vercel?

Se puede, pero no es buena opción para este backend: Vercel ejecuta funciones sin servidor que no comparten memoria entre peticiones, así que el `drawId` para reintentar podría no encontrarse, y el envío con pausas de 500 ms puede rozar el límite de tiempo de la función. Para usarlo habría que guardar los sorteos en una base externa (p. ej. Upstash Redis). Render, Railway o el túnel funcionan sin cambios.

---

## Referencia de la API

Todas las rutas `/api/*` aceptan la cabecera `X-Access-Key` (obligatoria si definiste `ACCESS_KEY`).

| Método y ruta | Cuerpo | Respuesta |
| --- | --- | --- |
| `GET /health` | | `{ ok, smsMode, accessKeyRequired, maxParticipants }` |
| `POST /api/dry-run` | `{ participants, event, channel? }` (`"link"` omite las revisiones de Twilio) | `{ ok, participants, restrictive, message, checks }` o `422 { error, checks }` si algo no cuadra |
| `POST /api/draw` | `{ participants, event }` | `201 { drawId, expiresAt, summary, complete, checks, results }`, o `422 { error, checks }` sin enviar nada |
| `GET /api/draw/:id` | `?refresh=1` consulta la entrega en Twilio | igual que arriba |
| `POST /api/draw/:id/retry` | `{ phones?: { [id]: "+52…" } }` | igual que arriba |
| `DELETE /api/draw/:id` | | `204` |
| `POST /api/links` | `{ participants, event }` | `201 { drawId, summary, checks, results }`; cada resultado trae `linkId`, `sealed` (resultado cifrado + llave) y `whatsapp`, que el servidor no guarda. `422` sin crear nada si algo no cuadra |
| `GET /api/links/:id` | | Estado de cada liga (`ready` u `opened`, con `openedAt`), sin ligas |
| `DELETE /api/links/:id` | | `204` |
| `POST /api/open/:linkId` | (sin clave de acceso) | La llama la página de la liga al revelar el resultado: `{ firstOpen, openedAt }` |

```json
{
  "participants": [
    { "id": "a1", "name": "Ana", "phone": "+525511111111", "exclusions": ["b2"] },
    { "id": "b2", "name": "Beto", "phone": "+525522222222", "exclusions": ["a1"] },
    { "id": "c3", "name": "Caro", "phone": "+525533333333", "exclusions": [] }
  ],
  "event": { "budget": "$500 MXN", "date": "2026-12-24", "notes": "En casa de la abuela a las 8." }
}
```

`exclusions` son los `id` de las personas a quienes ese participante no puede regalarle. Para alguien sin celular se manda `guardianId` (el `id` de quien recibe su mensaje) en lugar de `phone`. Cada elemento de `results` es `{ id, name, phone (enmascarado), status, error, errorCode, attempts }`, con `status` = `sent`, `delivered`, `failed` o `pending`.

Mensaje que recibe cada persona (las partes vacías se omiten):

> ¡Hola Ana! Ya se realizó el sorteo del intercambio familiar. Te tocó regalarle a: Caro. Presupuesto: $500 MXN. Fecha: 24 de diciembre de 2026. En casa de la abuela a las 8.

---

## Solución de problemas

| Síntoma | Causa probable |
| --- | --- |
| "No se pudo conectar con el servidor" | URL mal escrita, backend apagado, túnel cerrado, o el origen de la página no está en `ALLOWED_ORIGIN` (revisa que sea `https://tu-usuario.github.io`, sin ruta). |
| La página publicada sale en blanco | GitHub Pages no está en **Source: GitHub Actions**, o el workflow falló (pestaña **Actions**). |
| "Clave de acceso incorrecta" | La clave de la página no coincide con `ACCESS_KEY` del backend. |
| "Twilio no está configurado" | Faltan `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` o `TWILIO_PHONE_NUMBER`. |
| Error 21608 | Cuenta trial: verifica el número del destinatario o actualiza la cuenta. |
| Error 21408 | Activa el país en **Messaging > Settings > Geo permissions**. |
| "Enviado" pero no llega | Pulsa **Comprobar entrega** después de un par de minutos: si el operador lo filtró aparecerá como fallido y podrás reintentar. |
| "Este sorteo ya no está en el servidor" | El servidor se reinició o se durmió (Render gratis). Los reintentos ya no son posibles; habría que sortear de nuevo y avisar a la familia que solo vale el último mensaje. |
