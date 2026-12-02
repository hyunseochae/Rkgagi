// 외부 오디오 파일 없이 Web Audio API로 효과음을 합성합니다.
let ctx: AudioContext | null = null
let noiseBuf: AudioBuffer | null = null
let lastHit = 0

function ac(): AudioContext | null {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!C) return null
    ctx = new C()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function noise(c: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.1), c.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  return noiseBuf
}

function tone(c: AudioContext, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
  const t = c.currentTime + delay
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(c.destination)
  o.start(t)
  o.stop(t + dur + 0.02)
}

export const sfx = {
  unlock() {
    ac()
  },
  /** power: 0~1 */
  hit(power: number) {
    const c = ac()
    if (!c) return
    const now = performance.now()
    if (now - lastHit < 25) return
    lastHit = now
    const p = Math.min(1, Math.max(0, power))
    const t = c.currentTime
    const src = c.createBufferSource()
    src.buffer = noise(c)
    const bp = c.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1800 + p * 1500
    const g = c.createGain()
    g.gain.setValueAtTime(0.15 + p * 0.5, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
    src.connect(bp).connect(g).connect(c.destination)
    src.start(t)
    src.stop(t + 0.06)
    tone(c, 'sine', 900 - p * 300, 220, 0.09, 0.15 + p * 0.35)
  },
  wall(power: number) {
    const c = ac()
    if (!c) return
    tone(c, 'triangle', 260, 120, 0.08, 0.1 + Math.min(1, power) * 0.25)
  },
  launch(power: number) {
    const c = ac()
    if (!c) return
    tone(c, 'sine', 180 + power * 120, 60, 0.12, 0.25 + power * 0.25)
  },
  fall() {
    const c = ac()
    if (!c) return
    tone(c, 'sine', 700, 80, 0.6, 0.25)
  },
  miss() {
    const c = ac()
    if (!c) return
    tone(c, 'sawtooth', 320, 70, 0.35, 0.18)
  },
  tick() {
    const c = ac()
    if (!c) return
    tone(c, 'triangle', 1000, 900, 0.04, 0.12)
  },
  item() {
    const c = ac()
    if (!c) return
    tone(c, 'square', 440, 880, 0.12, 0.12)
    tone(c, 'square', 660, 1320, 0.14, 0.1, 0.07)
  },
  win() {
    const c = ac()
    if (!c) return
    ;[523, 659, 784, 1047].forEach((f, i) => tone(c, 'triangle', f, f, 0.25, 0.25, i * 0.12))
  },
  draw() {
    const c = ac()
    if (!c) return
    tone(c, 'triangle', 440, 330, 0.3, 0.2)
    tone(c, 'triangle', 330, 330, 0.3, 0.2, 0.2)
  },
}
