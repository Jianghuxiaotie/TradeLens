(() => {
  const paths = {
    research:'<path d="M8 3h8M10 3v6l-6 10a1.4 1.4 0 0 0 1.3 2h13.4a1.4 1.4 0 0 0 1.3-2L14 9V3M8 14h8"/><circle cx="12" cy="17.5" r=".7"/>',
    replay:'<path d="M4 4v5h5M4 9a9 9 0 1 1-.2 5"/><path d="m11 9 5 3-5 3z"/>',
    outage:'<rect x="4" y="4" width="5" height="16" rx="1.5"/><rect x="15" y="4" width="5" height="16" rx="1.5"/>',
    rescue:'<path d="M4 5l8-3 8 3v6q0 7-8 11-8-4-8-11zM8 12h8M12 8v8"/>',
    overview: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
    trades: '<path d="M4 7h16l-4-4M20 17H4l4 4M20 7l-4 4M4 17l4-4"/>',
    stress: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4M8 15h2m4 0h2"/>',
    compare: '<path d="M3 19h18M5 15l5-7 4 3 5-8M5 7l4 5 5 3 5-5"/>',
    lab: '<path d="m3 5 6 4 4 6 8 5M3 5l9 1 9 5M3 14h3m12 0h3"/><circle cx="13" cy="15" r="2" fill="currentColor"/>',
    card: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m3 16 5-5 4 4 3-3 6 6"/><circle cx="15" cy="9" r="1"/>',
    upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>',
    date: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',
    language: '<path d="M2 5h12M8 2v3M4 8q2 5 7 7M12 5Q10 14 3 17m9 4 5-12 5 12m-8-4h6"/>',
    github: '<path fill="currentColor" stroke="none" d="M12 1.3A10.9 10.9 0 0 0 8.55 22.54c.55.1.74-.24.74-.53v-2.1c-3.04.66-3.68-1.28-3.68-1.28-.5-1.26-1.22-1.59-1.22-1.59-1-.68.08-.67.08-.67 1.1.08 1.68 1.14 1.68 1.14.98 1.67 2.56 1.18 3.19.9.1-.71.38-1.18.7-1.45-2.43-.28-4.98-1.22-4.98-5.4 0-1.19.43-2.17 1.13-2.94-.11-.28-.49-1.4.11-2.91 0 0 .92-.29 3.01 1.12a10.33 10.33 0 0 1 5.47 0c2.1-1.41 3.01-1.12 3.01-1.12.6 1.51.22 2.63.11 2.91.7.77 1.13 1.75 1.13 2.94 0 4.19-2.56 5.11-5 5.39.39.34.74 1 .74 2.01v3.05c0 .3.2.64.75.53A10.9 10.9 0 0 0 12 1.3Z"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    right: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    arrow: '<path d="M6 18 18 6M7 6h11v11"/>',
    loss: '<path d="m3 6 7 7 4-4 7 8m-6 0h6v-6"/>',
    wallet: '<path d="M19 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2M21 12h-5a2 2 0 0 0 0 4h5"/>',
    target: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.5"/>',
    bars: '<path d="M4 20v-6m5 6V9m5 11V4m5 16V8" stroke-width="3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.1"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
    search: '<circle cx="10" cy="10" r="7"/><path d="m16 16 5 5"/>',
    file: '<path d="M6 3h8l5 5v13H5V3Zm7 0v6h6m-11 4h8m-8 4h8"/>',
    refresh: '<path d="M4 4v6h6m-6 0a8 8 0 1 1 1 7"/>'
  };
  globalThis.icon = (name, size = 18) =>
    `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
})();
