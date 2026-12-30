'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import Wordmark from './Wordmark';
import Theme from './Theme';
import AccountNav from './AccountNav';

/** Menú principal. El nombre de cada opción es el título de la página o sección a la que lleva. */
export const MAIN_NAV:{href:string;label:string;current:(path:string)=>boolean;spy?:string}[]=[
  {href:'/resenas',label:'Reseñas',current:p=>p.startsWith('/resenas')},
  {href:'/#historias',label:'Historias',current:p=>p.startsWith('/p/')||p.startsWith('/territorio/'),spy:'historias'},
  {href:'/semana',label:'Semana',current:p=>p.startsWith('/semana')},
  {href:'/mundo',label:'Mundo',current:p=>p.startsWith('/mundo')},
  {href:'/#agenda',label:'Agenda',current:()=>false,spy:'agenda'},
];

function SearchIcon(){return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square"><circle cx="9.5" cy="9.5" r="6.5"/><path d="M14.5 14.5 20 20"/></svg>;}
function MenuIcon({open}:{open:boolean}){
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square">
    {open?<path d="M4 4l14 14M18 4 4 18"/>:<path d="M3 6h16M3 11h16M3 16h16"/>}</svg>;
}

/** Barra del sitio: fija arriba, se compacta al desplazarse y en pantallas angostas abre un panel con el menú, la cuenta y el tema. */
export default function SiteHeader(){
  const path=usePathname()??'/';
  const [compact,setCompact]=useState(false);
  const [open,setOpen]=useState(false);
  // En la portada, Historias y Agenda se marcan cuando su sección ocupa la parte alta de la pantalla.
  const [spy,setSpy]=useState<string|null>(null);
  useEffect(()=>{
    if(path!=='/'){queueMicrotask(()=>setSpy(null));return;}
    const ids=MAIN_NAV.flatMap(i=>i.spy?[i.spy]:[]),seen=new Map<string,boolean>();
    const io=new IntersectionObserver(es=>{for(const e of es)seen.set(e.target.id,e.isIntersecting);setSpy(ids.find(id=>seen.get(id))??null);},{rootMargin:'-80px 0px -55% 0px'});
    ids.forEach(id=>{const el=document.getElementById(id);if(el)io.observe(el);});
    return ()=>io.disconnect();
  },[path]);
  const button=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),band=useRef<HTMLDivElement>(null);

  useEffect(()=>{
    const on=()=>setCompact(window.scrollY>8);
    on();window.addEventListener('scroll',on,{passive:true});
    return ()=>window.removeEventListener('scroll',on);
  },[]);

  const close=useCallback((focusButton=false)=>{
    setOpen(false);
    if(focusButton)button.current?.focus();
  },[]);

  // Panel abierto: Escape cierra, tocar fuera cierra, la página de atrás no se desplaza y el foco entra al panel.
  useEffect(()=>{
    if(!open)return;
    document.documentElement.classList.add('menu-open');
    panel.current?.querySelector<HTMLElement>('a,button')?.focus();
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();close(true);}};
    const down=(e:PointerEvent)=>{const t=e.target as Node;if(!band.current?.contains(t))close();};
    document.addEventListener('keydown',key);document.addEventListener('pointerdown',down);
    return ()=>{document.documentElement.classList.remove('menu-open');document.removeEventListener('keydown',key);document.removeEventListener('pointerdown',down);};
  },[open,close]);

  // Al elegir una opción (enlace dentro del panel), el panel se cierra.
  const onPanelClick=(e:React.MouseEvent)=>{if((e.target as HTMLElement).closest('a'))close();};

  return <div ref={band} className={`header-band${compact?' is-compact':''}`}>
    <header className="site-header wrap">
      <Link href="/" className="brand" aria-label="KIIN, inicio"><Wordmark/></Link>
      <div ref={panel} id="menu-principal" className={`bar-menu${open?' is-open':''}`} onClick={onPanelClick}>
        <nav aria-label="Principal" className="main-nav">
          {MAIN_NAV.map(item=><Link key={item.href} href={item.href} aria-current={item.current(path)||(!!item.spy&&spy===item.spy)?(item.current(path)?'page':'location'):undefined}>{item.label}</Link>)}
        </nav>
        <div className="bar-tools">
          <div><span className="bar-menu-label">Tu cuenta</span><AccountNav/></div>
          <div><span className="bar-menu-label">Tema</span><Theme/></div>
        </div>
      </div>
      <Link href="/buscar" className="icon-link" aria-label="Buscar" aria-current={path.startsWith('/buscar')?'page':undefined}><SearchIcon/></Link>
      <button ref={button} type="button" className="menu-button" aria-expanded={open} aria-controls="menu-principal" aria-label={open?'Cerrar menú':'Abrir menú'} onClick={()=>setOpen(v=>!v)}><MenuIcon open={open}/></button>
    </header>
  </div>;
}
