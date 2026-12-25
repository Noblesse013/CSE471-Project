import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// The theme's two fonts, served from this app (no Google Fonts request). Baloo Da 2 covers both
// Bangla and English; Bungee is the display face. Browsers only download the scripts a page uses.
import '@fontsource/baloo-da-2/400.css'
import '@fontsource/baloo-da-2/500.css'
import '@fontsource/baloo-da-2/600.css'
import '@fontsource/baloo-da-2/700.css'
import '@fontsource/baloo-da-2/800.css'
import '@fontsource/bungee/400.css'
import './index.css'
import App from './App.jsx'
import { installTilt3d } from './lib/tilt3d.js'
import { installLanguage } from './i18n/language.js'

installTilt3d()
installLanguage()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
