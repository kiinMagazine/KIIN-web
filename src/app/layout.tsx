import type {Metadata,Viewport} from 'next';
import localFont from 'next/font/local';
import './globals.css';
import IdleGuard from '@/components/IdleGuard';
import {DEFAULT_THEME,themeBootScript} from '@/lib/theme';
const display=localFont({src:'../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2',variable:'--font-display',display:'swap'});
// Pesos reales: sin ellos el navegador fingía las negritas (600/700) y las cursivas.
const serif=localFont({src:[
  {path:'../../node_modules/@fontsource/newsreader/files/newsreader-latin-400-normal.woff2',weight:'400',style:'normal'},
  {path:'../../node_modules/@fontsource/newsreader/files/newsreader-latin-400-italic.woff2',weight:'400',style:'italic'},
  {path:'../../node_modules/@fontsource/newsreader/files/newsreader-latin-600-normal.woff2',weight:'600',style:'normal'},
],variable:'--font-serif',display:'swap'});
const sans=localFont({src:[
  {path:'../../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2',weight:'400',style:'normal'},
  {path:'../../node_modules/@fontsource/inter/files/inter-latin-600-normal.woff2',weight:'600',style:'normal'},
  {path:'../../node_modules/@fontsource/inter/files/inter-latin-700-normal.woff2',weight:'700',style:'normal'},
],variable:'--font-sans',display:'swap'});
export const metadata:Metadata={title:{default:'KIIN · La cultura no es noticia.',template:'%s · KIIN'},description:'Historias, escenas y personas que están construyendo la cultura. Desde Querétaro.',icons:{icon:'/favicon.svg'}};
export const viewport:Viewport={themeColor:'#171513'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="es-MX" data-theme={DEFAULT_THEME} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:themeBootScript}}/></head><body className={`${display.variable} ${serif.variable} ${sans.variable}`}><a className="skip" href="#contenido">Saltar al contenido</a>{children}<IdleGuard/></body></html>;}
