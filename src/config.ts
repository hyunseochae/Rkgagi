// 손맛 튜닝용 상수 모음. 여기 값만 바꾸면 물리/연출이 바뀝니다.
export type ModeId = 'alkkagi' | 'cap'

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

export const MODE_LABEL: Record<ModeId, string> = {
  alkkagi: '알까기',
  cap: '병뚜껑 내기',
}
export const PLAYER_NAME: Record<ModeId, [string, string]> = {
  alkkagi: ['흑돌', '백돌'],
  cap: ['빨강(P1)', '파랑(P2)'],
}
