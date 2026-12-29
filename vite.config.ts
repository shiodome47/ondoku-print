/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // この画面が、いつ作った版か（「同期・書き出し」の下と、書き出したファイルに出す。古い版を開いていないかを確かめるため）
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  test: { include: ['src/**/*.test.ts'] },
})
