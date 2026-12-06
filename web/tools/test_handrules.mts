/** 手势判定规则的离线单测（node --experimental-strip-types 直接跑 TS）。 */
import { classifyHands } from '../src/gestureRules.ts'

const MAP: Record<string, number> = { Closed_Fist: 0, Open_Palm: 2 }
const TWO = 1

const cases: { tops: { name: string; score: number }[]; want: { idx: number; name: string } | null }[] = [
  { tops: [{ name: 'Closed_Fist', score: 0.9 }], want: { idx: 0, name: 'Closed_Fist' } },
  { tops: [{ name: 'Open_Palm', score: 0.9 }], want: { idx: 2, name: 'Open_Palm' } },
  {
    tops: [
      { name: 'Open_Palm', score: 0.9 },
      { name: 'Open_Palm', score: 0.8 },
    ],
    want: { idx: 1, name: 'BOTH_OPEN' },
  },
  {
    tops: [
      { name: 'Closed_Fist', score: 0.9 },
      { name: 'Open_Palm', score: 0.8 },
    ],
    want: null,
  },
  {
    tops: [
      { name: 'Victory', score: 0.9 },
      { name: 'Victory', score: 0.8 },
    ],
    want: null,
  },
  { tops: [], want: null },
]

let pass = 0
for (const [i, c] of cases.entries()) {
  const got = classifyHands(c.tops, MAP, TWO)
  const ok =
    (got === null && c.want === null) ||
    (got !== null && c.want !== null && got.idx === c.want.idx && got.name === c.want.name)
  console.log(`${ok ? 'PASS' : 'FAIL'} case${i} hands=${c.tops.map((t) => t.name).join('+') || 'none'} -> ${got ? `${got.name}/${got.idx}` : 'null'}`)
  if (ok) pass += 1
}
console.log(`\n${pass}/${cases.length} passed`)
process.exit(pass === cases.length ? 0 : 1)
