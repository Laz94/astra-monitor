import type { GapVerdict, Unusual } from './blackbox';
import type { Burn, Fault, Level, Trip } from './types';

/**
 * Порадник без інтернету: правила, які зіставляють показники, помилки, поїздки й план ТО.
 * Він не ставить діагноз, а каже, що перевірити першим і чи можна їхати.
 */
export interface CarFacts {
  /** Останні відомі показники датчиків */
  values: Partial<Record<string, number>>;
  faults: Fault[];
  /** Від новіших до старіших */
  burns: Burn[];
  trips: Trip[];
  /** Витрата між повними баками, л/100 км, від старіших до новіших */
  consumption: number[];
  /** id прострочених пунктів плану ТО */
  overdue: string[];
  /** Чи встигають вузли за командами блока */
  gaps?: GapVerdict[];
  /** Що вибилось зі звичного для цього авто */
  unusual?: Unusual[];
  now: number;
}

export interface Advice {
  id: string;
  level: Exclude<Level, ''>;
  title: string;
  why: string;
  steps: string[];
}

type Rule = (car: CarFacts) => Advice | null;

const DAY = 86_400_000;
const average = (list: number[]) => list.reduce((a, x) => a + x, 0) / list.length;
const codes = (car: CarFacts, pattern: RegExp) => car.faults.map((f) => f.c).filter((c) => pattern.test(c));
const list = (found: string[]) => found.join(', ');

const oilPressure: Rule = (car) => {
  const found = codes(car, /^P052[0-4]$/);
  return found.length
    ? {
        id: 'oil-pressure',
        level: 'bad',
        title: 'Заглуши двигун і перевір оливу',
        why: `Помилка тиску оливи: ${list(found)}. Без тиску двигун псується за хвилини.`,
        steps: [
          'Перевір рівень на щупі',
          'Не заводь, якщо рівень нижче мінімуму',
          'Тиск вимірюють манометром у сервісі',
        ],
      }
    : null;
};

const overheating: Rule = ({ values }) =>
  (values.cool ?? 0) > 108
    ? {
        id: 'overheating',
        level: 'bad',
        title: 'Двигун перегрітий',
        why: `Температура ${Math.round(values.cool!)} °C, звичайна 80–100 °C.`,
        steps: [
          'Зупинись безпечно й заглуши двигун',
          'Не відкривай бачок, поки гаряче',
          'Перевір рівень рідини, вентилятор і сліди витоку',
        ],
      }
    : null;

const timing: Rule = (car) => {
  const found = codes(car, /^P001[6-9]$/);
  return found.length
    ? {
        id: 'timing',
        level: 'bad',
        title: 'Перевір ланцюг ГРМ, не відкладай',
        why: `${list(found)}: колінвал і розподілвал розсинхронізовані.`,
        steps: [
          'Послухай скрегіт перші секунди після запуску',
          'Попроси в сервісі перевірити фази й натягувач',
          'До перевірки їдь лише за потреби й без великих обертів',
        ],
      }
    : null;
};

const filterSensor: Rule = (car) => {
  const found = codes(car, /^P245[2-5]$/);
  if (!found.length) return null;
  const frequent = car.burns.length >= 3 && average(car.burns.slice(0, 3).map((b) => b.km)) < 200;
  return {
    id: 'dpf-sensor',
    level: 'warn',
    title: 'Почни з датчика тиску DPF та його трубок',
    why: `${list(found)}${frequent ? ', і регенерації зачасті. Разом це часто означає, що датчик бреше, а не що фільтр забитий' : ''}.`,
    steps: [
      'Оглянь гумові трубки датчика: тріщини, бруд, вода',
      'Порівняй перепад тиску на холостих до і після прогріву',
      'Лише потім думай про чистку чи заміну фільтра',
    ],
  };
};

const filterFull: Rule = (car) => {
  const found = codes(car, /^P(2463|242F|2002)$/);
  const soot = car.values.soot ?? 0;
  if (!found.length && soot < 110) return null;
  const ash = found.includes('P242F');
  return {
    id: 'dpf-full',
    level: 'bad',
    title: ash ? 'Фільтр забитий попелом' : 'Сажовий фільтр переповнений',
    why: `${found.length ? list(found) + '. ' : ''}${soot ? `Сажа ${Math.round(soot)}%. ` : ''}${ash ? 'Попіл регенерацією не випалюється.' : 'Звичайна регенерація може вже не початись.'}`,
    steps: ash
      ? ['Потрібна чистка фільтра на стенді або заміна', 'Спершу перевір, що датчик тиску справний']
      : [
          'Не їдь довго з високими обертами',
          'Запитай у сервісі про примусову регенерацію',
          'Знайди причину: EGR, форсунки, термостат, датчик тиску',
        ],
  };
};

const egr: Rule = (car) => {
  const found = codes(car, /^P040[0-9]$/);
  return found.length
    ? {
        id: 'egr',
        level: 'warn',
        title: 'Перевір клапан EGR',
        why: `${list(found)}. На дизелі це найчастіше нагар. Він також додає сажі у фільтр.`,
        steps: [
          ...(found.includes('P0401')
            ? [
                'Якщо клапан рухається як треба, оглянь заслінку обходу охолоджувача EGR: на 1.6 CDTI ламалась її вісь',
              ]
            : []),
          'Чистка клапана й каналів',
          "Роз'єм і проводка клапана",
          'Після чистки порівняй задане й фактичне відкриття у «Живі дані»',
        ],
      }
    : null;
};

const boost: Rule = (car) => {
  const found = codes(car, /^P(0299|0234|2263|0045|0236)$/);
  return found.length
    ? {
        id: 'boost',
        level: 'warn',
        title: 'Шукай витік або проблему керування турбіною',
        why: `${list(found)}: тиск наддуву не такий, якого просить блок.`,
        steps: [
          'Оглянь патрубки й хомути інтеркулера: сліди оливи показують витік',
          'Порівняй заданий і фактичний наддув під навантаженням',
          'Далі клапан керування й геометрія турбіни',
        ],
      }
    : null;
};

const fuelPressure: Rule = (car) => {
  const found = codes(car, /^P008[79]$/);
  if (!found.length) return null;
  const late = car.overdue.includes('fuel');
  return {
    id: 'fuel-pressure',
    level: 'warn',
    title: late ? 'Заміни паливний фільтр: він прострочений' : 'Низький тиск пального',
    why: `${list(found)}.${late ? ' За планом ТО фільтр уже час міняти, а він перша причина такої помилки.' : ' Найдешевша й найчастіша причина це паливний фільтр.'}`,
    steps: ['Паливний фільтр', 'Підсос повітря в паливній лінії', 'Насос і регулятор тиску'],
  };
};

const thermostat: Rule = (car) => {
  const found = codes(car, /^P(0128|0116)$/);
  const { cool, run, speed } = car.values;
  // на холостому взимку дизель законно холоне, тому судимо лише в русі
  const cold = (speed ?? 0) > 40 && (run ?? 0) > 20 && cool != null && cool < 75;
  return found.length || cold
    ? {
        id: 'thermostat',
        level: 'warn',
        title: 'Схоже на термостат',
        why: `${found.length ? list(found) + '. ' : ''}${cold ? `Після ${Math.round(run!)} хв роботи лише ${Math.round(cool!)} °C. ` : ''}Холодний двигун витрачає більше й гірше випалює сажу.`,
        steps: [
          'Стеж за температурою на трасі: має триматись 80–100 °C',
          'Заміна термостата з рідиною',
          'Після заміни інтервал між регенераціями має вирости',
        ],
      }
    : null;
};

const glow: Rule = (car) => {
  const found = codes(car, /^P(067[0-4]|038[01])$/);
  const cylinders = found.map((c) => /^P067([1-4])$/.exec(c)?.[1]).filter(Boolean);
  return found.length
    ? {
        id: 'glow',
        level: 'warn',
        title: cylinders.length
          ? `Свічка розжарювання: циліндр ${list(cylinders as string[])}`
          : 'Система розжарювання',
        why: `${list(found)}. Узимку важче заводитись, а регенерація може не дозволятись.`,
        steps: [
          'Виміряти опір свічок',
          'Міняти краще комплектом',
          'Якщо свічки цілі, перевірити блок керування',
        ],
      }
    : null;
};

const battery: Rule = ({ values, faults }) => {
  const { volt, rpm } = values;
  const lowCode = faults.some((f) => f.c === 'P0562');
  if (volt == null && !lowCode) return null;
  const running = (rpm ?? 0) > 400;
  const charging = running && volt != null && volt < 12.6;
  const weak = !running && volt != null && volt < 11.8;
  if (!charging && !weak && !lowCode) return null;
  const measured = volt == null ? '' : `${volt.toFixed(1).replace('.', ',')} В`;
  return charging
    ? {
        id: 'charging',
        level: 'bad',
        title: 'Генератор може не заряджати',
        why: `${measured} на заведеному двигуні, звичайно 13,5–14,8 В.`,
        steps: [
          'Перевір ремінь і лампу акумулятора',
          'Вимкни зайві споживачі та їдь до сервісу',
          'Не глуши двигун, поки не доїдеш',
        ],
      }
    : {
        id: 'battery',
        level: 'warn',
        title: 'Акумулятор слабкий',
        why: `${measured ? measured + ' із заглушеним двигуном' : 'Блок помітив низьку напругу (P0562)'}.`,
        steps: [
          'Заряди зовнішнім зарядним',
          'Перевір клеми',
          'Попроси тест навантаженням, якщо акумулятору понад 5 років',
        ],
      };
};

const FREQUENT_BURN_KM = 200;
const frequentBurns: Rule = ({ burns, faults }) => {
  if (burns.length < 3 || faults.some((f) => /^P245[2-5]$/.test(f.c))) return null;
  const recent = average(burns.slice(0, 3).map((b) => b.km));
  const before = burns.slice(3, 8).map((b) => b.km);
  const shrinking = before.length >= 2 && recent < average(before) * 0.6;
  if (recent >= FREQUENT_BURN_KM && !shrinking) return null;
  return {
    id: 'frequent-burns',
    level: 'warn',
    title: shrinking ? 'Регенерації стали помітно частіші' : 'Регенерації зачасті',
    why: `Останні три в середньому через ${Math.round(recent)} км${shrinking ? `, раніше було ${Math.round(average(before))} км` : ''}.`,
    steps: [
      'Перевір рівень оливи: пальне від випалів може її розбавляти',
      'Датчик тиску DPF, EGR, термостат, форсунки',
      'Порівнюй однакові умови: місто взимку завжди гірше',
    ],
  };
};

/** Без цього блок двигуна випал не починає. */
const burnBlockers = ({ values, faults }: CarFacts): string[] => [
  ...((values.rpm ?? 0) > 600 && (values.cool ?? 99) < 70 ? ['двигун ще не нагрівся до 70 °C'] : []),
  ...(faults.length ? ['у блоці є помилки'] : []),
];

const sootHigh: Rule = (car) => {
  const soot = car.values.soot ?? 0;
  const blockers = burnBlockers(car);
  return soot >= 80 && soot < 110
    ? {
        id: 'soot-high',
        level: 'ok',
        title: 'Скоро почнеться регенерація',
        why: `Сажа ${Math.round(soot)}%.${blockers.length ? ` Можуть заважати: ${blockers.join(', ')}.` : ''}`,
        steps: [
          'Якщо можеш, проїдь 20–30 хвилин трасою',
          'Не глуши двигун, коли програма скаже, що випал почався',
        ],
      }
    : null;
};

const shortTrips: Rule = ({ trips, now }) => {
  const recent = trips.filter((t) => t.t > now - 14 * DAY);
  const short = recent.filter((t) => t.km < 10);
  if (recent.length < 6 || short.length / recent.length < 0.75) return null;
  return {
    id: 'short-trips',
    level: 'ok',
    title: 'Забагато коротких поїздок для дизеля',
    why: `За два тижні ${short.length} з ${recent.length} поїздок коротші за 10 км. Фільтр не встигає очищатись.`,
    steps: ['Раз на тиждень проїдь 20–30 хвилин трасою', 'Стеж за рівнем оливи на щупі'],
  };
};

const thirsty: Rule = ({ consumption }) => {
  if (consumption.length < 4) return null;
  const last = consumption[consumption.length - 1];
  const usual = average(consumption.slice(-7, -1));
  if (last < usual * 1.15) return null;
  const show = (x: number) => x.toFixed(1).replace('.', ',');
  return {
    id: 'consumption',
    level: 'warn',
    title: 'Витрата зросла',
    why: `Останній бак ${show(last)} л/100 км, звичайно ${show(usual)}.`,
    steps: [
      'Тиск у шинах',
      'Повітряний фільтр',
      'Чи не гріються колеса після поїздки: може підклинювати гальмо',
      'Мороз і короткі поїздки теж додають 1–2 л',
    ],
  };
};

const airFilter: Rule = ({ overdue }) =>
  overdue.includes('air')
    ? {
        id: 'air-filter',
        level: 'warn',
        title: 'Заміни повітряний фільтр',
        why: 'За планом ТО його термін минув. Брудний фільтр додає сажі й витрати.',
        steps: ['Заміна займає 10–15 хвилин', 'Познач «Виконано» в плані ТО'],
      }
    : null;

const SLOW: Record<
  GapVerdict['id'],
  Omit<Advice, 'id' | 'level' | 'why'> & { why: (gap: string) => string }
> = {
  boost: {
    title: 'Турбіна не дотягує до заданого тиску',
    why: (gap) => `Під навантаженням наддув зазвичай на ${gap} кПа нижчий, ніж просить блок.`,
    steps: [
      'Оглянь патрубки й хомути інтеркулера: сліди оливи показують витік',
      'Датчик тиску у впуску',
      'Керування геометрією турбіни, і лише потім сама турбіна',
    ],
  },
  egr: {
    title: 'Клапан EGR не виконує команду',
    why: (gap) => `Положення клапана зазвичай відрізняється від заданого на ${gap} %.`,
    steps: ["Роз'єм клапана", 'Нагар: чистка клапана й каналів', 'Сам клапан'],
  },
  charge: {
    title: 'Напруга нижча, ніж просить блок',
    why: (gap) => `На заведеному двигуні зазвичай бракує ${gap} В.`,
    steps: ['Клеми акумулятора й маса двигуна', 'Ремінь генератора', 'Генератор і його регулятор'],
  },
};

const slowPart =
  (id: GapVerdict['id']): Rule =>
  ({ gaps }) => {
    const found = gaps?.find((g) => g.id === id && !g.follows);
    if (!found) return null;
    const { title, why, steps } = SLOW[id];
    const gap = found.gap.toFixed(id === 'charge' ? 1 : 0).replace('.', ',');
    return { id: 'slow-' + id, level: 'warn', title, why: `${why(gap)} Вимірів: ${found.count}.`, steps };
  };

const number = (x: number) => x.toFixed(1).replace('.', ',');

const injectors: Rule = ({ unusual = [] }) => {
  const found = unusual.filter((u) => u.id.startsWith('bal'));
  return found.length
    ? {
        id: 'injectors',
        level: 'warn',
        title: `Форсунка працює незвично: циліндр ${found.map((u) => u.id.slice(3)).join(', ')}`,
        why: `${found.map((u) => `Корекція ${number(u.now)}, раніше в цього авто від ${number(u.lo)} до ${number(u.hi)} мм³`).join('. ')}.`,
        steps: [
          'Чи рівно працює двигун на холостих',
          'Паливний фільтр',
          'Тест форсунок на зворотку в сервісі',
        ],
      }
    : null;
};

const HOTTER: Record<string, string> = {
  cool: 'Охолоджувальна рідина гарячіша, ніж звичайно',
  oilT: 'Олива гарячіша, ніж звичайно',
  dp: 'Тиск на DPF вищий, ніж звичайно',
};
const aboveUsual: Rule = ({ unusual = [] }) => {
  const found = unusual.filter((u) => HOTTER[u.id]);
  return found.length
    ? {
        id: 'above-usual',
        level: 'warn',
        title: HOTTER[found[0].id],
        why: `${found.map((u) => `${HOTTER[u.id]}: ${number(u.now)}, раніше не більше ${number(u.hi)}`).join('. ')}.`,
        steps: [
          'Згадай умови: спека, причіп чи гори пояснюють ріст',
          'Якщо умови звичайні, перевір рівні рідин',
          'Покажи це в сервісі, якщо повториться',
        ],
      }
    : null;
};

const RULES: Rule[] = [
  oilPressure,
  overheating,
  timing,
  filterFull,
  battery,
  filterSensor,
  egr,
  boost,
  slowPart('boost'),
  slowPart('egr'),
  slowPart('charge'),
  injectors,
  aboveUsual,
  fuelPressure,
  thermostat,
  glow,
  frequentBurns,
  thirsty,
  airFilter,
  sootHigh,
  shortTrips,
];
const WEIGHT = { bad: 0, warn: 1, ok: 2 };

/** Поради від найважливішої. Порожньо, якщо в даних немає нічого підозрілого. */
export const advise = (car: CarFacts): Advice[] =>
  RULES.map((rule) => rule(car))
    .filter((a): a is Advice => a !== null)
    .sort((a, b) => WEIGHT[a.level] - WEIGHT[b.level]);
