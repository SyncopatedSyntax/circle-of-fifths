import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const BUILD_ID = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export default defineConfig({
  // Served under /circle on the unified domain (Vercel multi-zone).
  base: '/circle/',
  // Build stamp shown in Settings → About, so an update can be seen to have landed.
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [react()],
});
