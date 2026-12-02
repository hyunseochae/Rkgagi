import { useCallback, useEffect, useRef, useState } from 'react'
import GameCanvas from './GameCanvas'
import { MODE_LABEL, PLAYER_NAME, type ModeId } from './config'
import type { Game, HudState, Owner } from './game'
import ItemBar from './ItemBar'
import IntroOverlay from './IntroOverlay'
import { Net } from './net'
import Chat from './Chat'
import { loadName, randomName, saveName } from './names'

type Screen = 'lobby' | 'local' | 'online'

const params = new URLSearchParams(window.location.search)
const initialRoom = params.get('room')?.toUpperCase() ?? ''
const initialWatch = params.get('watch') === '1'

export default function App() {
  const [screen, setScreen] = useState<Screen>('lobby')
  const [mode, setMode] = useState<ModeId>('alkkagi')
  const [round, setRound] = useState(0)
  const [hud, setHud] = useState<HudState | null>(null)
  const [net, setNet] = useState<Net | null>(null)
  const [, setTick] = useState(0)
  const [started, setStarted] = useState(false)
  const [joinCode, setJoinCode] = useState(initialRoom)
  const [copied, setCopied] = useState(false)
  const gameRef = useRef<Game | null>(null)
  const [nick, setNick] = useState(loadName())

  const finalName = () => {
    const n = nick.trim().slice(0, 12)
    if (n) saveName(n)
    return n || randomName()
  }

  const onHud = useCallback((h: HudState) => setHud(h), [])

  const leave = useCallback(() => {
    setNet((n) => {
      n?.close()
      return null
    })
    setStarted(false)
    setHud(null)
    setRound((r) => r + 1)
    setScreen('lobby')
    window.history.replaceState(null, '', window.location.pathname)
  }, [])

  // 온라인: 상태/메시지 구독
  useEffect(() => {
    if (!net) return
    const offStatus = net.onStatus(() => {
      setTick((t) => t + 1)
      if (net.status === 'connected' && net.role === 'host') setStarted(true)
    })
    const offMsg = net.onMessage((m) => {
      if (m.t === 'room') {
        // 새로 들어온 사람(게스트/관전자)에게 현재 모드 알려주기
        if (net.role === 'host' && m.event?.kind === 'joined') net.send({ t: 'hello', mode })
      } else if (m.t === 'hello') {
        setMode(m.mode)
        setStarted(true)
      } else if (m.t === 'mode') {
        setMode(m.mode)
        setHud(null)
      } else if (m.t === 'restart') {
        setRound((r) => r + 1)
      }
    })
    return () => {
      offStatus()
      offMsg()
    }
  }, [net, mode])

  const createRoom = () => {
    setNet(new Net({ create: true, name: finalName() }))
    setScreen('online')
  }
  const joinRoom = (want: 'player' | 'spectator') => {
    if (joinCode.trim().length < 4) return
    setNet(new Net({ create: false, code: joinCode, want, name: finalName() }))
    setScreen('online')
  }

  const changeMode = (m: ModeId) => {
    if (m === mode) return
    setMode(m)
    setHud(null)
    net?.send({ t: 'mode', mode: m })
  }
  const restart = () => {
    setRound((r) => r + 1)
    net?.send({ t: 'restart' })
  }

  const base = `${window.location.origin}${window.location.pathname}`
  const copy = async (watch = false) => {
    try {
      await navigator.clipboard.writeText(`${base}?room=${net?.code}${watch ? '&watch=1' : ''}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* ignore */
    }
  }

  // ───── 로비 ─────
  if (screen === 'lobby') {
    return (
      <div className="lobby">
        <div className="panel">
          <div className="logo" aria-hidden>
            <span className="coin black" />
            <span className="coin gold">漢</span>
            <span className="coin white" />
          </div>
          <h1>알까기 <i>&amp;</i> 병뚜껑</h1>
          <p className="sub">친구와 온라인으로 한 판!</p>

          <label className="field">
            <span>내 이름</span>
            <input
              className="nick"
              value={nick}
              maxLength={12}
              onChange={(e) => setNick(e.target.value)}
              placeholder="비우면 랜덤 이름이 붙어요"
            />
          </label>

          <button className="cta" onClick={createRoom}>🎮 새 방 만들기</button>

          <div className="divider"><span>또는 코드로 입장</span></div>

          <input
            className="codebox"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="방 코드 4자리"
            maxLength={4}
            onKeyDown={(e) => e.key === 'Enter' && joinRoom(initialWatch ? 'spectator' : 'player')}
            autoCapitalize="characters"
            autoComplete="off"
          />
          <div className="joinrow">
            <button className="cta2" onClick={() => joinRoom('player')} disabled={joinCode.trim().length < 4}>참가하기</button>
            <button className="cta3" onClick={() => joinRoom('spectator')} disabled={joinCode.trim().length < 4}>👀 관전</button>
          </div>

          <button className="ghost" onClick={() => setScreen('local')}>한 화면에서 둘이 하기 →</button>
        </div>
      </div>
    )
  }

  // ───── 온라인 대기/에러 ─────
  const online = screen === 'online' && net
  if (online && (!started || net.status === 'error' || net.status === 'closed')) {
    const failed = net.status === 'error' || net.status === 'closed'
    return (
      <div className="lobby">
        <div className="panel">
        {failed ? (
          <>
            <h2>{net.status === 'closed' ? '상대와 연결이 끊겼어요' : '연결 실패'}</h2>
            {net.error && <p className="sub">{net.error}</p>}
          </>
        ) : net.role === 'host' ? (
          <>
            <h2>친구를 기다리는 중…</h2>
            {net.code ? (
              <>
                <div className="code">{net.code}</div>
                <p className="sub">친구에게 이 코드를 알려주거나 링크를 보내세요.</p>
                <button className="big" onClick={() => copy()}>{copied ? '복사됨!' : '🔗 초대 링크 복사'}</button>
              </>
            ) : (
              <p className="sub">방을 만드는 중…</p>
            )}
          </>
        ) : (
          <h2>방 {net.code}에 접속하는 중…</h2>
        )}
        <button className="ghost" onClick={leave}>← 로비로</button>
        </div>
      </div>
    )
  }

  // ───── 게임 ─────
  const spectator = !!online && net.role === 'spectator'
  const local: Owner | null = online && !spectator ? (net.role === 'host' ? 0 : 1) : null
  const names = PLAYER_NAME[mode]
  const over = hud?.phase === 'over'
  const turn = hud?.turn ?? 0
  let message = hud?.message ?? ''
  if (spectator && hud?.phase === 'aim') {
    message = `${names[turn]} 차례`
  } else if (local !== null && hud?.phase === 'aim') {
    message = turn === local ? `내 차례! ${names[turn]}을(를) 잡아 당겼다 놓으세요` : '상대 차례예요… 기다리는 중'
  }

  return (
    <div className="app">
      <header className="hud">
        <div className="modes">
          {(Object.keys(MODE_LABEL) as ModeId[]).map((m) => (
            <button key={m} className={m === mode ? 'tab active' : 'tab'} disabled={spectator} onClick={() => changeMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>

        <div className="status">
          {[0, 1].map((i) => (
            <div key={i} className={`player p${i} ${mode} ${!over && hud?.phase !== 'intro' && turn === i ? 'on' : ''}`}>
              <span className="dot" />
              <span>{names[i]}{local === i ? ' (나)' : ''}</span>
              {online && (i === 0 ? net.names.host : net.names.guest) && <small>{i === 0 ? net.names.host : net.names.guest}</small>}
              {mode !== 'cap' && <b>{hud?.counts[i] ?? 5}개</b>}
            </div>
          ))}
        </div>

        <div className="modes">
          {online && (
            <span className="badge">
              {spectator ? '👀 관전 중' : ''} {net.spectators > 0 ? `👀 ${net.spectators}` : ''}
            </span>
          )}
          {!spectator && <button className="restart" onClick={restart}>↻ 재시작</button>}
          <button className="restart" onClick={leave}>나가기</button>
        </div>
      </header>

      <div className="msg">{message}</div>
      {online && net.notice && <div className="notice">{net.notice}</div>}
      {online && net.role === 'host' && !net.guestPresent && (
        <div className="notice">
          상대가 나갔어요. 코드 <b>{net.code}</b>로 다시 들어올 수 있어요.
          <button className="mini" onClick={() => copy()}>{copied ? '복사됨!' : '초대 링크'}</button>
        </div>
      )}
      {online && net.role === 'host' && (
        <div className="notice sm">
          관전 링크: <button className="mini" onClick={() => copy(true)}>복사</button>
        </div>
      )}

      {online && <Chat net={net} defaultOpen={spectator} />}

      <div className="stage-wrap">
        <GameCanvas mode={mode} round={round} onHud={onHud} net={online ? net : undefined} local={local} gameRef={gameRef} />
        {hud?.phase === 'intro' && (
          <IntroOverlay
            key={`${round}-${mode}`}
            mode={mode}
            first={hud.turn}
            nicks={online ? [net.names.host, net.names.guest] : ['', '']}
            local={local}
          />
        )}
        {over && (
          <div className="overlay">
            <div className="card">
              <h2>
                {hud!.winner === 'draw'
                  ? '🤝 무승부'
                  : local !== null
                    ? hud!.winner === local ? '🏆 이겼어요!' : '😢 졌어요…'
                    : `🏆 ${names[hud!.winner as 0 | 1]} 승리!`}
              </h2>
              <p>{hud!.message}</p>
              {!spectator && <button onClick={restart}>다시 하기</button>}
            </div>
          </div>
        )}
      </div>
      {mode === 'item' && hud?.items && (
        <ItemBar hud={hud} local={local} spectator={spectator} onUse={(i) => gameRef.current?.useItem(i)} />
      )}

    </div>
  )
}
