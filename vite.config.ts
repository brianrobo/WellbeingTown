import { defineConfig } from 'vite';
// host: true also serves the local network, so tablets on the same Wi-Fi can connect.
export default defineConfig({ base: './', server: { host: true, port: 5190, strictPort: true }, preview: { host: true, port: 4190 }, worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
