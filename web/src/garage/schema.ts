/** Дані гаража. `u` — час останньої зміни запису: новіший перемагає під час злиття. */
export interface Entry {
  id?: string;
  u?: number;
  date?: string;
  km?: number | null;
  note?: string;
  [key: string]: any;
}
export interface PlanItem extends Entry {
  name?: string;
  /** Інтервал, км. 0 — лише за часом */
  km?: number;
  months?: number;
  part?: string;
  /** Відомо, що до цієї дати не мінявся */
  since?: string;
}
export interface Car {
  name?: string;
  engine?: string;
  year?: string | number;
  plate?: string;
  vin?: string;
  purchaseDate?: string;
  mileage?: number;
  mileageDate?: string;
  /** Момент, до якого поїздки вже враховані в пробігу */
  odoT?: number;
  auto?: number;
  photo?: string;
}
export interface Garage {
  services: Entry[];
  expenses: Entry[];
  docs: Entry[];
  plan: PlanItem[];
  diag: Entry[];
  readings: Entry[];
  car: Car;
  checklist: Record<string, { id: string; t: string }[]>;
  done: Record<string, string[]>;
  fuelPrices: Record<string, { price: number; date: string }>;
  photo: { d?: string };
  /** Вилучені записи: `список:id` → час */
  del: Record<string, number>;
  /** Час зміни цілих розділів (OBJECT_KEYS) */
  kt: Record<string, number>;
}

export const LIST_KEYS = ['services', 'expenses', 'docs', 'plan', 'diag', 'readings'] as const;
export type ListKey = (typeof LIST_KEYS)[number];
export const OBJECT_KEYS = ['car', 'checklist', 'done', 'fuelPrices', 'photo'] as const;

export const emptyGarage = (): Garage => ({
  services: [],
  expenses: [],
  docs: [],
  plan: [],
  diag: [],
  readings: [],
  car: {},
  checklist: { winter: [], summer: [] },
  done: {},
  fuelPrices: {},
  photo: {},
  del: {},
  kt: {},
});
