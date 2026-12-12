import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@core': resolve('src/core') } },
    // mcpBridge: cầu nối stdio cho client MCP, chạy riêng bằng Electron ở chế độ Node
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), mcpBridge: resolve('src/main/mcpBridge.ts') } } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    resolve: { alias: { '@core': resolve('src/core') } }
  }
})
