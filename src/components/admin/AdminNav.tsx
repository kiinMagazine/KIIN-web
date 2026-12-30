'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import Wordmark from '../Wordmark';
import Theme from '../Theme';
import {signOut} from '@/app/cuenta-actions';

type Item={href:string;label:string;exact?:boolean;also?:string[]};
/** Menú del panel por grupos. Las rutas no cambian: solo los nombres («Parrilla» → Calendario, «Verificación en dos pasos» → Seguridad). */
const GROUPS:{title:string;items:Item[]}[]=[
  {title:'Contenido',items:[
    {href:'/admin',label:'Panel',exact:true},
    {href:'/admin/posts',label:'Publicaciones'},
    {href:'/admin/resenas',label:'Reseñas'},
    {href:'/admin/semana',label:'Semana'},
    {href:'/admin/parrilla',label:'Calendario'},
    {href:'/admin/media',label:'Biblioteca'},
  ]},
  {title:'Equipo',items:[
    {href:'/admin/equipo',label:'Miembros'},
    {href:'/admin/notificaciones',label:'Notificaciones'},
  ]},
  {title:'Cuenta',items:[
    {href:'/cuenta',label:'Mi perfil'},
    {href:'/admin/cuenta',label:'Seguridad'},
  ]},
];
const isCurrent=(path:string,i:Item)=>i.exact?path===i.href:path===i.href||path.startsWith(`${i.href}/`)&&!(i.href==='/admin/posts'&&path==='/admin/posts/new');

export default function AdminNav({unread}:{unread:number}){
  const path=usePathname()??'/admin',router=useRouter();
  const [open,setOpen]=useState(false),[leaving,setLeaving]=useState(false);
  const button=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);button.current?.focus();}};
    document.addEventListener('keydown',key);return ()=>document.removeEventListener('keydown',key);
  },[open]);
  async function leave(){setLeaving(true);try{await signOut();}finally{router.push('/');router.refresh();}}
  return <aside className="admin-nav">
    <div className="admin-nav-top">
      <Link href="/admin" className="brand" aria-label="Panel KIIN"><Wordmark/></Link>
      <button ref={button} type="button" className="admin-menu-button" aria-expanded={open} aria-controls="menu-panel" onClick={()=>setOpen(v=>!v)}>{open?'Cerrar menú':'Menú'}</button>
    </div>
    <div id="menu-panel" ref={panel} className={`admin-nav-body${open?' is-open':''}`} onClick={e=>{if((e.target as HTMLElement).closest('a'))setOpen(false);}}>
      <Link href="/admin/posts/new" className="button primary admin-new" aria-current={path==='/admin/posts/new'?'page':undefined}>Nueva publicación</Link>
      <nav aria-label="Administración">
        {GROUPS.map(g=><div key={g.title} className="admin-nav-group">
          <p className="admin-nav-label">{g.title}</p>
          <ul>{g.items.map(i=><li key={i.href}><Link href={i.href} aria-current={isCurrent(path,i)?'page':undefined}>{i.label}
            {i.href==='/admin/notificaciones'&&unread>0&&<span className="count" aria-label={`, ${unread} sin leer`}>{unread}</span>}</Link></li>)}</ul>
        </div>)}
      </nav>
      <div className="admin-nav-foot">
        <div><span className="admin-nav-label">Tema</span><Theme/></div>
        <Link href="/">Ver sitio</Link>
        <button type="button" className="link-button" disabled={leaving} onClick={leave}>{leaving?'Cerrando sesión…':'Cerrar sesión'}</button>
      </div>
    </div>
  </aside>;
}
