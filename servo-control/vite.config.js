import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { storageMiddleware } from './server/storage.js';

const file = process.env.BHAIPED_LIBRARY_FILE || fileURLToPath(new URL('./data/library.json', import.meta.url));
export default defineConfig({
  build: { target: 'es2022' },
  plugins: [{
    name: 'pose-library',
    configureServer(server) { server.middlewares.use(storageMiddleware(file)); },
    configurePreviewServer(server) { server.middlewares.use(storageMiddleware(file)); },
  }],
});
