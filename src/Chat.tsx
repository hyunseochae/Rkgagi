import { useEffect, useRef, useState } from 'react'
import type { Net } from './net'

export default function Chat({ net, defaultOpen }: { net: Net; defaultOpen: boolean }) {
  const [msgs, setMsgs] = useState(net.chat)
  const [open, setOpen] = useState(defaultOpen)
  const [unread, setUnread] = useState(0)
  const [text, setText] = useState('')
  const openRef = useRef(open)
  openRef.current = open
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const off = net.onMessage((m) => {
      if (m.t !== 'chat') return
      setMsgs(net.chat)
      if (!openRef.current && !m.system) setUnread((u) => u + 1)
    })
    return () => {
      off()
    }
  }, [net])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [msgs, open])

  const send = () => {
    const t = text.trim()
    if (!t) return
    net.send({ t: 'chat', text: t } as never)
    setText('')
  }

  if (!open) {
    return (
      <button
        className="chat-fab"
        onClick={() => {
          setOpen(true)
          setUnread(0)
        }}
      >
        💬 채팅{unread > 0 && <span className="unread">{unread}</span>}
      </button>
    )
  }

  return (
    <div className="chat">
      <div className="chat-head">
        <b>💬 채팅</b>
        <button className="mini" onClick={() => setOpen(false)}>접기</button>
      </div>
      <div className="chat-list" ref={listRef}>
        {msgs.map((m, i) =>
          m.system ? (
            <div key={i} className="chat-sys">{m.text}</div>
          ) : (
            <div key={i} className={`chat-msg ${m.from === net.myName ? 'mine' : ''}`}>
              <span className="chat-from">{m.role === 'spectator' ? '👀' : '🎮'} {m.from}</span> {m.text}
            </div>
          ),
        )}
      </div>
      <div className="chat-input">
        <input
          value={text}
          maxLength={200}
          placeholder="메시지 입력"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
        />
        <button onClick={send}>전송</button>
      </div>
    </div>
  )
}
