import { $, copyText, openSheet } from '../app/dom';
import { app, store, value } from '../app/state';
import { advise, type Advice } from '../core/advisor';
import { dateDots, escapeHtml, thousands } from '../core/format';
import { SYMPTOMS } from '../core/symptoms';
import { partVerdicts, unusualNow } from './recorder';
import { allStatuses, averageConsumption, fuelSegments, oneDecimal, planItem } from '../garage/stats';

const LEVEL_TEXT = { bad: 'Терміново', warn: 'Перевір', ok: 'До відома' };

/** Усе, що програма знає про авто, для правил порадника. */
export function currentAdvice(): Advice[] {
  if (app.mode === 'demo') return [];
  return advise({
    values: Object.fromEntries(Object.keys(app.values).map((id) => [id, value(id)])),
    faults: store.get('dtc', null)?.c ?? [],
    burns: app.burns,
    trips: app.trips,
    consumption: fuelSegments().map((s) => s.c),
    overdue: allStatuses()
      .filter((s) => s.lv === 'bad')
      .map((s) => s.it.id ?? ''),
    gaps: partVerdicts(),
    unusual: unusualNow(),
    now: Date.now(),
  });
}

const PARTS = { boost: ['Турбіна', 'кПа'], egr: ['EGR', '%'], charge: ['Генератор', 'В'] };

/** Найчесніша перевірка без заводських таблиць: чи робить вузол те, що просить блок. */
function partsBlock(): string {
  const verdicts = partVerdicts();
  if (!verdicts.length) return '';
  return `<h2>Чи слухаються вузли</h2><div class="grp">${verdicts
    .map(({ id, gap, count, follows }) => {
      const [name, unit] = PARTS[id];
      const text = gap.toFixed(id === 'charge' ? 1 : 0).replace('.', ',');
      return `<div class="li"><span>${name}<small>Від команди відрізняється на ${text} ${unit}, вимірів ${count}</small></span><b class="sm ${follows ? 'mut' : 'warn'}">${follows ? 'Слухається' : 'Відстає'}</b></div>`;
    })
    .join('')}</div>`;
}

const adviceCard = (a: Advice) =>
  `<details class="advice ${a.level}"><summary><span><small class="${a.level}">${LEVEL_TEXT[a.level]}</small>${escapeHtml(a.title)}</span></summary><p>${escapeHtml(a.why)}</p><ol class="steps">${a.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol></details>`;

let latest: Advice[] = [];
/** Найважливіше з останньої перевірки: для заголовка на першому екрані. */
export const topAdvice = (): Advice | undefined => latest.find((a) => a.id !== 'air-filter'); // про ТО заголовок каже сам і веде в план

/** Діагноз на першому екрані: з'являється сам, щойно щось не так. */
export function drawDiagnosis(): void {
  const found = (latest = currentAdvice().filter((a) => a.level !== 'ok'));
  $('dgH').hidden = !found.length;
  const key = JSON.stringify(found);
  if ($('dgL').dataset.key === key) return;
  $('dgL').dataset.key = key;
  $('dgL').innerHTML = found.map(adviceCard).join('');
}

export function openAdvisor(): void {
  const advice = currentAdvice();
  openSheet(`<div class="row"><h1>Порадник</h1><button class="btn" data-x>Закрити</button></div>
    <p class="mut sm">Працює без інтернету: зіставляє показники, помилки, поїздки й план ТО. Це підказка, а не діагноз.</p>
    ${advice.length ? `<div class="grp">${advice.map(adviceCard).join('')}</div>` : '<div class="panel"><b class="ok">За даними програми зауважень немає</b><p class="mut sm" style="margin-bottom:0">Якщо щось турбує, вибери симптом нижче.</p></div>'}
    ${partsBlock()}
    <h2>Що відбувається?</h2>
    <div class="gck">${SYMPTOMS.map((s) => `<button class="chipb" data-symptom="${s.id}">${s.name}</button>`).join('')}</div>
    <button class="btn w" id="adC" style="margin-top:22px">Запитати Claude, якщо є інтернет</button>`);
  $('shB').onclick = (e: Event) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-symptom]')?.dataset.symptom;
    if (id) openSymptom(id);
  };
  $('adC').onclick = openClaude;
}

function openSymptom(id: string): void {
  const s = SYMPTOMS.find((x) => x.id === id);
  if (!s) return;
  openSheet(`<div class="row"><h1>${s.name}</h1><button class="btn" id="syB">Назад</button></div>
    <p class="${s.drive.level}"><b>${s.drive.text}</b></p>
    <div class="grp">${s.causes.map(([cause, check], i) => `<div class="li"><span class="ic">${i + 1}</span><span>${cause}<small>${check}</small></span></div>`).join('')}</div>
    <button class="btn w" data-x>Закрити</button>`);
  $('syB').onclick = openAdvisor;
}

/** Текст для Claude людина бачить і може змінити до відправки. VIN і номера в ньому немає. */
function describeCar(question: string): string {
  const { car, services } = app.garage;
  const last = store.get('last', null);
  const faults = store.get('dtc', null);
  const spent = averageConsumption();
  const history = [...services]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 5)
    .map(
      (s) => `${dateDots(s.date)} ${(s.items ?? []).map((i: string) => planItem(i)?.name ?? i).join(', ')}`,
    );
  return [
    'Ти досвідчений автомеханік. Відповідай українською, коротко: найімовірніша причина, що перевірити, чи можна їхати. Живу в Польщі.',
    `Авто: ${car.name || 'Opel Astra J'}, ${car.engine ?? ''}, ${car.year ?? ''}, пробіг ${thousands(car.mileage)} км.${spent ? ` Витрата ${oneDecimal(spent)} л/100 км.` : ''}`,
    history.length ? `Сервіс: ${history.join('; ')}.` : '',
    last
      ? `Показники: сажа ${last.soot ?? '?'}%, ${last.dist ?? '?'} км після регенерації, двигун ${last.cool ?? '?'}°C, АКБ ${last.volt ?? '?'} В.`
      : '',
    faults ? `Помилки: ${faults.c.map((f: { c: string }) => f.c).join(', ') || 'немає'}.` : '',
    `Питання: ${question}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function openClaude(): void {
  openSheet(`<h1>Запитати Claude</h1><p class="mut sm">Відкриється claude.ai з цим текстом. Прочитай і прибери зайве: далі він піде в інтернет. VIN і номера авто тут немає.</p>
    <label>Текст<textarea id="cqT" rows="10">${escapeHtml(describeCar('…'))}</textarea></label>
    <button class="btn pri w" id="cqG">Відкрити Claude</button><button class="btn w" id="cqC">Лише скопіювати</button><button class="btn w" data-x>Скасувати</button>`);
  $('cqG').onclick = () =>
    window.open('https://claude.ai/new?q=' + encodeURIComponent($('cqT').value), '_blank', 'noopener');
  $('cqC').onclick = () => copyText($('cqT').value);
}
