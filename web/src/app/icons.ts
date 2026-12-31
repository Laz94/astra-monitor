export const ICON_PATHS = {
  rpm: 'M4 18a9 9 0 1 1 16 0M12 14l4-5',
  speed: 'M4 18a9 9 0 1 1 16 0M12 14L8 9',
  temp: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8',
  oil: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
  volt: 'M3 8h18v11H3zM6 8V5h3v3M15 8V5h3v3M7 13h3M14 13h3M15.500 11.500v3',
  fuel: 'M4 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M3 20h12M6.500 7.500h5v4h-5zM14 11h2a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3',
  air: 'M3 9h11a3 3 0 1 0-3-3M3 13h16a3 3 0 1 1-3 3M3 17h7',
  dpf: 'M2 12h3M19 12h3M7 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 9v6M12 9v6M15 9v6',
  road: 'M8 3L4 21M16 3l4 18M12 4v3M12 10.500v3M12 17v3',
  time: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  fire: 'M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-6 1-10z',
  gau: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  out: 'M12 3v3M12 18v3M3 12h3M18 12h3M6 6l1.500 1.500M16.500 16.500L18 18M18 6l-1.500 1.500M7.500 16.500L6 18M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  turbo: 'M12 8a4 4 0 1 0 4 4V4h5M12 4a8 8 0 1 0 8 8',
};

export const SENSOR_ICON = {
  rpm: 'rpm',
  speed: 'speed',
  cool: 'temp',
  oilT: 'oil',
  run: 'time',
  boost: 'turbo',
  map: 'air',
  baro: 'air',
  iat: 'temp',
  maf: 'air',
  rail: 'fuel',
  rate: 'fuel',
  fuel: 'fuel',
  volt: 'volt',
  amb: 'out',
  clrD: 'road',
  soot: 'dpf',
  dist: 'road',
  avg: 'road',
  regen: 'fire',
  dp: 'air',
  dpT: 'temp',
};

export const icon = (k) =>
  `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[k] || ICON_PATHS.gau}"/></svg>`;
