// Appens udseender. Farverne står i styles.css under [data-theme="<id>"].
export const THEMES = [
  ['dark', 'Grafit'], ['midnat', 'Midnat'], ['petrol', 'Petrol'], ['skov', 'Skov'],
  ['aubergine', 'Aubergine'], ['bordeaux', 'Bordeaux'], ['espresso', 'Espresso'], ['kulsort', 'Kulsort'],
];
export const OTHER_THEMES = [['light', 'Lyst'], ['auto', 'Følg iPhone']];
export const themeIds = [...THEMES, ...OTHER_THEMES].map(([id]) => id);
/** Det tema, der skal vises lige nu. */
export const shownTheme = (theme, light) => (theme === 'auto' ? (light ? 'light' : 'dark') : theme);
