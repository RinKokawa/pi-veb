import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  root: 'web',
  plugins: [vue()],
  build: { outDir: '../dist/public', emptyOutDir: true, target: 'es2022', license: { fileName: 'third-party.txt' } },
});
