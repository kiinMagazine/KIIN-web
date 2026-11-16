/** Temas de KIIN. «noche» es el predeterminado (decisión del dueño, 2026-11-15); cada lector puede elegir otro y se recuerda en este navegador. */
export const THEMES=['noche','claro','papel'] as const;
export type ThemeName=typeof THEMES[number];
export const DEFAULT_THEME:ThemeName='noche';
export const THEME_KEY='kiin-theme';

/** Se ejecuta en el <head> antes de pintar: aplica el tema guardado y evita el parpadeo del tema equivocado. */
export const themeBootScript=`(function(){try{var t=localStorage.getItem('${THEME_KEY}');if(${JSON.stringify(THEMES)}.indexOf(t)>-1)document.documentElement.setAttribute('data-theme',t)}catch(e){}})();`;
