import Link from 'next/link';
import {adminData,reviewsAdminData} from '@/lib/admin';
import {formatDate} from '@/lib/format';
const snapshotTime=()=>Date.now();

type AttentionItem={id:string;title:string;meta:string;href:string};
function List({items,empty,action}:{items:AttentionItem[];empty:string;action:string}){
  return items.length
    ?<ul className="attention-list">{items.slice(0,5).map(i=><li key={i.id}><Link href={i.href}><strong>{i.title}</strong><span>{i.meta}</span></Link><Link className="button" href={i.href} aria-label={`${action}: ${i.title}`}>{action}</Link></li>)}</ul>
    :<p className="attention-empty">{empty}</p>;
}

/** Panel: primero lo que pide atención (borradores, reseñas que esperan tu voto, lo próximo); los contadores después. */
export default async function Dashboard(){
  const [{posts},{reviews}]=await Promise.all([adminData(),reviewsAdminData()]),now=snapshotTime();
  const time=(p:{published_at:string|null})=>p.published_at?new Date(p.published_at).getTime():0;
  const drafts=posts.filter(p=>p.status==='draft').sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
  const upcoming=posts.filter(p=>p.status==='published'&&time(p)>now).sort((a,b)=>time(a)-time(b));
  const toVote=reviews.filter(r=>r.review.state==='voting'&&!r.mine);
  const counts:[string,number][]=[['Publicadas',posts.filter(p=>p.status==='published'&&time(p)<=now).length],['Borradores',drafts.length],['Programadas',upcoming.length],['Archivadas',posts.filter(p=>p.status==='archived').length]];
  return <>
    <header className="admin-page-head"><h1>La mesa editorial</h1></header>
    <div className="attention">
      <section aria-labelledby="h-borradores"><h2 id="h-borradores">Borradores por terminar <span className="count">{drafts.length}</span></h2>
        <List items={drafts.map(p=>({id:p.id,title:p.title,meta:`Último cambio: ${formatDate(p.updated_at)}`,href:`/admin/posts/${p.id}`}))} empty="No hay borradores pendientes." action="Continuar"/></section>
      <section aria-labelledby="h-votos"><h2 id="h-votos">Reseñas que esperan tu voto <span className="count">{toVote.length}</span></h2>
        <List items={toVote.map(r=>({id:r.id,title:r.title,meta:`${r.votes.length} de ${r.admins} votos`,href:`/admin/resenas/${r.id}`}))} empty="Ya votaste todas las reseñas en votación." action="Votar"/></section>
      <section aria-labelledby="h-proximas"><h2 id="h-proximas">Próximas publicaciones <span className="count">{upcoming.length}</span></h2>
        <List items={upcoming.map(p=>({id:p.id,title:p.title,meta:`Sale el ${formatDate(p.published_at!)}`,href:`/admin/posts/${p.id}`}))} empty="No hay nada programado. Programa desde el editor o el calendario." action="Revisar"/></section>
    </div>
    <dl className="stats-row">{counts.map(([name,n])=><div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}</dl>
    <div className="admin-tools"><Link className="button" href="/admin/semana/new">Nueva selección</Link><Link className="button" href="/admin/media">Subir imagen</Link></div>
  </>;
}
