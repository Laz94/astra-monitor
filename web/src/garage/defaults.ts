import type { Garage, PlanItem } from './schema';

/**
 * Початковий план для дизельної Astra J, якщо починати з нуля. Інтервали орієнтовні:
 * людина звіряє їх із сервісною книжкою і змінює в програмі.
 */
export const DEFAULT_PLAN: PlanItem[] = [
  { id: 'oil', name: 'Олива + масляний фільтр', pl: 'Olej + filtr oleju', km: 15000, months: 12 },
  { id: 'air', name: 'Повітряний фільтр', pl: 'Filtr powietrza', km: 30000, months: 24 },
  { id: 'cabin', name: 'Салонний фільтр', pl: 'Filtr kabinowy', km: 15000, months: 12 },
  { id: 'fuel', name: 'Паливний фільтр', pl: 'Filtr paliwa', km: 45000, months: 24 },
  { id: 'brakefl', name: 'Гальмівна рідина', pl: 'Płyn hamulcowy', km: 0, months: 24 },
  { id: 'pads', name: 'Гальма — огляд', pl: 'Hamulce — kontrola', km: 15000, months: 12 },
  { id: 'glow', name: 'Свічки розжарювання', pl: 'Świece żarowe', km: 100000, months: 60 },
  { id: 'belt', name: 'Ремінь PK', pl: 'Pasek wielorowkowy', km: 100000, months: 72 },
  { id: 'coolant', name: 'Антифриз', pl: 'Płyn chłodniczy', km: 0, months: 60 },
  { id: 'battery', name: 'Акумулятор', pl: 'Akumulator', km: 0, months: 60 },
];

const list = (...items: string[]) => items.map((t, i) => ({ id: 'd' + i, t }));
export const DEFAULT_CHECKLIST: Garage['checklist'] = {
  winter: list(
    'Зимові шини',
    'Незамерзайка',
    'Тест акумулятора',
    'Двірники',
    'Антифриз: рівень і точка замерзання',
    'Щітка й скребок',
    'Силікон на ущільнювачі',
  ),
  summer: list(
    'Літні шини',
    'Кондиціонер: чи холодить',
    'Салонний фільтр',
    'Літній омивач',
    'Мийка арок і днища після солі',
    'Тиск у шинах перед дорогою',
  ),
};
