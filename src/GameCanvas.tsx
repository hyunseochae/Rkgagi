import { useEffect, useRef } from 'react'
import { ALKKAGI, CAP, ITEM, type ModeId } from './config'
import { Game, type HudState, type Owner } from './game'
import type { Net } from './net'

interface Props {
  mode: ModeId
  round: number
  onHud: (h: HudState) => void
  net?: Net
  local: Owner | null
  gameRef?: { current: Game | null }
}

export default function GameCanvas({ mode, round, onHud, net, local, gameRef }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const hudRef = useRef(onHud)
  hudRef.current = onHud
  const cfg = mode === 'alkkagi' ? ALKKAGI : mode === 'item' ? ITEM : CAP
  const ratio = cfg.canvas.w / cfg.canvas.h

  useEffect(() => {
    const game = new Game(ref.current!, mode, (h) => hudRef.current(h), { local, net })
    if (gameRef) gameRef.current = game
    return () => {
      if (gameRef && gameRef.current === game) gameRef.current = null
      game.destroy()
    }
  }, [mode, round, net, local, gameRef])

  return (
    <div className="stage" style={{ width: `min(100%, calc((100dvh - ${mode === 'item' ? 310 : 190}px) * ${ratio}))`, aspectRatio: `${cfg.canvas.w} / ${cfg.canvas.h}` }}>
      <canvas ref={ref} />
    </div>
  )
}
