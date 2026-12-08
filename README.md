# Intercambio de regalos por WhatsApp

Aplicación para organizar el intercambio de regalos de la familia: anotas a los participantes con su número de WhatsApp, defines restricciones ("a Ana no le puede tocar Beto") y el sorteo crea **una liga privada por persona**. La mandas con el botón "Mandar por WhatsApp" y, al abrirla, cada quien abre un regalo animado y ve solo a quién le regala. **Nadie ve los resultados**: ni la página, ni quien organiza, ni el servidor. Es gratis: no usa SMS ni servicios de paga.

```
intercanbio/
├── frontend/                  React + Vite → GitHub Pages
├── backend/                   Node.js + Express → tu PC con túnel / Render / Railway
├── .github/workflows/deploy.yml   Publica el frontend al hacer push a main
└── render.yaml                Blueprint opcional para Render
```

## Cómo funciona

1. **Probar sorteo** (`POST /api/dry-run`): hace todas las revisiones de abajo sin guardar nada ni devolver resultados. El botón de sortear solo se activa cuando esta prueba sale bien y no se ha cambiado nada después.
2. **Realizar sorteo y crear ligas** (`POST /api/links`): vuelve a revisar todo; si algo no cuadra responde `422` y **no crea ninguna liga**. Mientras tanto, la página muestra los nombres revolviéndose y luego "sellándose" como regalos.
3. **Mandar por WhatsApp**: para cada integrante, la página abre WhatsApp (`wa.me`) con el mensaje y la liga ya escritos para su número. También se puede copiar el mensaje.
4. Cada quien abre su liga: confirma que es para él o ella, abre el regalo y ve a quién le regala, con presupuesto, fecha y notas.
5. **Ver quién ya la abrió** (`GET /api/links/:id`): muestra cuántos ya vieron su resultado, sin mostrar cuál.

El sorteo:

- Mezcla con Fisher-Yates (con aleatoriedad criptográfica) y reintenta hasta 1000 veces hasta que nadie se saque a sí mismo, cada quien reciba un solo regalo y se respeten todas las restricciones.
- Si en 1000 mezclas no encuentra combinación, hace una búsqueda completa (emparejamiento bipartito): si existe alguna combinación la usa, y si no existe responde con un error claro. Antes de sortear también detecta casos evidentes, como "Ana no tiene a nadie a quien regalarle".
- Pide al menos 3 participantes (con 2, cada uno sabría quién le tocó al otro).

Integrantes sin WhatsApp (p. ej. niños): al agregarlos se marca "No tiene WhatsApp" y se elige a quién le llega su liga (alguien con número propio, como su mamá). La liga dice "Esta liga es para Mateo" y el mensaje "¡Hola Lupe! Esta liga es para Mateo…". Como esa persona verá a quién le regala el niño, el sorteo agrega una restricción automática para que **a ese niño nunca le toque regalarle a ella**.

Revisiones antes de crear las ligas (si cualquiera falla, no se crea ninguna):

1. Datos: nombres sin repetir y cada número de una sola persona (si dos compartieran número, una vería el resultado de la otra), en formato internacional.
2. Resultado del sorteo, revisado de forma independiente al algoritmo: cada integrante regala exactamente una vez, cada integrante recibe exactamente un regalo (sin duplicados), nadie se tocó a sí mismo y se respetan todas las restricciones.
3. A ningún niño le tocó regalarle a quien recibe su liga.
4. Cada integrante tiene su propia liga cifrada.

Cómo se protege el secreto:

- Cada resultado se cifra con su propia llave (AES-256-GCM) y la llave va en la liga después del `#` (`…/intercanbio/#ver=<id>.<datos>.<llave>`). Esa parte nunca se manda a GitHub Pages ni al servidor: el resultado se descifra en el teléfono de quien abre la liga.
- El servidor **no guarda resultados, llaves ni teléfonos**. Solo registra en `backend/data/ligas.json` (ignorado por git) los nombres y cuándo se abrió cada liga. Las ligas se le entregan una sola vez a la página que hizo el sorteo, que las guarda en ese navegador hasta que pulsas "Terminar".
- Si alguien abre una liga antes que su dueño, al dueño le aparece "Esta liga ya se había abierto antes (fecha)…". Quien organiza manda las ligas pero no debe abrirlas.
- Las ligas funcionan aunque el servidor esté apagado; solo el registro de quién ya abrió necesita que esté encendido.
- Los logs solo dicen `[ligas] <id>: 7 ligas creadas` o `[ligas] Ana abrió su liga`. Las pruebas automáticas (`npm test`) verifican que ni la API, ni el archivo, ni los logs revelen resultados o teléfonos.

---

## 1. Probar todo en tu computadora

Requisitos: Node.js 20 o superior.

```bash
# Terminal 1: backend
cd backend
npm install
cp .env.example .env      # opcional: ALLOWED_ORIGIN y límites
npm start                 # http://localhost:3000
```

```bash
# Terminal 2: frontend
cd frontend
npm install
npm run dev               # http://localhost:5173
```

En la página abre **Servidor**, escribe `http://localhost:3000` y pulsa **Comprobar conexión**.

Pruebas del backend (sorteo, restricciones, niños sin WhatsApp, ligas cifradas, CORS y que nada filtre resultados):

```bash
cd backend
npm test
```

### Variables de entorno del backend

Todas son opcionales. Copia `backend/.env.example` a `backend/.env` para cambiarlas.

| Variable | Descripción |
| --- | --- |
| `PORT` | Puerto local (3000 por defecto). Render y Railway lo ponen solos. |
| `ALLOWED_ORIGIN` | Orígenes que pueden usar la API, separados por coma. Para GitHub Pages es `https://tu-usuario.github.io`, **sin** el nombre del repositorio ni `/` final. `localhost` siempre está permitido. |
| `LINKS_FILE` | Archivo del registro de ligas abiertas (`backend/data/ligas.json`). Solo guarda nombres y fechas. |
| `LINK_TTL_DAYS` | Días que se guarda ese registro (60). |
| `MAX_PARTICIPANTS` | Máximo de participantes por sorteo (60). |
| `RATE_LIMIT_MAX` | Sorteos y pruebas por IP cada 15 minutos (30). |

No hace falta clave de acceso: el servidor no guarda nada secreto ni cuesta dinero, cada sorteo se identifica con un id aleatorio que solo conoce la página que lo hizo, y las peticiones están limitadas por IP.

---

## 2. Publicar el frontend en GitHub Pages

1. Sube el repositorio a GitHub (rama `main`).
2. En el repositorio: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
3. (Opcional) Define la URL del backend para que la página ya la traiga: **Settings > Secrets and variables > Actions > Variables > New repository variable**, nombre `VITE_API_URL`, valor p. ej. `https://intercambio-api.onrender.com`. Si no la defines, se pega en la página en **Servidor**.
4. Haz push a `main` (o ejecuta el workflow a mano desde **Actions > Publicar frontend en GitHub Pages > Run workflow**).

El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) se ejecuta en cada push a `main` que cambie `frontend/`: instala dependencias, compila con `VITE_BASE_PATH=/<nombre-del-repo>/` (lo que GitHub Pages necesita para servir en `https://tu-usuario.github.io/<repo>/`) y publica `frontend/dist`.

Al terminar, la página queda en `https://tu-usuario.github.io/<nombre-del-repo>/`. Recuerda poner `https://tu-usuario.github.io` en `ALLOWED_ORIGIN` del backend.

Alternativa sin Actions: `cd frontend && npm run deploy` compila con rutas relativas y sube `dist/` a la rama `gh-pages` con el paquete `gh-pages`. En ese caso elige **Source: Deploy from a branch > gh-pages**. Para incluir la URL del backend, crea antes `frontend/.env` con `VITE_API_URL=…`.

---

## 3. Levantar el backend

### Opción A: en tu computadora con un túnel (rápido, sin desplegar)

El backend corre en tu PC y un túnel le da una URL pública con HTTPS para que la página de GitHub Pages lo alcance.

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

Cada liga lleva la dirección del servidor para registrar cuándo se abre. Si reinicias el túnel, la dirección cambia: las ligas ya enviadas se siguen viendo bien, pero ya no se registra quién las abrió. Por eso conviene dejar el túnel encendido mientras la familia abre sus ligas.

Como la URL del túnel cambia cada vez, no hace falta tocar `ALLOWED_ORIGIN` por ella: lo que cuenta es el origen de la página (`https://tu-usuario.github.io`, o `localhost` si usas `npm run dev`).

### Opción B: Render (gratis)

1. En <https://dashboard.render.com>: **New > Blueprint** y elige tu repositorio. Render lee [`render.yaml`](render.yaml).
2. Rellena `ALLOWED_ORIGIN`.

O a mano: **New > Web Service**, conecta el repositorio y usa **Root Directory** `backend`, **Build Command** `npm ci`, **Start Command** `npm start`, **Instance Type** Free.

Notas del plan gratuito: el servicio se duerme tras 15 minutos sin uso y tarda cerca de un minuto en despertar (pulsa **Comprobar conexión** antes de sortear). Su disco no es permanente: al reiniciarse se pierde el registro de quién ya abrió, pero las ligas siguen funcionando.

### Opción C: Railway

1. En <https://railway.com>: **New Project > Deploy from GitHub repo**.
2. En el servicio: **Settings > Source > Root Directory** `backend`. Railway detecta Node y usa `npm start`.
3. En **Variables** agrega `ALLOWED_ORIGIN`.
4. En **Settings > Networking > Generate Domain** obtienes la URL pública.

Railway ya no tiene plan gratuito permanente (da un crédito de prueba); revisa sus precios actuales.

---

## Referencia de la API

| Método y ruta | Cuerpo | Respuesta |
| --- | --- | --- |
| `GET /health` | | `{ ok, maxParticipants }` |
| `POST /api/dry-run` | `{ participants, event }` | `{ ok, participants, restrictive, message, checks }` o `422 { error, checks }` si algo no cuadra |
| `POST /api/links` | `{ participants, event }` | `201 { drawId, expiresAt, summary, complete, checks, results }`; cada resultado trae `linkId`, `sealed` (resultado cifrado + llave), `whatsapp` y `deliversTo`, que el servidor no guarda. `422 { error, checks }` sin crear nada si algo no cuadra |
| `GET /api/links/:id` | | Estado de cada liga (`ready` u `opened`, con `openedAt`), sin ligas ni teléfonos |
| `DELETE /api/links/:id` | | `204` |
| `POST /api/open/:linkId` | | La llama la página de la liga al revelar el resultado: `{ firstOpen, openedAt }` |

```json
{
  "participants": [
    { "id": "a1", "name": "Ana", "phone": "+525511111111", "exclusions": ["b2"] },
    { "id": "b2", "name": "Beto", "phone": "+525522222222", "exclusions": ["a1"] },
    { "id": "c3", "name": "Lupe", "phone": "+525533333333", "exclusions": [] },
    { "id": "d4", "name": "Mateo", "guardianId": "c3", "exclusions": [] }
  ],
  "event": { "budget": "$500 MXN", "date": "2026-12-24", "notes": "En casa de la abuela a las 8." }
}
```

`exclusions` son los `id` de las personas a quienes ese participante no puede regalarle. Para alguien sin WhatsApp se manda `guardianId` (el `id` de quien recibe su liga) en lugar de `phone`.

---

## Solución de problemas

| Síntoma | Causa probable |
| --- | --- |
| "No se pudo conectar con el servidor" | URL mal escrita, backend apagado, túnel cerrado, o el origen de la página no está en `ALLOWED_ORIGIN` (revisa que sea `https://tu-usuario.github.io`, sin ruta). |
| La página publicada sale en blanco | GitHub Pages no está en **Source: GitHub Actions**, o el workflow falló (pestaña **Actions**). |
| "Esta liga no se pudo abrir" | La liga se cortó al copiarla. Vuelve a mandarla con el botón **Mandar por WhatsApp**. |
| No se marca quién ya abrió | El servidor o el túnel estaban apagados, o cambió la dirección del túnel después de crear las ligas. |
| El botón de WhatsApp abre otro número | Revisa el número del integrante (con lada de país). Para México: +52 y 10 dígitos. |
