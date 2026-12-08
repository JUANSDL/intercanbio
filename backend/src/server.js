import 'dotenv/config';
import { createApp } from './app.js';

const app = createApp(process.env);
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`API del intercambio escuchando en http://localhost:${port}`);
  console.log(`Orígenes permitidos: ${process.env.ALLOWED_ORIGIN || '(solo localhost)'}`);
});
