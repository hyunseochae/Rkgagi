import { WebSocketServer } from 'ws'

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_SPECTATORS = 20
const MAX_ROOMS = 500
const GUEST_RELAY_TO_ALL = new Set(['mode', 'restart'])

const randCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('')
const sendJson = (ws, obj) => {
  if (ws && ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj))
}

/** 방 코드 단위로 메시지를 중계하는 WebSocket 서버. 게임 로직은 클라이언트(호스트)가 담당. */
export function attachRooms(httpServer, path = '/ws') {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })
  const rooms = new Map()

  httpServer.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    if (pathname !== path) return
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws))
  })

  const everyone = (room) => [room.host, room.guest, ...room.specs].filter(Boolean)
  const broadcastRoom = (room, event) =>
    everyone(room).forEach((w) => sendJson(w, { t: 'room', guest: !!room.guest, spectators: room.specs.size, event }))

  wss.on('connection', (ws) => {
    ws.isAlive = true
    ws.on('pong', () => (ws.isAlive = true))
    ws.room = null
    ws.role = null

    ws.on('message', (raw) => {
      let m
      try {
        m = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (!m || typeof m.t !== 'string') return
      if (m.t === 'ping') return

      if (!ws.room) {
        if (m.t === 'create') {
          if (rooms.size >= MAX_ROOMS) return fail(ws, '서버가 가득 찼어요. 잠시 후 다시 시도해 주세요.')
          let code = randCode()
          for (let i = 0; i < 20 && rooms.has(code); i++) code = randCode()
          const room = { code, host: ws, guest: null, specs: new Set() }
          rooms.set(code, room)
          ws.room = room
          ws.role = 'host'
          sendJson(ws, { t: 'created', code })
        } else if (m.t === 'join') {
          const code = String(m.code || '').toUpperCase().trim()
          const room = rooms.get(code)
          if (!room) return fail(ws, '방을 찾을 수 없어요. 코드를 확인해 주세요.')
          let role
          if (m.want === 'player' && !room.guest) role = 'guest'
          else if (room.specs.size < MAX_SPECTATORS) role = 'spectator'
          else return fail(ws, '관전 인원이 가득 찼어요.')
          ws.room = room
          ws.role = role
          if (role === 'guest') room.guest = ws
          else room.specs.add(ws)
          sendJson(ws, { t: 'joined', code, role })
          broadcastRoom(room, { kind: 'joined', role })
        }
        return
      }

      const room = ws.room
      const text = raw.toString()
      if (ws.role === 'host') {
        // 호스트 → 게스트 + 관전자
        ;[room.guest, ...room.specs].forEach((w) => sendJson(w, text))
      } else if (ws.role === 'guest') {
        if (m.t === 'shot') sendJson(room.host, text)
        else if (GUEST_RELAY_TO_ALL.has(m.t)) [room.host, ...room.specs].forEach((w) => sendJson(w, text))
      }
      // 관전자 메시지는 무시
    })

    ws.on('close', () => {
      const room = ws.room
      if (!room) return
      if (ws.role === 'host') {
        everyone(room).forEach((w) => {
          if (w !== ws) {
            sendJson(w, { t: 'closed' })
            w.close()
          }
        })
        rooms.delete(room.code)
      } else if (ws.role === 'guest') {
        room.guest = null
        broadcastRoom(room, { kind: 'left', role: 'guest' })
      } else {
        room.specs.delete(ws)
        broadcastRoom(room, { kind: 'left', role: 'spectator' })
      }
    })
  })

  // 끊긴 연결 정리 + 프록시 유휴 타임아웃 방지
  const timer = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) return ws.terminate()
      ws.isAlive = false
      ws.ping()
    })
  }, 30000)
  wss.on('close', () => clearInterval(timer))
  httpServer.on('close', () => clearInterval(timer))
}

function fail(ws, msg) {
  sendJson(ws, { t: 'error', msg })
  ws.close()
}
