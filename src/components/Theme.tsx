'use client';
import {useEffect,useState} from 'react';
import {THEMES,THEME_KEY,applyTheme,type ThemeName} from '@/lib/theme';

const LABELS:Record<ThemeName,string>={noche:'Noche',claro:'Claro',papel:'Papel'};
const HINTS:Record<ThemeName,string>={noche:'Fondo carbón, para leer con poca luz',claro:'Fondo hueso, para leer de día',papel:'Fondo beige, para lecturas largas'};

/** Selector de tema: tres opciones visibles. El tema ya viene aplicado desde el script del <head> (sin parpadeo); aquí solo se refleja y se cambia. */
export default function Theme(){
  const [theme,setTheme]=useState<ThemeName|null>(null);
  useEffect(()=>{
    const current=document.documentElement.dataset.theme as ThemeName|undefined;
    const t=current&&THEMES.includes(current)?current:'noche';
    applyTheme(t);
    queueMicrotask(()=>setTheme(t));
  },[]);
  function choose(value:ThemeName){
    setTheme(value);
    applyTheme(value);
    try{localStorage.setItem(THEME_KEY,value);}catch{}
  }
  return <div className="theme-switch" role="group" aria-label="Tema de lectura">
    {THEMES.map(t=><button key={t} type="button" aria-pressed={theme===t} title={HINTS[t]} onClick={()=>choose(t)}>{LABELS[t]}</button>)}
  </div>;
}
