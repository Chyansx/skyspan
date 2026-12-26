// 界面只使用内联矢量图标，随按钮的前景色与字号缩放。
const svg = content => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${content}</svg>`;
const path = d => svg(`<path d="${d}"/>`);

export const ICONS = {
  logo: `<svg aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.75">
    <circle cx="20" cy="20" r="14.3"/>
    <path d="M30 8.8 4.2 26.3m31.6-12.6L10 31.2" stroke-linecap="round"/>
    <circle cx="30.6" cy="8.4" r="3.35" stroke="#090b0f" fill="currentColor" stroke-width="1.35"/>
  </svg>`,
  eye: svg('<path d="M2 12Q6 5 12 5t10 7q-4 7-10 7T2 12Z"/><circle cx="12" cy="12" r="3.2"/>'),
  hidden: path('M3 3l18 18M9 5.5Q10 5 12 5q6 0 10 7l-3 4m-3 2q-2 1-4 1-6 0-10-7l3-4m4 3a3 3 0 0 0 4 4'),
  search: svg('<circle cx="10.5" cy="10.5" r="7.2"/><path d="m16 16 5 5"/>'),
  close: path('M6 6l12 12M18 6 6 18'),
  back: path('m15 5-7 7 7 7'),
  next: path('m9 5 7 7-7 7'),
  down: path('m6 9 6 6 6-6'),
  arrow: path('M3 12h17m-7-7 7 7-7 7'),
  layers: path('m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5'),
  share: svg('<circle cx="18.5" cy="5" r="2.8"/><circle cx="18.5" cy="19" r="2.8"/><circle cx="5" cy="12" r="2.8"/><path d="m7.6 10.6 8.2-4.2m0 11.2-8.2-4.2"/>'),
  play: svg('<path d="M7 4v16l13-8Z" fill="currentColor" stroke-width="1.2"/>'),
  pause: svg('<path d="M8 5v14m8-14v14" stroke-width="4"/>'),
  prevDay: svg('<path d="M5 5v14"/><path d="M18 5 8 12l10 7Z" fill="currentColor" stroke-width=".8"/>'),
  nextDay: svg('<path d="M19 5v14"/><path d="M6 5v14l10-7Z" fill="currentColor" stroke-width=".8"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v5m9-5v5M3 10h18M8 15h3"/>'),
  plus: path('M5 12h14M12 5v14'),
  minus: path('M5 12h14'),
  locate: svg('<circle cx="12" cy="12" r="7.8"/><circle cx="12" cy="12" r="2.5"/><path d="M2 12h3m14 0h3M12 2v3m0 14v3"/>'),
  camera: svg('<path d="M3.5 7h3.3l2-3h6.4l2 3h3.3A1.5 1.5 0 0 1 22 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-10A1.5 1.5 0 0 1 3.5 7Z"/><circle cx="12" cy="13" r="4.1"/>'),
  globe: svg('<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5"/><path d="M3 12h18"/>'),
  orbit: svg('<circle cx="12" cy="12" r="3" fill="currentColor"/><ellipse cx="12" cy="12" rx="10.8" ry="5.4" transform="rotate(-32 12 12)"/><circle cx="7" cy="19" r="1" fill="currentColor"/>'),
  terrain: path('m2 19 7-14 5 10 3-6 5 10H2Zm4-8 3 1.5 2.5-1.5'),
  bookmark: path('M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1Z'),
  screen: path('M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5'),
  shrink: path('M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3'),
  help: svg('<circle cx="12" cy="12" r="9.5"/><path d="M9.2 9a2.9 2.9 0 1 1 4.3 2.6C12 12.5 12 13 12 14m0 3v.15"/>'),
  trash: path('M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7'),
  check: path('m4 12 5 5L20 6'),
  info: svg('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5m0-9v.15"/>'),
  download: path('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'),
  compass: svg('<circle cx="12" cy="12" r="9.5"/><path d="m16.7 7.3-2.8 6.6-6.6 2.8 2.8-6.6Z"/><path d="m10.1 10.1 3.8 3.8"/>'),
  menu: path('M4 6h16M4 12h16M4 18h16')
};
