import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages sirve el sitio en https://<usuario>.github.io/<repositorio>/, así que
// los recursos deben pedirse bajo /<repositorio>/. El workflow define VITE_BASE_PATH
// con el nombre del repositorio; en local se usa "./" (rutas relativas), que también
// funciona en cualquier subcarpeta porque la app no usa rutas internas.
export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  plugins: [react()],
});
