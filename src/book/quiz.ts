// 복습 문제. 장마다 quiz/<id>.json 에 문제를 적는다. 필요할 때 불러온다.

export interface Question {
  /** 답을 설명하는 단계. */
  step: string
  q: string
  /** 보기. 첫 번째가 정답이고, 보여 줄 때 섞는다. */
  a: string[]
  /** 왜 그런지. */
  why: string
}

const files = import.meta.glob<Question[]>('./quiz/*.json', { eager: true, import: 'default' })

export const questionsOf = (id: string): readonly Question[] => files[`./quiz/${id}.json`] ?? []
