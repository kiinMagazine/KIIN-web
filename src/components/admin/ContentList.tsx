'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useActionLock} from '@/lib/use-action-lock';
import {changeContent} from '@/app/admin/actions';
import type {Post,Pick} from '@/lib/data/types';
import {territories,territoryNames} from '@/lib/validators';

type Item=Post|Pick;
/** Estado de una pieza con texto y color (nunca solo color). */
export function statusOf(p:{status:string;published_at:string|null}){
  if(p.status==='draft')return {key:'draft',label:'Borrador'};
  if(p.status==='archived')return {key:'archived',label:'Archivado'};
  return p.published_at&&new Date(p.published_at)>new Date()?{key:'scheduled',label:'Programado'}:{key:'published',label:'Publicado'};
}

/** Menú «Más» de una fila: Archivar y, separado, Eliminar. Se cierra con Escape o al tocar fuera. */
function MoreMenu({item,disabled,onArchive,onDelete}:{item:Item;disabled:boolean;onArchive:()=>void;onDelete:()=>void}){
  const [open,setOpen]=useState(false),box=useRef<HTMLDivElement>(null),btn=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open)return;
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);btn.current?.focus();}};
    const down=(e:PointerEvent)=>{if(!box.current?.contains(e.target as Node))setOpen(false);};
    document.addEventListener('keydown',key);document.addEventListener('pointerdown',down);
    return ()=>{document.removeEventListener('keydown',key);document.removeEventListener('pointerdown',down);};
  },[open]);
  return <div className="more" ref={box}>
    <button ref={btn} type="button" className="button" aria-expanded={open} aria-haspopup="true" aria-label={`Más acciones para «${item.title}»`} onClick={()=>setOpen(v=>!v)}>Más</button>
    {open&&<div className="more-menu" role="group" aria-label={`Acciones para «${item.title}»`}>
      {item.status!=='archived'&&<button type="button" className="link-button" disabled={disabled} onClick={()=>{setOpen(false);onArchive();}}>Archivar</button>}
      <hr/>
      <button type="button" className="link-button danger-text" disabled={disabled} onClick={()=>{setOpen(false);onDelete();}}>Eliminar…</button>
    </div>}
  </div>;
}

export default function ContentList({items,kind,demo}:{items:Item[];kind:'posts'|'semana';demo:boolean}){
  const [q,setQ]=useState(''),[status,setStatus]=useState(''),[territory,setTerritory]=useState(''),[type,setType]=useState(''),[message,setMessage]=useState('');
  const [confirming,setConfirming]=useState<Item|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const lock=useActionLock(),{busy}=lock;const router=useRouter();
  const rows=items.filter(p=>p.title.toLowerCase().includes(q.toLowerCase())&&(!status||statusOf(p).key===status)&&(!territory||('territory'in p&&p.territory===territory))&&(!type||('type'in p?p.type===type:p.kind===type)));
  useEffect(()=>{const d=dialog.current;if(!d)return;if(confirming&&!d.open)d.showModal();if(!confirming&&d.open)d.close();},[confirming]);
  function act(id:string,operation:'archive'|'delete'){
    if(lock.busy)return;
    void lock.run(async()=>{try{const r=await changeContent({table:kind==='posts'?'posts':'weekly_picks',id,operation});setMessage(r.message);if(r.ok)router.refresh();}catch{setMessage('No pudimos guardar el cambio. Revisa tu conexión e intenta de nuevo.');}finally{setConfirming(null);}});
  }
  return <>
    <div className="admin-filters">
      <label>Buscar<input value={q} onChange={e=>setQ(e.target.value)} type="search"/></label>
      <label>Estado<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option><option value="draft">Borrador</option><option value="scheduled">Programado</option><option value="published">Publicado</option><option value="archived">Archivado</option></select></label>
      <label>Tipo<select value={type} onChange={e=>setType(e.target.value)}><option value="">Todos</option>{(kind==='posts'?['articulo','publicacion']:['cancion','album']).map(t=><option key={t} value={t}>{({articulo:'Artículo',publicacion:'Publicación',cancion:'Canción',album:'Álbum'} as Record<string,string>)[t]}</option>)}</select></label>
      {kind==='posts'&&<label>Territorio<select value={territory} onChange={e=>setTerritory(e.target.value)}><option value="">Todos</option>{territories.map(t=><option key={t} value={t}>{territoryNames[t]}</option>)}</select></label>}
    </div>
    <p role="status" className="admin-message">{message}</p>
    <div className="table-scroll"><table><thead><tr><th>Título</th><th>Estado</th><th>Contexto</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>
      {rows.map(p=>{const st=statusOf(p);return <tr key={p.id}>
        <td><Link href={`/admin/${kind}/${p.id}`}>{p.title}</Link></td>
        <td><span className={`status status-${st.key}`}>{st.label}</span></td>
        <td>{'territory'in p?territoryNames[p.territory]:`Semana ${p.iso_week} / ${p.year}`}</td>
        <td><div className="row-actions"><Link className="button" href={`/admin/${kind}/${p.id}`}>Editar</Link>
          <MoreMenu item={p} disabled={demo||busy} onArchive={()=>act(p.id,'archive')} onDelete={()=>setConfirming(p)}/></div></td>
      </tr>;})}
    </tbody></table></div>
    {!rows.length&&<p className="empty-state">No hay contenido con estos filtros. Cambia el estado o borra la búsqueda.</p>}
    <dialog ref={dialog} className="confirm" aria-labelledby="confirm-title" onClose={()=>setConfirming(null)}>
      {confirming&&<form method="dialog" onSubmit={e=>{e.preventDefault();act(confirming.id,'delete');}}>
        <h2 id="confirm-title">¿Eliminar «{confirming.title}»?</h2>
        <p>Esta acción no se puede deshacer. Si solo quieres sacarla de la web, archívala.</p>
        <div className="form-actions"><button type="submit" className="danger" disabled={busy} aria-busy={busy||undefined}>{busy?'Eliminando…':'Eliminar para siempre'}</button><button type="button" onClick={()=>setConfirming(null)}>Cancelar</button></div>
      </form>}
    </dialog>
  </>;
}
