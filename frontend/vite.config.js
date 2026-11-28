import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The backend only accepts this origin (CLIENT_URL in backend/.env), so keep the port fixed.
  server: { port: 5173, strictPort: true },
})
