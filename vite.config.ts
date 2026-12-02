import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { attachRooms } from './server/rooms.js'

// 개발 서버(npm run dev)에도 같은 WebSocket 중계 서버를 붙입니다.
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'rooms-ws',
      configureServer(server) {
        if (server.httpServer) attachRooms(server.httpServer, '/ws')
      },
      configurePreviewServer(server) {
        attachRooms(server.httpServer, '/ws')
      },
    },
  ],
  base: './',
})
