// 손맛 튜닝용 상수 모음. 여기 값만 바꾸면 물리/연출이 바뀝니다.
export type ModeId = 'alkkagi' | 'cap' | 'item'

export interface PhysicsCfg {
  /** 속도 비례 감속 (1/초). 클수록 빨리 미끄러짐이 줄어듦 */
  friction: number
  /** 일정 감속 (px/초²). 낮은 속도에서 멈추는 느낌 */
  decel: number
  /** 물체 간 반발 계수 */
  restitution: number
  /** 벽 반발 계수 (병뚜껑 테이블 옆벽) */
  wallRestitution: number
  /** 최대 발사 속도 (px/초) */
  maxSpeed: number
  /** 이만큼 당기면 최대 파워 (논리 px) */
  maxPull: number
  /** 이 거리보다 적게 당기면 발사 취소 */
  minPull: number
  /** 이 속도 미만이면 정지로 간주 */
  stopSpeed: number
  /** 물체 반지름 */
  radius: number
}

export const COMMON = {
  substeps: 6,
  /** 낙사 애니메이션 시간(초) */
  fallTime: 0.7,
  /** 모든 움직임이 멈춘 뒤 턴 전환까지 대기(초) */
  settleDelay: 0.25,
  /** 이펙트/효과음이 발생하는 최소 충돌 속도 */
  hitFxMinSpeed: 40,
  /** 선공 뽑기 연출 시간(ms) */
  introMs: 4400,
  /** 발사 시 삑사리(방향/힘 엉망) 확률 */
  misfireRate: 0.05,
}

export const ALKKAGI = {
  canvas: { w: 640, h: 640 },
  board: { x: 40, y: 40, size: 560 },
  stonesPerSide: 5,
  gridLines: 15,
  physics: {
    friction: 1.6,
    decel: 120,
    restitution: 0.9,
    wallRestitution: 0.5,
    maxSpeed: 1000,
    maxPull: 140,
    minPull: 10,
    stopSpeed: 8,
    radius: 21,
  } as PhysicsCfg,
}

export const CAP = {
  canvas: { w: 1000, h: 440 },
  /** 테이블: x1 이 절벽 */
  table: { x0: 40, x1: 900, y0: 40, y1: 400 },
  startLineX: 120,
  /** 논리 px → cm 변환 (10px = 1cm) */
  pxPerCm: 10,
  physics: {
    friction: 1.2,
    decel: 100,
    restitution: 0.85,
    wallRestitution: 0.55,
    maxSpeed: 1300,
    maxPull: 150,
    minPull: 10,
    stopSpeed: 8,
    radius: 22,
  } as PhysicsCfg,
}

export const PIECES = [
  // 클수록 무겁고(질량 ∝ 반지름²) 발사 파워(pw)도 강함
  { id: 'cha', r: 26, pw: 1.12, han: '車', cho: '車' },
  { id: 'ma', r: 20, pw: 0.9, han: '馬', cho: '馬' },
  { id: 'king', r: 30, pw: 1.25, han: '漢', cho: '楚' },
  { id: 'po', r: 23, pw: 1.0, han: '包', cho: '包' },
  { id: 'jol', r: 17, pw: 0.78, han: '兵', cho: '卒' },
] as const
export type PieceId = (typeof PIECES)[number]['id']

export const ITEM = {
  canvas: ALKKAGI.canvas,
  board: ALKKAGI.board,
  gridLines: ALKKAGI.gridLines,
  physics: { ...ALKKAGI.physics, radius: 20 } as PhysicsCfg,
  /** 바둑알 아이템 */
  extraStone: { r: 14, m: 0.5 },
  rock: { r: 28, shots: 4 },
  /** 한 번에 들 수 있는 아이템 수 */
  maxItems: 3,
  injuredMul: 0.3,
  powerMul: 1.6,
  iceMul: 0.25,
  bomb: { radius: 250, impulse: 850 },
}

export type ItemId = 'extra' | 'injured' | 'power' | 'rock' | 'ice' | 'bomb' | 'seal' | 'double'
export const ITEMS: Record<ItemId, { icon: string; name: string; desc: string }> = {
  extra: { icon: '⚫', name: '바둑알 추가', desc: '내 진영에 작은 바둑알 1개 추가' },
  injured: { icon: '🤕', name: '팔을 다쳤다', desc: '상대 다음 샷 파워 70% 감소' },
  power: { icon: '💪', name: '괴력', desc: '내 이번 샷 파워 1.6배' },
  rock: { icon: '🪨', name: '바위 소환', desc: '판 한가운데에 바위 설치 (4번 샷 후 사라짐)' },
  ice: { icon: '🧊', name: '빙판', desc: '이번 샷 동안 바닥이 미끄러워짐' },
  bomb: { icon: '💣', name: '폭탄', desc: '판 중앙에서 폭발! 모든 알이 튕겨 나감' },
  seal: { icon: '🔒', name: '큰 알 봉인', desc: '상대의 가장 큰 알을 다음 턴 못 쓰게 함' },
  double: { icon: '⚡', name: '연속 샷', desc: '이번 턴에 한 번 더 쏜다' },
}
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[]

export const MODE_LABEL: Record<ModeId, string> = {
  alkkagi: '알까기',
  item: '아이템전',
  cap: '병뚜껑 내기',
}
export const PLAYER_NAME: Record<ModeId, [string, string]> = {
  alkkagi: ['흑돌', '백돌'],
  item: ['한(홍)', '초(청)'],
  cap: ['빨강(P1)', '파랑(P2)'],
}
