import type { ItemId, ModeId } from './config'

export interface ItemState {
  inv: ItemId[][]
  dmg: [boolean, boolean]
  pow: [boolean, boolean]
  seal: [number, number] // 봉인된 몸체 인덱스(-1 없음)
  dbl: [boolean, boolean]
  ice: boolean
  used: boolean
  toast: string
}

export interface SnapMsg {
  t: 'snap'
  mode: ModeId
  /** [x, y, vx, vy, out, fall, r, owner, kind, pid, m, pw, ttl] */
  b: (number | string)[][]
  st: ItemState
  turn: 0 | 1
  phase: 'intro' | 'aim' | 'moving' | 'over'
  shot: [boolean, boolean]
  winner: 0 | 1 | 'draw' | null
  message: string
  capDist: [number | null, number | null]
}

export interface ChatMsg {
  t: 'chat'
  ts: number
  from?: string
  role?: Role
  system?: boolean
  text: string
}

export type NetMsg =
  | ChatMsg
  | { t: 'hello'; mode: ModeId }
  | { t: 'mode'; mode: ModeId }
  | { t: 'restart' }
  | { t: 'shot'; i: number; vx: number; vy: number; mis?: string }
  | { t: 'item'; idx: number }
  | { t: 'room'; guest: boolean; spectators: number; names: { host: string; guest: string }; event?: { kind: 'joined' | 'left'; role: 'guest' | 'spectator' } }
  | SnapMsg

export type NetStatus = 'connecting' | 'waiting' | 'connected' | 'closed' | 'error'
export type Role = 'host' | 'guest' | 'spectator'
export type NetInit = ({ create: true } | { create: false; code: string; want: 'player' | 'spectator' }) & { name: string }

const MAX_CONNECT_TRIES = 4

/**
 * WebSocket 중계 서버(/ws)를 통한 방 연결.
 * host = 플레이어1(게임 로직 권위), guest = 플레이어2, spectator = 관전자
 */
export class Net {
  role: Role
  code = ''
  status: NetStatus = 'connecting'
  error = ''
  notice = ''
  guestPresent = false
  spectators = 0
  lastSnap: SnapMsg | null = null
  myName = ''
  names = { host: '', guest: '' }
  chat: ChatMsg[] = []
  private ws: WebSocket | null = null
  private msgFns = new Set<(m: NetMsg) => void>()
  private statusFns = new Set<() => void>()
  private dead = false
  private tries = 0
  private ping: ReturnType<typeof setInterval> | null = null

  constructor(private init: NetInit) {
    this.role = init.create ? 'host' : init.want === 'spectator' ? 'spectator' : 'guest'
    if (!init.create) this.code = init.code.toUpperCase().trim()
    this.connect()
  }

  onMessage(fn: (m: NetMsg) => void) {
    this.msgFns.add(fn)
    return () => this.msgFns.delete(fn)
  }
  onStatus(fn: () => void) {
    this.statusFns.add(fn)
    return () => this.statusFns.delete(fn)
  }
  send(m: NetMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }
  close() {
    this.dead = true
    if (this.ping) clearInterval(this.ping)
    this.ws?.close()
  }

  private set(s: NetStatus, err = '') {
    if (this.dead) return
    this.status = s
    this.error = err
    this.statusFns.forEach((f) => f())
  }

  private connect() {
    this.tries++
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    const ws = new WebSocket(url)
    this.ws = ws
    let opened = false

    ws.onopen = () => {
      opened = true
      const name = this.init.name
      ws.send(JSON.stringify(this.init.create ? { t: 'create', name } : { t: 'join', code: this.code, want: this.init.want, name }))
      this.ping = setInterval(() => this.send({ t: 'ping' } as unknown as NetMsg), 25000)
    }
    ws.onmessage = (ev) => {
      let m: { t: string } & Record<string, unknown>
      try {
        m = JSON.parse(ev.data as string)
      } catch {
        return
      }
      this.handle(m)
    }
    ws.onclose = () => {
      if (this.ping) clearInterval(this.ping)
      if (this.dead || this.status === 'error' || this.status === 'closed') return
      if (!opened && this.status === 'connecting' && this.tries < MAX_CONNECT_TRIES) {
        setTimeout(() => !this.dead && this.connect(), 3000) // 서버가 깨어나는 동안 재시도
      } else {
        this.set('closed', '서버와 연결이 끊겼어요.')
      }
    }
  }

  private handle(m: { t: string } & Record<string, unknown>) {
    switch (m.t) {
      case 'created':
        this.code = m.code as string
        this.myName = String(m.name ?? '')
        this.set('waiting')
        return
      case 'joined':
        this.role = m.role as Role
        this.code = m.code as string
        this.myName = String(m.name ?? '')
        this.chat = (m.history as ChatMsg[]) ?? []
        if (this.init.create === false && this.init.want === 'player' && this.role === 'spectator') {
          this.notice = '이미 두 명이 있어서 관전자로 입장했어요.'
        }
        this.set('connected')
        return
      case 'error':
        this.set('error', String(m.msg ?? '연결 오류'))
        return
      case 'closed':
        this.set('closed', '방장이 나가서 방이 닫혔어요.')
        return
      case 'room': {
        const r = m as unknown as Extract<NetMsg, { t: 'room' }>
        this.guestPresent = r.guest
        this.spectators = r.spectators
        this.names = r.names
        if (this.role === 'host' && r.guest && this.status !== 'connected') this.status = 'connected'
        this.statusFns.forEach((f) => f())
        break
      }
      case 'chat':
        this.chat = [...this.chat, m as unknown as ChatMsg].slice(-100)
        break
      case 'snap':
        this.lastSnap = m as unknown as SnapMsg
        break
      case 'mode':
      case 'restart':
        this.lastSnap = null
        break
    }
    this.msgFns.forEach((f) => f(m as unknown as NetMsg))
  }
}
