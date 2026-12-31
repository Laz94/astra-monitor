import uPlot from 'uplot';

export type Point = [time: number, value: number];
interface ChartOptions {
  height: number;
  /** Фіксовані межі осі. Без них межі беруться з даних. */
  min?: number;
  max?: number;
  unit?: string;
  color?: string;
  /** Ледь помітний графік без осей для списків */
  compact?: boolean;
}
interface ChartHost extends HTMLElement {
  chart?: uPlot;
}

const AXIS = { stroke: '#94989e', font: '13px "Sofia Sans Variable", sans-serif' };
const GRID = { stroke: 'rgba(255,255,255,.06)', width: 1 };
const number = (v: number) =>
  v.toLocaleString('uk-UA', { maximumFractionDigits: Math.abs(v) < 10 ? 1 : 0 }).replace(/\s/g, ' ');

/** Довгі ряди підписуємо датами, короткі — часом. */
function timeLabel(seconds: number, span: number): string {
  const date = new Date(seconds * 1000);
  return span > 86_400
    ? date.toLocaleDateString('uk-UA', { day: 'numeric', month: 'numeric' })
    : date.toLocaleTimeString('uk-UA', {
        hour: '2-digit',
        minute: '2-digit',
        second: span < 600 ? '2-digit' : undefined,
      });
}

/** Підпис точки під пальцем або курсором. */
function tooltip(unit: string): uPlot.Plugin {
  const label = document.createElement('div');
  label.className = 'chart-tip';
  label.hidden = true;
  return {
    hooks: {
      init: (u) => void u.over.append(label),
      setCursor: (u) => {
        const i = u.cursor.idx;
        const v = i == null ? null : u.data[1][i];
        label.hidden = v == null;
        if (i == null || v == null) return;
        const span = u.data[0][u.data[0].length - 1] - u.data[0][0];
        label.textContent = `${number(v)} ${unit} · ${timeLabel(u.data[0][i], span)}`;
        const x = u.valToPos(u.data[0][i], 'x');
        label.style.left = `${Math.max(0, Math.min(u.over.clientWidth - label.offsetWidth, x - label.offsetWidth / 2))}px`;
      },
    },
  };
}

function create(host: HTMLElement, data: uPlot.AlignedData, o: ChartOptions): uPlot {
  const color = o.color ?? '#eef0ee';
  const fill = (u: uPlot) => {
    const g = u.ctx.createLinearGradient(0, u.bbox.top, 0, u.bbox.top + u.bbox.height);
    g.addColorStop(0, color + '2e');
    g.addColorStop(1, color + '00');
    return g;
  };
  const range: uPlot.Range.Function = (_u, lo, hi) => {
    const pad = Math.max((hi - lo) * 0.12, 0.5);
    return [o.min ?? lo - pad, o.max ?? hi + pad];
  };
  return new uPlot(
    {
      width: host.clientWidth || 320,
      height: o.height,
      padding: o.compact ? [6, 0, 0, 0] : [10, 6, 0, 0],
      legend: { show: false },
      cursor: { y: false, drag: { x: false, y: false }, points: { size: 9, fill: '#fff', stroke: color } },
      plugins: o.compact ? [] : [tooltip(o.unit ?? '')],
      scales: { y: { range } },
      axes: [
        {
          ...AXIS,
          show: !o.compact,
          grid: { show: false },
          ticks: { show: false },
          size: 28,
          space: 70,
          values: (u, splits) => {
            const span = (u.scales.x.max ?? 0) - (u.scales.x.min ?? 0);
            return splits.map((s) => timeLabel(s, span));
          },
        },
        {
          ...AXIS,
          grid: GRID,
          ticks: { show: false },
          size: 42,
          space: 34,
          values: (_u, s) => s.map(number),
        },
      ],
      series: [
        {},
        { stroke: color, width: 2, fill, points: { show: data[0].length < 30, size: 6, fill: color } },
      ],
    },
    data,
    host,
  );
}

/** Малює або оновлює графік у `host`. Викликати можна скільки завгодно часто. */
export function drawTimeChart(host: ChartHost, points: Point[], options: ChartOptions): void {
  if (points.length < 2) {
    host.chart?.destroy();
    host.chart = undefined;
    host.innerHTML = '<p class="mut sm">Ще замало даних</p>';
    return;
  }
  const data: uPlot.AlignedData = [points.map((p) => p[0] / 1000), points.map((p) => p[1])];
  const alive = host.chart && host.contains(host.chart.root);
  if (!alive) {
    host.chart?.destroy();
    host.textContent = '';
    host.chart = create(host, data, options);
    return;
  }
  const chart = host.chart!;
  if (host.clientWidth && chart.width !== host.clientWidth) {
    chart.setSize({ width: host.clientWidth, height: options.height });
  }
  chart.setData(data);
}
