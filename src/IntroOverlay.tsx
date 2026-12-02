import { useEffect, useState } from 'react'
import { PLAYER_NAME, type ModeId } from './config'
import { sfx } from './sound'

interface Props {
  mode: ModeId
  /** 선공으로 정해진 플레이어 */
  first: 0 | 1
  nicks: [string, string]
  /** 내가 맡은 쪽(null이면 한 화면/관전) */
  local: 0 | 1 | null
}

const FAST = 12
const SLOW = [130, 170, 220, 290, 380, 500, 650]

export default function IntroOverlay({ mode, first, nicks, local }: Props) {
  const total = FAST + SLOW.length
  const start = (first + total - 1) % 2 // 마지막 칸이 항상 first가 되도록
  const [step, setStep] = useState(0)
  const done = step >= total - 1
  const hi = (start + step) % 2

  useEffect(() => {
    if (step >= total - 1) {
      sfx.win()
      return
    }
    const delay = step < FAST ? 90 : SLOW[step - FAST]
    const t = setTimeout(() => {
      sfx.tick()
      setStep((s) => s + 1)
    }, delay)
    return () => clearTimeout(t)
  }, [step, total])

  const names = PLAYER_NAME[mode]
  const label = (i: 0 | 1) => nicks[i] || names[i]

  return (
    <div className="overlay intro">
      <div className="card introcard">
        <h2>{done ? `🎉 ${label(first)} 선공!` : '🎲 선공 뽑는 중…'}</h2>
        <div className="picks">
          {([0, 1] as const).map((i) => (
            <div key={i} className={`pick p${i} ${mode} ${hi === i ? 'hi' : ''} ${done ? (first === i ? 'win' : 'lose') : ''}`}>
              <span className="dot" />
              <b>{names[i]}</b>
              {nicks[i] && <small>{nicks[i]}</small>}
              {local === i && <em>나</em>}
              {done && first === i && <span className="firstbadge">선공</span>}
            </div>
          ))}
        </div>
        {done && local !== null && <p>{local === first ? '내가 먼저 시작해요!' : '상대가 먼저 시작해요'}</p>}
      </div>
    </div>
  )
}
