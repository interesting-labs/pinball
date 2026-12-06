import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Two pages: the SHIP IT! table (index.html) and the starter table (starter.html).
const page = (file) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  build: {
    rollupOptions: {
      input: { main: page('index.html'), starter: page('starter.html') },
    },
  },
});
