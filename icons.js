/**
 * Ikon garis minimal, digambar sendiri (bukan dari pustaka pihak ketiga),
 * supaya tidak ada dependensi eksternal untuk hal sekecil ini dan tidak
 * ada satu pun emoji/stiker yang dipakai di antarmuka.
 */
window.Icons = (() => {
  const STROKE_ATTR =
    'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';

  const paths = {
    logo:
      '<path d="M4 21V8l8-4 8 4v13"></path><path d="M9 21v-6h6v6"></path><line x1="3" y1="21" x2="21" y2="21"></line>',
    search: '<circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',
    chevronDown: '<polyline points="6 9 12 15 18 9"></polyline>',
    play: '<polygon points="6 4 20 12 6 20 6 4"></polygon>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"></rect>',
    loader: '<circle cx="12" cy="12" r="9" stroke-dasharray="40 18"></circle>',
    phone:
      '<path d="M6.6 10.8a15.9 15.9 0 0 0 6.6 6.6l2.2-2.2a1.5 1.5 0 0 1 1.6-.34c1.1.4 2.3.62 3.5.62a1.5 1.5 0 0 1 1.5 1.5V20a1.5 1.5 0 0 1-1.5 1.5C10.4 21.5 2.5 13.6 2.5 3.5A1.5 1.5 0 0 1 4 2h3.34a1.5 1.5 0 0 1 1.5 1.5c0 1.2.22 2.4.62 3.5a1.5 1.5 0 0 1-.34 1.6z"></path>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><polyline points="3 7 12 13 21 7"></polyline>',
    globe:
      '<circle cx="12" cy="12" r="9"></circle><line x1="3" y1="12" x2="21" y2="12"></line><path d="M12 3c2.5 2.5 4 5.7 4 9s-1.5 6.5-4 9c-2.5-2.5-4-5.7-4-9s1.5-6.5 4-9z"></path>',
    xCircle:
      '<circle cx="12" cy="12" r="9"></circle><line x1="9.5" y1="9.5" x2="14.5" y2="14.5"></line><line x1="14.5" y1="9.5" x2="9.5" y2="14.5"></line>',
    checkCircle: '<circle cx="12" cy="12" r="9"></circle><polyline points="8 12.5 11 15.5 16 9"></polyline>',
    download: '<path d="M12 4v11"></path><polyline points="7.5 11 12 15.5 16.5 11"></polyline><path d="M5 18h14"></path>',
    filter: '<path d="M4 5h16l-6 7.5V19l-4 2v-8.5z"></path>',
    sortUpDown:
      '<path d="M8 15V3"></path><polyline points="5 6 8 3 11 6"></polyline><path d="M16 9v12"></path><polyline points="19 18 16 21 13 18"></polyline>',
    externalLink:
      '<path d="M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"></path><polyline points="14 4 20 4 20 10"></polyline><line x1="10" y1="14" x2="20" y2="4"></line>',
    info: '<circle cx="12" cy="12" r="9"></circle><line x1="12" y1="11" x2="12" y2="16"></line><line x1="12" y1="7.5" x2="12" y2="7.51"></line>',
    alertTriangle:
      '<path d="M12 3.5 22 20H2z"></path><line x1="12" y1="9.5" x2="12" y2="14"></line><line x1="12" y1="16.8" x2="12" y2="16.81"></line>',
    x: '<line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line>',
    mapPin:
      '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"></path><circle cx="12" cy="9.5" r="2.3"></circle>',
    layers:
      '<polygon points="12 3 21 8 12 13 3 8 12 3"></polygon><polyline points="3 13 12 18 21 13"></polyline><polyline points="3 17.5 12 22.5 21 17.5"></polyline>',
    refresh:
      '<path d="M4 4v6h6"></path><path d="M20 20v-6h-6"></path><path d="M5.5 9A7.5 7.5 0 0 1 19 8"></path><path d="M18.5 15A7.5 7.5 0 0 1 5 16"></path>',
  };

  const FILLED = new Set(['play', 'stop']);

  function icon(name, className) {
    const inner = paths[name];
    if (!inner) return '';
    const cls = className ? ` class="${className}"` : '';
    if (FILLED.has(name)) {
      return `<svg viewBox="0 0 24 24" fill="currentColor"${cls} aria-hidden="true" focusable="false">${inner}</svg>`;
    }
    return `<svg viewBox="0 0 24 24" ${STROKE_ATTR}${cls} aria-hidden="true" focusable="false">${inner}</svg>`;
  }

  return { icon };
})();
