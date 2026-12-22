import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && !loadEnv(mode, import.meta.dirname, 'VITE_').VITE_API_BASE_URL) {
    throw new Error(
      'VITE_API_BASE_URL is not set. A production build needs the address of Django, for example ' +
        'VITE_API_BASE_URL=https://api.example.com (or http://localhost:8000 to try it on this computer).'
    )
  }
  return { plugins: [react()] }
})
