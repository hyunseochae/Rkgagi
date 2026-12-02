import { ALKKAGI, CAP, COMMON, ITEM, ITEMS, ITEM_IDS, PIECES, PLAYER_NAME, type ItemId, type ModeId, type PhysicsCfg } from './config'
import { sfx } from './sound'
import type { ItemState, Net, NetMsg, SnapMsg } from './net'

export type Owner = 0 | 1
export type Phase = 'intro' | 'aim' | 'moving' | 'over'
export type Winner = Owner | 'draw' | null

export interface HudState {
  mode: ModeId
  turn: Owner
  phase: Phase
  counts: [number, number]
  winner: Winner
  message: string
  items: ItemState | null
}

const freshSt = (): ItemState => ({
  inv: [[], []],
  dmg: [false, false],
  pow: [false, false],
  seal: [-1, -1],
  dbl: [false, false],
  ice: false,
  used: false,
  toast: '',
})

export interface GameOpts {
  /** 내가 조작하는 플레이어. null이면 한 화면 로컬 플레이 */
  local: Owner | null
  /** 온라인일 때 네트워크 */
  net?: Net
}

interface Body {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  owner: Owner
  out: boolean
  fall: number // 0 → 1
  kind: 'stone' | 'cap' | 'piece' | 'rock'
  pid: string
  m: number // 질량
  pw: number // 발사 파워 배율
  ttl: number // 바위 남은 샷 수
}
interface Ring { x: number; y: number; t: number; life: number; maxR: number; color: string }
interface Spark { x: number; y: number; vx: number; vy: number; t: number; life: number; color: string }
interface Floater { x: number; y: number; t: number; text: string }
interface Drag { id: number; body: Body; px: number; py: number }

const hypot = Math.hypot
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export class Game {
  private ctx: CanvasRenderingContext2D
  private W: number
  private H: number
  private P: PhysicsCfg
  private bodies: Body[] = []
  private rings: Ring[] = []
  private sparks: Spark[] = []
  private floaters: Floater[] = []
  private turn: Owner = 0
  private phase: Phase = 'aim'
  private winner: Winner = null
  private message = ''
  private shot: [boolean, boolean] = [false, false]
  private capDist: [number | null, number | null] = [null, null]
  private settle = 0
  private drag: Drag | null = null
  private raf = 0
  private last = 0
  private time = 0
  private ro: ResizeObserver
  private waiting = false // 게스트: 발사 요청 후 호스트 응답 대기
  private snapT = 0
  private unsub: (() => void) | null = null
  private st: ItemState = freshSt()
  private shotFired = false
  private introTimer = 0

  constructor(
    private canvas: HTMLCanvasElement,
    private mode: ModeId,
    private onHud: (h: HudState) => void,
    private opts: GameOpts = { local: null },
  ) {
    const cfg = mode === 'alkkagi' ? ALKKAGI : mode === 'item' ? ITEM : CAP
    this.W = cfg.canvas.w
    this.H = cfg.canvas.h
    this.P = cfg.physics
    this.ctx = canvas.getContext('2d')!
    this.reset()

    canvas.addEventListener('pointerdown', this.onDown)
    canvas.addEventListener('pointermove', this.onMove)
    canvas.addEventListener('pointerup', this.onUp)
    canvas.addEventListener('pointercancel', this.onCancel)
    canvas.addEventListener('contextmenu', this.noCtx)
    this.unsub = opts.net ? opts.net.onMessage(this.onNet) : null
    // 게임 생성 전에 도착한 호스트 스냅샷 반영 (늦게 들어온 게스트/관전자)
    const pending = opts.net?.lastSnap
    if (this.isGuest && pending && pending.mode === this.mode) this.applySnap(pending)
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize()
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    window.clearTimeout(this.introTimer)
    this.unsub?.()
    this.ro.disconnect()
    const c = this.canvas
    c.removeEventListener('pointerdown', this.onDown)
    c.removeEventListener('pointermove', this.onMove)
    c.removeEventListener('pointerup', this.onUp)
    c.removeEventListener('pointercancel', this.onCancel)
    c.removeEventListener('contextmenu', this.noCtx)
  }

  reset() {
    this.bodies = []
    this.rings = []
    this.sparks = []
    this.floaters = []
    this.turn = 0
    this.phase = 'aim'
    this.winner = null
    this.shot = [false, false]
    this.capDist = [null, null]
    this.settle = 0
    this.drag = null
    this.st = freshSt()
    this.shotFired = false
    const r = this.P.radius
    if (this.mode === 'item') {
      const { x, y, size } = ITEM.board
      PIECES.forEach((pc, i) => {
        const px = x + size * (0.1 + (0.8 * i) / (PIECES.length - 1))
        const o = { kind: 'piece' as const, pid: pc.id, m: (pc.r / 20) ** 2, pw: pc.pw }
        this.bodies.push(this.mk(px, y + size * 0.82, pc.r, 0, o))
        this.bodies.push(this.mk(px, y + size * 0.18, pc.r, 1, o))
      })
      if (!this.isGuest) this.st.inv = [[this.randItem()], [this.randItem()]]
      this.message = '한(홍) 턴 — 아이템 카드를 쓰거나, 알을 당겼다 놓아 쏘세요'
    } else if (this.mode === 'alkkagi') {
      const { x, y, size } = ALKKAGI.board
      const n = ALKKAGI.stonesPerSide
      for (let i = 0; i < n; i++) {
        const px = x + size * (0.1 + (0.8 * i) / (n - 1))
        this.bodies.push(this.mk(px, y + size * 0.82, r, 0))
        this.bodies.push(this.mk(px, y + size * 0.18, r, 1))
      }
      this.message = '흑돌 턴 — 돌을 잡아 반대 방향으로 당겼다 놓으세요'
    } else {
      const { y0, y1 } = CAP.table
      const h = y1 - y0
      this.bodies.push(this.mk(CAP.startLineX, y0 + h * 0.3, r, 0))
      this.bodies.push(this.mk(CAP.startLineX, y0 + h * 0.7, r, 1))
      this.message = '빨강(P1) 턴 — 병뚜껑을 잡아 당겼다 놓으세요'
    }
    // 선공 랜덤 뽑기 (호스트/로컬이 결정 → 스냅샷으로 모두에게 전달)
    if (!this.isGuest) {
      this.turn = Math.random() < 0.5 ? 0 : 1
      this.phase = 'intro'
      this.message = '선공을 뽑는 중…'
      window.clearTimeout(this.introTimer)
      this.introTimer = window.setTimeout(() => {
        if (this.phase !== 'intro') return
        this.phase = 'aim'
        this.message = `${PLAYER_NAME[this.mode][this.turn]} 턴`
        this.emit()
      }, COMMON.introMs)
    }
    this.emit()
  }

  private mk(x: number, y: number, r: number, owner: Owner, o: Partial<Body> = {}): Body {
    return {
      x, y, vx: 0, vy: 0, r, owner, out: false, fall: 0,
      kind: this.mode === 'cap' ? 'cap' : 'stone', pid: '', m: 1, pw: 1, ttl: 0,
      ...o,
    }
  }

  private counts(): [number, number] {
    const c: [number, number] = [0, 0]
    for (const b of this.bodies) if (!b.out && b.kind !== 'rock') c[b.owner]++
    return c
  }

  private pushHud() {
    this.onHud({
      mode: this.mode,
      turn: this.turn,
      phase: this.phase,
      counts: this.counts(),
      winner: this.winner,
      message: this.message,
      items: this.mode === 'item' ? { ...this.st } : null,
    })
  }

  private emit() {
    this.pushHud()
    this.sendSnap()
  }

  private randItem(): ItemId {
    return ITEM_IDS[Math.floor(Math.random() * ITEM_IDS.length)]
  }

  private beginTurn(draw: boolean) {
    this.shotFired = false
    this.st.used = false
    this.st.toast = ''
    if (draw && this.mode === 'item' && this.st.inv[this.turn].length < ITEM.maxItems) this.st.inv[this.turn].push(this.randItem())
  }

  /** 봉인된 알이 유일하게 쓸 수 있는 알이면 봉인을 풀어 멈춤 방지 */
  private fixSeal() {
    const o = this.turn
    const idx = this.st.seal[o]
    if (idx < 0) return
    const others = this.bodies.filter((b, i) => i !== idx && !b.out && b.owner === o && b.kind !== 'rock').length
    if (others === 0) {
      this.st.seal[o] = -1
      this.st.toast = '🔓 마지막 알은 봉인되지 않아요!'
    }
  }

  private limitFor(b: Body) {
    const o = b.owner
    let v = this.P.maxSpeed * b.pw
    if (this.st.pow[o]) v *= ITEM.powerMul
    if (this.st.dmg[o]) v *= ITEM.injuredMul
    return v
  }

  // ───────── 온라인 동기화 (호스트가 권위, 게스트는 스냅샷으로 보정) ─────────
  private get isGuest() {
    // 게스트·관전자는 호스트의 스냅샷을 따라가는 쪽
    return !!this.opts.net && this.opts.net.role !== 'host'
  }

  private sendSnap() {
    const net = this.opts.net
    if (!net || net.role !== 'host') return
    const m: SnapMsg = {
      t: 'snap',
      mode: this.mode,
      st: this.st,
      b: this.bodies.map((b) => [b.x, b.y, b.vx, b.vy, b.out ? 1 : 0, b.fall, b.r, b.owner, b.kind, b.pid, b.m, b.pw, b.ttl]),
      turn: this.turn,
      phase: this.phase,
      shot: this.shot,
      winner: this.winner,
      message: this.message,
      capDist: this.capDist,
    }
    net.send(m)
  }

  private applySnap(m: SnapMsg) {
    if (m.mode !== this.mode) return
    m.b.forEach((s, i) => {
      let b = this.bodies[i]
      if (!b) {
        b = this.mk(0, 0, 0, 0)
        this.bodies[i] = b
      }
      const n = s as number[]
      b.x = n[0]
      b.y = n[1]
      b.vx = n[2]
      b.vy = n[3]
      if (n[4]) {
        b.out = true
        b.fall = Math.max(b.fall, n[5])
      } else {
        b.out = false
        b.fall = 0
      }
      b.r = n[6]
      b.owner = n[7] as Owner
      b.kind = s[8] as Body['kind']
      b.pid = s[9] as string
      b.m = n[10]
      b.pw = n[11]
      b.ttl = n[12]
    })
    this.bodies.length = m.b.length
    this.st = m.st
    const wasOver = this.phase === 'over'
    this.turn = m.turn
    this.phase = m.phase
    this.shot = m.shot
    this.winner = m.winner
    this.message = m.message
    this.capDist = m.capDist
    this.waiting = false
    if (!wasOver && m.phase === 'over') {
      if (m.winner === 'draw') sfx.draw()
      else sfx.win()
    }
    this.pushHud()
  }

  private onNet = (m: NetMsg) => {
    if (m.t === 'room') {
      // 새로 입장한 사람에게 현재 상태 전달
      if (m.event?.kind === 'joined') this.sendSnap()
    } else if (m.t === 'snap') {
      if (this.isGuest) this.applySnap(m)
    } else if (m.t === 'shot') {
      if (this.isGuest) this.applyShot(m.i, m.vx, m.vy, m.mis)
      else {
        // 호스트: 게스트의 발사 요청 검증
        const b = this.bodies[m.i]
        const sp = hypot(m.vx, m.vy)
        const bad =
          !b || this.phase !== 'aim' || this.turn !== 1 || b.owner !== 1 || b.out || b.kind === 'rock' ||
          this.st.seal[1] === m.i || (this.mode === 'cap' && this.shot[1]) || !isFinite(sp)
        if (bad) {
          this.sendSnap() // 게스트 상태 재동기화
          return
        }
        const lim = this.limitFor(b) * 1.01
        const k = sp > lim ? lim / sp : 1
        const r = this.rollMisfire(m.vx * k, m.vy * k)
        this.applyShot(m.i, r.vx, r.vy, r.mis)
      }
    } else if (m.t === 'item') {
      if (!this.isGuest) {
        if (this.phase === 'aim' && this.turn === 1 && !this.st.used) this.applyItem(1, m.idx)
        else this.sendSnap()
      }
    }
  }

  // ───────── 아이템 ─────────
  /** UI에서 호출: 현재 내 차례의 idx번째 아이템 사용 */
  useItem(idx: number) {
    if (this.mode !== 'item' || this.phase !== 'aim' || this.st.used || this.waiting) return
    if (this.opts.net?.role === 'spectator') return
    if (this.opts.local !== null && this.turn !== this.opts.local) return
    if (this.isGuest) {
      this.waiting = true
      this.opts.net!.send({ t: 'item', idx })
    } else this.applyItem(this.turn, idx)
  }

  private freeSpot(fx0: number, fx1: number, fy0: number, fy1: number, r: number) {
    const { x, y, size } = ITEM.board
    let px = 0
    let py = 0
    for (let t = 0; t < 60; t++) {
      px = x + size * (fx0 + Math.random() * (fx1 - fx0))
      py = y + size * (fy0 + Math.random() * (fy1 - fy0))
      if (this.bodies.every((b) => b.out || hypot(b.x - px, b.y - py) > b.r + r + 6)) break
    }
    return { x: px, y: py }
  }

  private applyItem(owner: Owner, idx: number) {
    const id = this.st.inv[owner][idx]
    if (!id || this.mode !== 'item') return
    this.st.inv[owner].splice(idx, 1)
    this.st.used = true
    this.waiting = false
    const opp: Owner = owner === 0 ? 1 : 0
    const who = PLAYER_NAME.item[owner]
    let note = ''
    switch (id) {
      case 'extra': {
        const sp = owner === 0 ? this.freeSpot(0.08, 0.92, 0.6, 0.92, ITEM.extraStone.r) : this.freeSpot(0.08, 0.92, 0.08, 0.4, ITEM.extraStone.r)
        this.bodies.push(this.mk(sp.x, sp.y, ITEM.extraStone.r, owner, { m: ITEM.extraStone.m, pw: 0.85 }))
        this.ring(sp.x, sp.y, 'rgba(255,255,255,0.85)', 50)
        break
      }
      case 'injured':
        this.st.dmg[opp] = true
        break
      case 'power':
        this.st.pow[owner] = true
        break
      case 'rock': {
        const sp = this.freeSpot(0.3, 0.7, 0.4, 0.6, ITEM.rock.r)
        this.bodies.push(this.mk(sp.x, sp.y, ITEM.rock.r, owner, { kind: 'rock', m: 1e9, ttl: ITEM.rock.shots }))
        this.ring(sp.x, sp.y, 'rgba(200,200,200,0.9)', 70)
        sfx.hit(0.8)
        break
      }
      case 'ice':
        this.st.ice = true
        break
      case 'bomb': {
        const { x, y, size } = ITEM.board
        const cx = x + size / 2
        const cy = y + size / 2
        for (const b of this.bodies) {
          if (b.out || b.kind === 'rock') continue
          const dx = b.x - cx
          const dy = b.y - cy
          const d = hypot(dx, dy)
          if (d >= ITEM.bomb.radius) continue
          const a = d > 1 ? Math.atan2(dy, dx) : Math.random() * Math.PI * 2
          const dv = (ITEM.bomb.impulse * (0.3 + 0.7 * (1 - d / ITEM.bomb.radius))) / Math.sqrt(b.m)
          b.vx += Math.cos(a) * dv
          b.vy += Math.sin(a) * dv
        }
        this.ring(cx, cy, 'rgba(255,170,60,0.95)', ITEM.bomb.radius)
        this.ring(cx, cy, 'rgba(255,255,255,0.8)', ITEM.bomb.radius * 0.6)
        sfx.hit(1)
        this.phase = 'moving'
        this.settle = 0
        this.snapT = 0
        break
      }
      case 'seal': {
        let best = -1
        this.bodies.forEach((b, i) => {
          if (b.kind === 'piece' && b.owner === opp && !b.out && (best < 0 || b.r > this.bodies[best].r)) best = i
        })
        const live = this.bodies.filter((b) => !b.out && b.owner === opp && b.kind !== 'rock').length
        if (best >= 0 && live > 1) this.st.seal[opp] = best
        else note = ' (마지막 알은 봉인 불가)'
        break
      }
      case 'double':
        this.st.dbl[owner] = true
        break
    }
    this.st.toast = `${ITEMS[id].icon} ${who}: ${ITEMS[id].name}!${note}`
    sfx.item()
    this.emit()
  }

  /** 5% 확률로 삑사리: 방향이 틀어지거나 힘이 빠짐 (호스트/로컬이 결정) */
  private rollMisfire(vx: number, vy: number): { vx: number; vy: number; mis?: string } {
    if (Math.random() >= COMMON.misfireRate) return { vx, vy }
    const kinds = ['angle', 'weak', 'both'] as const
    const kind = kinds[Math.floor(Math.random() * kinds.length)]
    if (kind !== 'weak') {
      const a = ((30 + Math.random() * 40) * Math.PI) / 180 * (Math.random() < 0.5 ? -1 : 1)
      const c = Math.cos(a)
      const s = Math.sin(a)
      ;[vx, vy] = [vx * c - vy * s, vx * s + vy * c]
    }
    if (kind !== 'angle') {
      const k = 0.15 + Math.random() * 0.25
      vx *= k
      vy *= k
    }
    return { vx, vy, mis: kind === 'angle' ? '엉뚱한 방향으로!' : kind === 'weak' ? '힘이 쭉 빠졌어요…' : '완전 헛발질!' }
  }

  private applyShot(i: number, vx: number, vy: number, mis?: string) {
    const b = this.bodies[i]
    if (!b) return
    b.vx = vx
    b.vy = vy
    this.shot[b.owner] = true
    this.shotFired = true
    if (this.mode === 'item') {
      this.st.dmg[b.owner] = false
      this.st.pow[b.owner] = false
    }
    this.phase = 'moving'
    this.settle = 0
    this.waiting = false
    this.snapT = 0
    sfx.launch(hypot(vx, vy) / this.P.maxSpeed)
    this.message = mis ? `💥 삑사리! ${mis}` : '...'
    if (mis) {
      this.floaters.push({ x: b.x, y: b.y - b.r - 12, t: 0, text: '삑사리!' })
      sfx.miss()
    }
    if (!this.isGuest) this.opts.net?.send({ t: 'shot', i, vx, vy, mis })
    this.emit()
  }

  // ───────── 입력 (Pointer Events 하나로 마우스/터치 통합) ─────────
  private noCtx = (e: Event) => e.preventDefault()

  private toLocal(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect()
    return { x: ((e.clientX - rect.left) / rect.width) * this.W, y: ((e.clientY - rect.top) / rect.height) * this.H }
  }

  private onDown = (e: PointerEvent) => {
    sfx.unlock()
    if (this.drag || this.phase !== 'aim' || this.waiting) return
    if (this.opts.net?.role === 'spectator') return
    if (this.opts.local !== null && this.turn !== this.opts.local) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const p = this.toLocal(e)
    let best: Body | null = null
    let bd = Infinity
    for (const b of this.bodies) {
      if (b.out || b.owner !== this.turn || b.kind === 'rock') continue
      if (this.mode === 'cap' && this.shot[b.owner]) continue
      if (this.st.seal[b.owner] >= 0 && this.bodies[this.st.seal[b.owner]] === b) continue
      const d = hypot(b.x - p.x, b.y - p.y)
      if (d < Math.max(b.r * 1.6, 28) && d < bd) {
        best = b
        bd = d
      }
    }
    if (!best) return
    e.preventDefault()
    this.drag = { id: e.pointerId, body: best, px: p.x, py: p.y }
    try {
      this.canvas.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  private onMove = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return
    e.preventDefault()
    const p = this.toLocal(e)
    this.drag.px = p.x
    this.drag.py = p.y
  }

  private release(e: PointerEvent) {
    try {
      this.canvas.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag
    if (!d || e.pointerId !== d.id) return
    this.release(e)
    this.drag = null
    if (this.phase !== 'aim') return
    const p = this.toLocal(e)
    const dx = d.body.x - p.x
    const dy = d.body.y - p.y
    const pull = hypot(dx, dy)
    if (pull < this.P.minPull) return
    const power = clamp(pull, 0, this.P.maxPull) / this.P.maxPull
    const speed = power * this.limitFor(d.body)
    const vx = (dx / pull) * speed
    const vy = (dy / pull) * speed
    const i = this.bodies.indexOf(d.body)
    if (this.isGuest) {
      // 게스트는 호스트에 요청만 보내고, 호스트의 shot 메시지로 발사됨
      this.waiting = true
      this.opts.net!.send({ t: 'shot', i, vx, vy })
    } else {
      const r = this.rollMisfire(vx, vy)
      this.applyShot(i, r.vx, r.vy, r.mis)
    }
  }

  private onCancel = (e: PointerEvent) => {
    if (this.drag && e.pointerId === this.drag.id) {
      this.release(e)
      this.drag = null
    }
  }

  // ───────── 루프 ─────────
  private resize() {
    const rect = this.canvas.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.max(1, Math.round(rect.width * dpr))
    const h = Math.max(1, Math.round(rect.height * dpr))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
  }

  private frame = (t: number) => {
    const dt = Math.min((t - this.last) / 1000, 1 / 30)
    this.last = t
    this.time += dt
    this.update(dt)
    this.draw()
    this.raf = requestAnimationFrame(this.frame)
  }

  private update(dt: number) {
    const n = COMMON.substeps
    for (let i = 0; i < n; i++) this.step(dt / n)

    for (const b of this.bodies) if (b.out && b.fall < 1) b.fall = Math.min(1, b.fall + dt / COMMON.fallTime)
    for (const r of this.rings) r.t += dt
    this.rings = this.rings.filter((r) => r.t < r.life)
    for (const s of this.sparks) {
      s.t += dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.vx *= 0.92
      s.vy *= 0.92
    }
    this.sparks = this.sparks.filter((s) => s.t < s.life)
    for (const f of this.floaters) f.t += dt
    this.floaters = this.floaters.filter((f) => f.t < 1.6)

    if (this.phase === 'moving' && this.opts.net?.role === 'host') {
      this.snapT += dt
      if (this.snapT >= 0.1) {
        this.snapT = 0
        this.sendSnap()
      }
    }

    if (this.phase === 'moving' && !this.isGuest) {
      const busy = this.bodies.some((b) => (!b.out && (b.vx !== 0 || b.vy !== 0)) || (b.out && b.fall < 1))
      if (busy) this.settle = 0
      else {
        this.settle += dt
        if (this.settle >= COMMON.settleDelay) this.endShot()
      }
    }
  }

  private step(h: number) {
    const P = this.P
    const fr = this.st.ice ? ITEM.iceMul : 1

    for (const b of this.bodies) {
      b.x += b.vx * h
      b.y += b.vy * h
    }

    const live = this.bodies.filter((b) => !b.out)
    for (const b of live) {
      // 마찰: 속도 비례 + 일정 감속
      const cur = hypot(b.vx, b.vy)
      if (cur > 0) {
        const sp = cur * Math.exp(-P.friction * fr * h) - P.decel * fr * h
        if (sp < P.stopSpeed) {
          b.vx = 0
          b.vy = 0
        } else {
          const k = sp / cur
          b.vx *= k
          b.vy *= k
        }
      }
      this.bounds(b)
    }

    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i]
        const c = live[j]
        if (a.out || c.out) continue
        const dx = c.x - a.x
        const dy = c.y - a.y
        const min = a.r + c.r
        const d2 = dx * dx + dy * dy
        if (d2 >= min * min || d2 === 0) continue
        const d = Math.sqrt(d2)
        const nx = dx / d
        const ny = dy / d
        const ov = min - d
        const ia = a.kind === 'rock' ? 0 : 1 / a.m
        const ic = c.kind === 'rock' ? 0 : 1 / c.m
        const isum = ia + ic
        if (isum === 0) continue
        a.x -= nx * ov * (ia / isum)
        a.y -= ny * ov * (ia / isum)
        c.x += nx * ov * (ic / isum)
        c.y += ny * ov * (ic / isum)
        const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny
        if (vn < 0) {
          const j2 = (-(1 + P.restitution) * vn) / isum
          a.vx -= j2 * ia * nx
          a.vy -= j2 * ia * ny
          c.vx += j2 * ic * nx
          c.vy += j2 * ic * ny
          const impact = -vn
          if (impact > COMMON.hitFxMinSpeed) this.hitFx(a.x + nx * a.r, a.y + ny * a.r, impact)
        }
      }
    }
  }

  private bounds(b: Body) {
    if (b.kind === 'rock') return
    if (this.mode !== 'cap') {
      const { x, y, size } = ALKKAGI.board
      if (b.x < x || b.x > x + size || b.y < y || b.y > y + size) this.dropOut(b)
      return
    }
    const t = CAP.table
    if (b.x > t.x1) {
      this.dropOut(b)
      return
    }
    if (b.x < t.x0 + b.r) {
      b.x = t.x0 + b.r
      if (b.vx < 0) this.bounce(b, 'x')
    }
    if (b.y < t.y0 + b.r) {
      b.y = t.y0 + b.r
      if (b.vy < 0) this.bounce(b, 'y')
    }
    if (b.y > t.y1 - b.r) {
      b.y = t.y1 - b.r
      if (b.vy > 0) this.bounce(b, 'y')
    }
  }

  private bounce(b: Body, axis: 'x' | 'y') {
    const e = this.P.wallRestitution
    const v = axis === 'x' ? b.vx : b.vy
    if (axis === 'x') b.vx = -v * e
    else b.vy = -v * e
    if (Math.abs(v) > COMMON.hitFxMinSpeed) sfx.wall(Math.abs(v) / this.P.maxSpeed)
  }

  private dropOut(b: Body) {
    b.out = true
    sfx.fall()
    this.ring(b.x, b.y, 'rgba(255,255,255,0.7)', 50)
  }

  private ring(x: number, y: number, color: string, maxR: number) {
    this.rings.push({ x, y, t: 0, life: 0.35, maxR, color })
  }

  private hitFx(x: number, y: number, impact: number) {
    const p = clamp(impact / this.P.maxSpeed, 0, 1)
    sfx.hit(p)
    this.ring(x, y, 'rgba(255,255,255,0.85)', 18 + p * 34)
    const n = 4 + Math.floor(p * 8)
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const s = 60 + Math.random() * 220 * (0.4 + p)
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: 0.25 + Math.random() * 0.25, color: '#ffe9a8' })
    }
  }

  // ───────── 턴/승부 ─────────
  private endShot() {
    const names = PLAYER_NAME[this.mode]
    if (this.mode !== 'cap') {
      const c = this.counts()
      if (c[0] === 0 && c[1] === 0) return this.finish('draw', '무승부! 마지막 알이 동시에 떨어졌어요')
      if (c[1] === 0) return this.finish(0, `${names[0]} 승리!`)
      if (c[0] === 0) return this.finish(1, `${names[1]} 승리!`)
      if (!this.shotFired) {
        // 폭탄 등 아이템 효과가 멈춘 경우: 같은 플레이어가 이어서 진행
        this.fixSeal()
        this.phase = 'aim'
        this.message = `${names[this.turn]} 턴`
        this.emit()
        return
      }
      if (this.mode === 'item') {
        for (const b of this.bodies) {
          if (b.kind === 'rock' && !b.out && --b.ttl <= 0) {
            b.out = true
            b.fall = 0
          }
        }
        this.st.ice = false
        this.st.seal[this.turn] = -1
        if (this.st.dbl[this.turn]) {
          this.st.dbl[this.turn] = false
          this.shotFired = false
          this.st.used = false
          this.phase = 'aim'
          this.message = `⚡ 연속 샷! ${names[this.turn]} 한 번 더`
          this.emit()
          return
        }
      }
      this.turn = this.turn === 0 ? 1 : 0
      this.phase = 'aim'
      this.beginTurn(true)
      this.fixSeal()
      this.message = `${names[this.turn]} 턴`
      this.emit()
      return
    }
    if (this.shot[0] && this.shot[1]) {
      const { x1 } = CAP.table
      const dist = this.bodies.map((b) => (b.out ? null : (x1 - b.x) / CAP.pxPerCm)) as [number | null, number | null]
      this.capDist = dist
      const f = (d: number | null) => (d === null ? '낙사' : `${d.toFixed(1)}cm`)
      const detail = `${names[0]} ${f(dist[0])} vs ${names[1]} ${f(dist[1])}`
      const [d0, d1] = dist
      if (d0 === null && d1 === null) return this.finish('draw', `무승부! 둘 다 낙사 (${detail})`)
      if (d0 === null) return this.finish(1, `${names[1]} 승리! (${detail})`)
      if (d1 === null) return this.finish(0, `${names[0]} 승리! (${detail})`)
      if (Math.abs(d0 - d1) < 0.05) return this.finish('draw', `무승부! (${detail})`)
      const w: Owner = d0 < d1 ? 0 : 1
      return this.finish(w, `${names[w]} 승리! (${detail})`)
    }
    this.turn = this.shot[0] ? 1 : 0
    this.phase = 'aim'
    this.message = `${names[this.turn]} 턴`
    this.emit()
  }

  private finish(w: Winner, msg: string) {
    this.winner = w
    this.phase = 'over'
    this.message = msg
    if (w === 'draw') sfx.draw()
    else sfx.win()
    this.emit()
  }

  // ───────── 렌더 ─────────
  private draw() {
    const { ctx, W, H } = this
    ctx.setTransform(this.canvas.width / W, 0, 0, this.canvas.height / H, 0, 0)
    ctx.clearRect(0, 0, W, H)
    if (this.mode !== 'cap') this.drawBoard()
    else this.drawTable()

    // 떨어지는 것 먼저(아래 깔림)
    const sorted = [...this.bodies].sort((a, b) => Number(b.out) - Number(a.out))
    for (const b of sorted) this.drawBody(b)

    for (const r of this.rings) {
      const k = r.t / r.life
      ctx.strokeStyle = r.color.replace(/[\d.]+\)$/, `${(1 - k) * 0.85})`)
      ctx.lineWidth = 3 * (1 - k) + 1
      ctx.beginPath()
      ctx.arc(r.x, r.y, r.maxR * k, 0, Math.PI * 2)
      ctx.stroke()
    }
    for (const s of this.sparks) {
      ctx.globalAlpha = 1 - s.t / s.life
      ctx.fillStyle = s.color
      ctx.beginPath()
      ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    for (const f of this.floaters) {
      const k = f.t / 1.6
      ctx.globalAlpha = 1 - k * k
      ctx.font = 'bold 26px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 5
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.strokeText(f.text, f.x, f.y - k * 40)
      ctx.fillStyle = '#ff6b5e'
      ctx.fillText(f.text, f.x, f.y - k * 40)
    }
    ctx.globalAlpha = 1

    this.drawTurnHint()
    this.drawAim()
    if (this.mode === 'cap' && this.phase === 'over') this.drawCapDistances()
  }

  private drawBoard() {
    const { ctx, W, H } = this
    const { x, y, size } = ALKKAGI.board
    ctx.fillStyle = '#1b1f2a'
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'
    ctx.lineWidth = 1
    for (let i = -H; i < W; i += 24) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i + H, H)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)'
    ctx.fillRect(x + 6, y + 8, size, size)
    const g = ctx.createLinearGradient(x, y, x + size, y + size)
    g.addColorStop(0, '#e8bf70')
    g.addColorStop(1, '#d4a24f')
    ctx.fillStyle = g
    ctx.fillRect(x, y, size, size)
    ctx.strokeStyle = 'rgba(90,55,10,0.65)'
    ctx.lineWidth = 1.2
    const n = ALKKAGI.gridLines
    const pad = size * 0.05
    for (let i = 0; i < n; i++) {
      const p = pad + ((size - pad * 2) * i) / (n - 1)
      ctx.beginPath()
      ctx.moveTo(x + pad, y + p)
      ctx.lineTo(x + size - pad, y + p)
      ctx.moveTo(x + p, y + pad)
      ctx.lineTo(x + p, y + size - pad)
      ctx.stroke()
    }
    ctx.strokeStyle = '#6b4310'
    ctx.lineWidth = 4
    ctx.strokeRect(x, y, size, size)
  }

  private drawTable() {
    const { ctx, W, H } = this
    const t = CAP.table
    ctx.fillStyle = '#10141f'
    ctx.fillRect(0, 0, W, H)
    const v = ctx.createLinearGradient(t.x1, 0, W, 0)
    v.addColorStop(0, '#05070c')
    v.addColorStop(1, '#141a28')
    ctx.fillStyle = v
    ctx.fillRect(t.x1, 0, W - t.x1, H)
    ctx.fillStyle = 'rgba(0,0,0,0.4)'
    ctx.fillRect(t.x0 + 4, t.y0 + 8, t.x1 - t.x0, t.y1 - t.y0)
    const g = ctx.createLinearGradient(0, t.y0, 0, t.y1)
    g.addColorStop(0, '#c58a4a')
    g.addColorStop(1, '#a96f35')
    ctx.fillStyle = g
    ctx.fillRect(t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0)
    ctx.strokeStyle = 'rgba(80,40,10,0.18)'
    ctx.lineWidth = 1.5
    for (let y = t.y0 + 18; y < t.y1; y += 24) {
      ctx.beginPath()
      ctx.moveTo(t.x0, y)
      for (let x = t.x0; x <= t.x1; x += 40) ctx.lineTo(x, y + Math.sin(x * 0.02 + y) * 2.5)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'
    ctx.lineWidth = 3
    ctx.setLineDash([12, 8])
    ctx.beginPath()
    ctx.moveTo(CAP.startLineX, t.y0)
    ctx.lineTo(CAP.startLineX, t.y1)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.font = 'bold 14px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('출발선', CAP.startLineX, t.y1 + 22)
    ctx.fillStyle = '#6b3d14'
    ctx.fillRect(t.x1 - 6, t.y0, 6, t.y1 - t.y0)
    ctx.strokeStyle = '#ff5252'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(t.x1, t.y0)
    ctx.lineTo(t.x1, t.y1)
    ctx.stroke()
    ctx.fillStyle = '#ff8a80'
    ctx.fillText('절벽', t.x1 + 40, (t.y0 + t.y1) / 2)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = '11px sans-serif'
    for (let cm = 10; cm <= 80; cm += 10) {
      const x = t.x1 - cm * CAP.pxPerCm
      ctx.fillRect(x - 0.5, t.y0, 1, 8)
      ctx.fillText(`${cm}`, x, t.y0 + 20)
    }
  }

  private drawBody(b: Body) {
    const { ctx } = this
    const e = b.out ? 1 - b.fall : 1
    if (e <= 0) return
    const s = b.out ? e * e : 1
    ctx.save()
    ctx.globalAlpha = b.out ? e : 1
    ctx.translate(b.x, b.y + (b.out ? b.fall * 18 : 0))
    ctx.scale(s, s)
    const r = b.r
    ctx.fillStyle = 'rgba(0,0,0,0.3)'
    ctx.beginPath()
    ctx.ellipse(3, 5, r, r * 0.95, 0, 0, Math.PI * 2)
    ctx.fill()

    if (b.kind === 'rock') {
      const j = [1, 0.92, 1.05, 0.9, 1, 0.95, 1.04, 0.9, 0.98]
      ctx.beginPath()
      j.forEach((k, i) => {
        const a = (i / j.length) * Math.PI * 2
        const px = Math.cos(a) * r * k
        const py = Math.sin(a) * r * k
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      })
      ctx.closePath()
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r)
      g.addColorStop(0, '#9aa0aa')
      g.addColorStop(1, '#4a4e57')
      ctx.fillStyle = g
      ctx.fill()
      ctx.strokeStyle = '#2d3036'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.font = 'bold 14px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(Math.max(0, b.ttl)), 0, 0)
    } else if (b.kind === 'piece') {
      const team = b.owner === 0 ? '#c62828' : '#2e7d32'
      const oct = (rr: number) => {
        ctx.beginPath()
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8
          const px = Math.cos(a) * rr
          const py = Math.sin(a) * rr
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.closePath()
      }
      oct(r)
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r)
      g.addColorStop(0, '#fbebc2')
      g.addColorStop(1, '#d9b36a')
      ctx.fillStyle = g
      ctx.fill()
      ctx.strokeStyle = team
      ctx.lineWidth = 3
      ctx.stroke()
      oct(r * 0.82)
      ctx.lineWidth = 1.2
      ctx.stroke()
      const pc = PIECES.find((x) => x.id === b.pid)
      if (pc) {
        ctx.fillStyle = team
        ctx.font = `bold ${r * 1.05}px "Noto Serif KR", "Batang", "SimSun", serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(b.owner === 0 ? pc.han : pc.cho, 0, r * 0.05)
      }
    } else if (b.kind === 'stone') {
      const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r)
      if (b.owner === 0) {
        g.addColorStop(0, '#666')
        g.addColorStop(1, '#0a0a0a')
      } else {
        g.addColorStop(0, '#ffffff')
        g.addColorStop(1, '#c9c9c9')
      }
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = this.mode === 'item' ? (b.owner === 0 ? '#c62828' : '#2e7d32') : b.owner === 0 ? '#000' : '#9a9a9a'
      ctx.lineWidth = this.mode === 'item' ? 3 : 1
      ctx.stroke()
    } else {
      const base = b.owner === 0 ? '#e53935' : '#1e88e5'
      const dark = b.owner === 0 ? '#9f1d1a' : '#125a9c'
      const teeth = 12
      ctx.beginPath()
      for (let i = 0; i < teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2
        const rr = i % 2 === 0 ? r : r * 0.88
        const px = Math.cos(a) * rr
        const py = Math.sin(a) * rr
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fillStyle = base
      ctx.fill()
      ctx.strokeStyle = dark
      ctx.lineWidth = 2
      ctx.stroke()
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 1, 0, 0, r * 0.75)
      g.addColorStop(0, 'rgba(255,255,255,0.55)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = dark
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2)
      ctx.stroke()
    }
    if (this.st.seal[b.owner] >= 0 && this.bodies[this.st.seal[b.owner]] === b && !b.out) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = `${r}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('🔒', 0, 0)
    }
    ctx.restore()
  }

  private drawTurnHint() {
    if (this.phase !== 'aim' || this.drag) return
    const { ctx } = this
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5)
    for (const b of this.bodies) {
      if (b.out || b.owner !== this.turn || b.kind === 'rock') continue
      if (this.mode === 'cap' && this.shot[b.owner]) continue
      if (this.st.seal[b.owner] >= 0 && this.bodies[this.st.seal[b.owner]] === b) continue
      ctx.strokeStyle = `rgba(255,214,64,${0.35 + pulse * 0.5})`
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r + 5 + pulse * 3, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  private drawAim() {
    const d = this.drag
    if (!d) return
    const { ctx } = this
    const b = d.body
    const dx = b.x - d.px
    const dy = b.y - d.py
    const pull = hypot(dx, dy)
    if (pull < 1) return
    const power = clamp(pull, 0, this.P.maxPull) / this.P.maxPull
    const ux = dx / pull
    const uy = dy / pull
    const col = `hsl(${120 - 120 * power}, 90%, 55%)`

    // 고무줄(당기는 쪽)
    const pl = Math.min(pull, this.P.maxPull)
    const hx = b.x - ux * pl
    const hy = b.y - uy * pl
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(b.x, b.y)
    ctx.lineTo(hx, hy)
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.beginPath()
    ctx.arc(hx, hy, 9, 0, Math.PI * 2)
    ctx.fill()

    // 조준선(발사 방향)
    const len = 50 + power * 260
    const ex = b.x + ux * len
    const ey = b.y + uy * len
    ctx.strokeStyle = col
    ctx.lineWidth = 4
    ctx.setLineDash([4, 9])
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(b.x + ux * b.r, b.y + uy * b.r)
    ctx.lineTo(ex, ey)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineCap = 'butt'
    ctx.fillStyle = col
    ctx.beginPath()
    ctx.moveTo(ex + ux * 14, ey + uy * 14)
    ctx.lineTo(ex - uy * 8, ey + ux * 8)
    ctx.lineTo(ex + uy * 8, ey - ux * 8)
    ctx.closePath()
    ctx.fill()

    // 파워 게이지(링 + %)
    ctx.lineWidth = 6
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'
    ctx.beginPath()
    ctx.arc(b.x, b.y, b.r + 9, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = col
    ctx.beginPath()
    ctx.arc(b.x, b.y, b.r + 9, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2)
    ctx.stroke()
    ctx.font = 'bold 15px sans-serif'
    ctx.textAlign = 'center'
    const mul = this.limitFor(b) / this.P.maxSpeed
    const txt = `${Math.round(power * 100)}%${Math.abs(mul - 1) > 0.01 ? ` (×${mul.toFixed(2)})` : ''}`
    const ty = b.y - b.r - 20 < 14 ? b.y + b.r + 28 : b.y - b.r - 20
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'
    ctx.strokeText(txt, b.x, ty)
    ctx.fillStyle = '#fff'
    ctx.fillText(txt, b.x, ty)
  }

  private drawCapDistances() {
    const { ctx } = this
    const t = CAP.table
    ctx.font = 'bold 16px sans-serif'
    ctx.textAlign = 'center'
    this.bodies.forEach((b, i) => {
      const d = this.capDist[i]
      if (d === null) return
      ctx.strokeStyle = i === 0 ? '#ffcdd2' : '#bbdefb'
      ctx.lineWidth = 2
      ctx.setLineDash([6, 5])
      ctx.beginPath()
      ctx.moveTo(b.x + b.r, b.y)
      ctx.lineTo(t.x1, b.y)
      ctx.stroke()
      ctx.setLineDash([])
      const txt = `${d.toFixed(1)}cm`
      const mx = (b.x + b.r + t.x1) / 2
      const my = b.y - 10
      ctx.lineWidth = 4
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'
      ctx.strokeText(txt, mx, my)
      ctx.fillStyle = '#fff'
      ctx.fillText(txt, mx, my)
    })
  }
}
