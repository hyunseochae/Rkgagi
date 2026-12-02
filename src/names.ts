const ADJ = ['용감한', '빠른', '졸린', '배고픈', '행복한', '수상한', '조용한', '신나는', '엉뚱한', '느긋한', '날쌘', '든든한']
const ANIMAL = ['호랑이', '토끼', '고양이', '펭귄', '다람쥐', '곰돌이', '너구리', '오리', '여우', '판다', '수달', '강아지']
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

export const randomName = () => `${pick(ADJ)} ${pick(ANIMAL)}`

const KEY = 'alkkagi-nickname'
export const loadName = () => {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}
export const saveName = (n: string) => {
  try {
    localStorage.setItem(KEY, n)
  } catch {
    /* ignore */
  }
}
