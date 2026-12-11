import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import App from './App'
import './index.css'
import './e4n-theme.css';
import './public-theme.css';
import { preloadPage } from './boot'
import catalog from './seo/routeCatalog.json'

const start = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </StrictMode>,
)

// Hazır sayfa ekrandaysa kendi kodu inmeden silinmez.
const path = window.location.pathname.replace(/(.)\/$/, '$1')
const page = catalog.find(row => row.path === path)?.component
void (page ? preloadPage(page).catch(() => undefined) : Promise.resolve()).then(start)
