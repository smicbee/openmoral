import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// emptyOutDir: false keeps the hashed chunks of the previous deploy, so tabs that are still open can lazy-load
// jsPDF/pptxgenjs/icons after an update; scripts/prune-assets.mjs removes chunks older than 14 days.
export default defineConfig({ plugins: [react()], build: { chunkSizeWarningLimit: 2500, emptyOutDir: false }, server: { proxy: { '/api': 'http://127.0.0.1:3041', '/uploads': 'http://127.0.0.1:3041', '/ws': { target: 'ws://127.0.0.1:3041', ws: true } } } });
