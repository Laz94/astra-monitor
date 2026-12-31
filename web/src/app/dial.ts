/**
 * Прилад зі щитка: біла шкала, червона стрілка. Стрілка коротка й ходить по краю,
 * щоб число посередині читалось одним поглядом.
 */
export interface Dial {
  /** Датчик, який відкриється після дотику */
  id: string;
  label: string;
  value: number | null;
  /** Число, вже оформлене для показу */
  text: string;
  unit: string;
  lo: number;
  hi: number;
  /** Підписані поділки */
  marks: number[];
  /** Червона зона, від і до */
  danger?: [from: number, to: number];
  /** Клас оцінки: warn або bad */
  level?: string;
}

const START = -120;
const SWEEP = 240;
const angle = (d: Pick<Dial, 'lo' | 'hi'>, v: number) =>
  START + SWEEP * Math.max(0, Math.min(1, (v - d.lo) / (d.hi - d.lo)));

const point = (degrees: number, radius: number): [string, string] => {
  const a = ((degrees - 90) * Math.PI) / 180;
  return [(60 + radius * Math.cos(a)).toFixed(2), (60 + radius * Math.sin(a)).toFixed(2)];
};

export function dialSvg(d: Dial, ticks = 30, numerals = true): string {
  let scale = '';
  for (let i = 0; i <= ticks; i++) {
    const v = d.lo + ((d.hi - d.lo) * i) / ticks;
    const isMark = d.marks.some((m) => Math.abs(m - v) < (d.hi - d.lo) / ticks / 2);
    const [x1, y1] = point(angle(d, v), isMark ? 48 : 51.5);
    const [x2, y2] = point(angle(d, v), 56);
    const isDanger = d.danger && v >= d.danger[0] && v <= d.danger[1];
    scale += `<path d="M${x1} ${y1}L${x2} ${y2}" class="${isDanger ? 'dz' : isMark ? 'mk' : 'tk'}"/>`;
  }
  const numbers = numerals
    ? d.marks
        .map((m) => {
          const [x, y] = point(angle(d, m), 40.5);
          return `<text x="${x}" y="${y}" class="nm">${m}</text>`;
        })
        .join('')
    : '';
  const turn = angle(d, d.value ?? d.lo);
  return `<svg viewBox="0 0 120 96" class="dial-s" aria-hidden="true">${scale}${numbers}<path d="M60 3.500L60 17" class="nd${d.value == null ? ' rest' : ''}" style="transform:rotate(${turn.toFixed(1)}deg)"/></svg>`;
}

export const dialButton = (d: Dial): string =>
  `<button class="dial" data-s="${d.id}">${dialSvg(d, 24, false)}<span class="num ${d.level ?? ''}">${d.text}<i>${d.unit}</i></span><small>${d.label}</small></button>`;
