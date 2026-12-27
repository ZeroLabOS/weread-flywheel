const glyphs = {
  shelf: '<path d="M4 4v16m4-16v16m4-12v12m3-16 5 15"/>',
  book: '<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
  note: '<path d="M13 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-7M10 11l8-8a2.12 2.12 0 0 1 3 3l-8 8-4 1z"/>',
  review: '<path d="M3 11a9 9 0 1 1 2 7m-2-13v6h6M12 7v5l3 2"/>',
  edit: '<path d="m16 4 4 4M4 16l-1 5 5-1L21 7a2.83 2.83 0 0 0-4-4ZM14 21h7"/>',
  pen: '<path d="m15 3 6 6-3 3-6-6zM12 6 5 9l-2 12 12-2 3-7M3 21l7-7"/><circle cx="11" cy="13" r="1.6"/>',
  chart: '<path d="M4 20v-8m8 8V4m8 16V9" stroke-width="2.5"/>',
  search: '<circle cx="10.7" cy="10.7" r="7.4"/><path d="m16.3 16.3 5 5"/>',
  sync: '<path d="M3 11a9 9 0 0 1 15.4-5.7L21 8m0-5v5h-5m5 5a9 9 0 0 1-15.4 5.7L3 16m0 5v-5h5"/>',
  cloud: '<path d="M6 18a5 5 0 0 1-1-9.9A7 7 0 0 1 18.4 9 4.6 4.6 0 0 1 18 18M9 15l2 2 4-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l4 2.5"/>',
  high: '<path d="M4 15l5 5 3-3 2 .1L22 9l-7-7-8 8v2zM4 15l-2 6 5-2M9 9l6 6M14 21h8"/>',
  idea: '<path d="M9 17c0-3-4-3.5-4-8a7 7 0 1 1 14 0c0 4.5-4 5-4 8H9Zm1 4h4M12 17v-6m-2-1 2 1 2-1"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.6M3 12h.6M3 19h.6"/>',
  sort: '<path d="M8 5h13M8 10h10M8 15h7M4 4v16m-3-3 3 3 3-3"/>',
  filter:
    '<path d="M3 6h8m4 0h6M3 17h4m4 0h10"/><circle cx="13" cy="6" r="2.3"/><circle cx="9" cy="17" r="2.3"/>',
  star: '<path d="m12 2 3.1 6.35 7 1.05-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1.05Z"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  tick: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  up: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  out: '<path d="M13 4h7v7M20 4 9 15M10 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5"/>',
  add: '<path d="M12 4v16M4 12h16"/>',
  save: '<path d="M12 3v12m-5-5 5 5 5-5M3 16v2q0 3 3 3h12q3 0 3-3v-2"/>',
  heart: '<path d="M12 21S2 14 2 8.5a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3C22 14 12 21 12 21Z"/>',
  trash: '<path d="M3 6h18m-13 0V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  audio:
    '<path d="M3 16v-4a9 9 0 0 1 18 0v4"/><rect x="3" y="13" width="5" height="8" rx="2"/><rect x="16" y="13" width="5" height="8" rx="2"/>',
  expand: '<path d="M3 9V4h5M16 4h5v5M3 15v5h5M16 20h5v-5"/>',
  minimize: '<path d="M8 4v5H3M16 4v5h5M8 20v-5H3M16 20v-5h5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H5Q3 3 3 5v10h2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  shuffle:
    '<path d="M3 5h2c6 0 8 14 14 14h2m-3-3 3 3-3 3M3 19h2c2 0 3-1 5-4m4-6q2-4 5-4h2m-3-3 3 3-3 3"/>',
};
function icon(name, size = 18, cls = '') {
  return (
    '<svg class="ico ' +
    cls +
    '" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="' +
    size +
    '" height="' +
    size +
    '">' +
    glyphs[name] +
    '</svg>'
  );
}
