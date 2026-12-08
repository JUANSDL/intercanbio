import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Reveal from './components/Reveal.jsx';
import { isRevealLink } from './lib/reveal.js';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>{isRevealLink() ? <Reveal /> : <App />}</StrictMode>,
);
