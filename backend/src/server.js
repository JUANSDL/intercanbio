import 'dotenv/config';
import { createApp } from './app.js';
import { createSmsSender } from './sms.js';

const sender = createSmsSender(process.env);
const app = createApp(process.env, { sender });
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`API del intercambio escuchando en http://localhost:${port}`);
  console.log(`Modo SMS: ${sender.mode}${sender.mode === 'disabled' ? ' (faltan credenciales de Twilio)' : ''}`);
  console.log(`Orígenes permitidos: ${process.env.ALLOWED_ORIGIN || '(solo localhost)'}`);
  if (!process.env.ACCESS_KEY) {
    console.log('Aviso: ACCESS_KEY está vacía; cualquiera con la URL de la API podría enviar SMS con tu cuenta.');
  }
});
