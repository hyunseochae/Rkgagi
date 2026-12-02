import { ITEMS, PLAYER_NAME } from './config'
import type { HudState } from './game'

interface Props {
  hud: HudState
  /** 내가 조작 가능한 플레이어(null이면 로컬: 현재 턴 플레이어) */
  local: 0 | 1 | null
  spectator: boolean
  onUse: (idx: number) => void
}

export default function ItemBar({ hud, local, spectator, onUse }: Props) {
  const it = hud.items
  if (!it) return null
  const names = PLAYER_NAME.item
  const canUse = hud.phase === 'aim' && !it.used && !spectator
  // 내 아이템만 보임 (관전자는 둘 다 가림, 로컬 한 화면은 현재 턴 플레이어 것만)
  const visible = spectator ? -1 : local === null ? hud.turn : local

  return (
    <div className="itembar">
      {it.toast && <div className="toast">{it.toast}</div>}
      {[0, 1].map((o) => {
        const mine = !spectator && (local === null ? hud.turn === o : local === o)
        const chips: string[] = []
        if (it.dmg[o]) chips.push('🤕 파워 -70%')
        if (it.pow[o]) chips.push('💪 파워 ×1.6')
        if (it.seal[o] >= 0) chips.push('🔒 큰 알 봉인')
        if (it.dbl[o]) chips.push('⚡ 연속 샷')
        return (
          <div key={o} className={`itemrow p${o} ${hud.turn === o && hud.phase !== 'over' ? 'turn' : ''}`}>
            <span className="rowname">{names[o]}</span>
            <div className="cards">
              {it.inv[o].length === 0 && <span className="empty">아이템 없음</span>}
              {o !== visible &&
                it.inv[o].map((_, i) => (
                  <div key={i} className="icard back" title="상대의 아이템 (비공개)">
                    <span className="ic">🎴</span>
                    <b>비공개</b>
                  </div>
                ))}
              {o === visible && it.inv[o].map((id, i) => (
                <button
                  key={i}
                  className="icard"
                  disabled={!(mine && hud.turn === o && canUse)}
                  onClick={() => onUse(i)}
                  title={ITEMS[id].desc}
                >
                  <span className="ic">{ITEMS[id].icon}</span>
                  <b>{ITEMS[id].name}</b>
                  <small>{ITEMS[id].desc}</small>
                </button>
              ))}
            </div>
            <div className="chips">
              {chips.map((c) => (
                <span key={c} className="chip">{c}</span>
              ))}
              {o === hud.turn && it.ice && <span className="chip ice">🧊 빙판</span>}
            </div>
          </div>
        )
      })}
      <div className="hint">턴마다 아이템을 1개 받아요 (최대 3개). 한 턴에 아이템은 1개만 쓸 수 있어요. 알은 클수록 무겁고 파워가 세요!</div>
    </div>
  )
}
