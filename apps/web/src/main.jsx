import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Root from './app/Root.jsx';
import './styles.css';
import './app/app.css';
import './search/search.css';
import './app/desk.css';
import './editor/desk.css';

// El service worker guarda las imágenes y las fuentes del almacenamiento sin la firma en la clave (public/sw.js).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
