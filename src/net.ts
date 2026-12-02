import Peer, { type DataConnection } from 'peerjs'
import type { ModeId } from './config'

export interface SnapMsg {
  t: 'snap'
  b: number[][] // [x, y, vx, vy, out, fall]
  turn: 0 | 1
  phase: 'aim' | 'moving' | 'over'
  shot: [boolean, boolean]
  winner: 0 | 1 | 'draw' | null
  message: string
  capDist: [number | null, number | null]
}

export type NetMsg =
  | { t: 'hello'; mode: ModeId }
  | { t: 'mode'; mode: ModeId }
  | { t: 'restart' }
  | { t: 'shot'; i: number; vx: number; vy: number }
  | SnapMsg

export type NetStatus = 'connecting' | 'waiting' | 'connected' | 'closed' | 'error'

const PREFIX = 'alkkagi-minigames-'
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const randCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('')

/** PeerJS(WebRTC) 기반 1:1 연결. 방장(host)=플레이어1, 참가자(guest)=플레이어2 */
export class Net {
  readonly role: 'host' | 'guest'
  code = ''
  status: NetStatus = 'connecting'
  error = ''
  private peer: Peer | null = null
  private conn: DataConnection | null = null
  private msgFns = new Set<(m: NetMsg) => void>()
  private statusFns = new Set<() => void>()
  private dead = false

  constructor(role: 'host' | 'guest', code?: string) {
    this.role = role
    if (role === 'host') this.openHost(randCode(), 0)
    else this.openGuest((code ?? '').toUpperCase().trim())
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
    if (this.conn?.open) this.conn.send(m)
  }
  close() {
    this.dead = true
    this.conn?.close()
    this.peer?.destroy()
  }

  private set(s: NetStatus, err = '') {
    if (this.dead) return
    this.status = s
    this.error = err
    this.statusFns.forEach((f) => f())
  }

  private openHost(code: string, tries: number) {
    this.code = code
    const peer = new Peer(PREFIX + code)
    this.peer = peer
    peer.on('open', () => this.set('waiting'))
    peer.on('connection', (c) => {
      if (this.conn) {
        c.close()
        return
      }
      this.attach(c)
    })
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && tries < 5) {
        peer.destroy()
        this.openHost(randCode(), tries + 1)
      } else this.set('error', `연결 서버 오류: ${e.type}`)
    })
  }

  private openGuest(code: string) {
    this.code = code
    const peer = new Peer()
    this.peer = peer
    peer.on('open', () => this.attach(peer.connect(PREFIX + code, { reliable: true })))
    peer.on('error', (e) => this.set('error', e.type === 'peer-unavailable' ? '방을 찾을 수 없어요. 코드를 확인해 주세요.' : `연결 오류: ${e.type}`))
  }

  private attach(c: DataConnection) {
    this.conn = c
    c.on('open', () => this.set('connected'))
    c.on('data', (d) => this.msgFns.forEach((f) => f(d as NetMsg)))
    c.on('close', () => this.set('closed'))
    c.on('error', () => this.set('error', '연결 오류가 발생했어요.'))
    if (c.open) this.set('connected')
  }
}
