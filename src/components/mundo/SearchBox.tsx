'use client';
import {useEffect,useRef,useState} from 'react';
import type {SearchResult} from '@/lib/mundo/types';

type Item={key:string;t:string;s:string;go:()=>void};

/** Búsqueda en el servidor (pg_trgm + unaccent): espera 200 ms tras teclear y cancela pedidos viejos. Combobox accesible. */
export default function SearchBox({active,onCountry,onArtist,onGenre}:{active:Map<string,number>;onCountry:(iso:string)=>void;onArtist:(mbid:string)=>void;onGenre:(slug:string)=>void}){
  const [q,setQ]=useState('');
  const [groups,setGroups]=useState<[string,Item[]][]>([]);
  const [open,setOpen]=useState(false);
  const [foco,setFoco]=useState(-1);
  const [status,setStatus]=useState<'idle'|'loading'|'empty'|'error'>('idle');
  const ctl=useRef<AbortController|null>(null);
  const items=groups.flatMap(g=>g[1]);

  useEffect(()=>{
    const term=q.trim();
    if(term.length<2){ctl.current?.abort();queueMicrotask(()=>{setGroups([]);setStatus('idle');});return;}
    const t=setTimeout(async()=>{
      ctl.current?.abort();const c=new AbortController();ctl.current=c;
      setStatus('loading');
      try{
        const r=await fetch(`/api/mundo/buscar?q=${encodeURIComponent(term)}`,{signal:c.signal});
        if(!r.ok)throw new Error();
        const d:SearchResult=await r.json();
        const g:[string,Item[]][]=[
          ['Países',d.countries.map(x=>({key:'c'+x.iso,t:x.es,s:active.has(x.iso)?`${x.n} artistas`:'Aún explorando',go:()=>onCountry(x.iso)}))],
          ['Artistas',d.artists.map(x=>({key:'a'+x.mbid,t:x.name,s:x.state==='despego'?`${x.country_es} · ya despegó`:x.country_es,go:()=>onArtist(x.mbid)}))],
          ['Géneros',d.genres.map(x=>({key:'g'+x.slug,t:x.name,s:`${x.n} en todo el mundo`,go:()=>onGenre(x.slug)}))],
        ];
        const nonEmpty=g.filter(x=>x[1].length);
        setGroups(nonEmpty);setFoco(nonEmpty.length?0:-1);setStatus(nonEmpty.length?'idle':'empty');setOpen(true);
      }catch(e){if((e as Error).name!=='AbortError'){setStatus('error');setOpen(true);}}
    },200);
    return ()=>clearTimeout(t);
  },[q,active,onCountry,onArtist,onGenre]);

  const pick=(i:number)=>{const it=items[i];if(!it)return;setQ('');setOpen(false);setGroups([]);it.go();};
  const onKey=(e:React.KeyboardEvent)=>{
    if(e.key==='Escape'){setOpen(false);return;}
    if(!open||!items.length)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setFoco(f=>(f+(e.key==='ArrowDown'?1:-1)+items.length)%items.length);}
    else if(e.key==='Enter'){e.preventDefault();pick(foco);}
  };
  useEffect(()=>{if(foco>=0)document.getElementById(`m-r${foco}`)?.scrollIntoView({block:'nearest'});},[foco]);
  const shown=open&&q.trim().length>=2&&(items.length>0||status==='empty'||status==='error');
  let k=0;
  return <div className="m-busca">
    <label className="sr" htmlFor="m-q">Buscar país, artista o género</label>
    <input id="m-q" type="text" role="combobox" aria-expanded={shown} aria-controls="m-lista" aria-autocomplete="list" autoComplete="off" spellCheck={false}
      placeholder="País, artista o género" value={q} maxLength={60} aria-activedescendant={shown&&foco>=0?`m-r${foco}`:undefined}
      onChange={e=>{setQ(e.target.value);setOpen(true);}} onKeyDown={onKey} onBlur={()=>setOpen(false)} onFocus={()=>q&&setOpen(true)}/>
    <ul id="m-lista" role="listbox" aria-label="Resultados" hidden={!shown}>
      {groups.map(([name,its])=><li key={name} role="presentation"><span className="g" aria-hidden="true">{name}</span>
        <ul role="group" aria-label={name}>{its.map(it=>{const i=k++;return <li key={it.key} id={`m-r${i}`} role="option" aria-selected={i===foco} onPointerDown={e=>e.preventDefault()} onClick={()=>pick(i)}><span>{it.t}</span><small>{it.s}</small></li>;})}</ul>
      </li>)}
      {status==='empty'&&<li role="presentation" className="g">Sin resultados. Prueba con un país, como Japón, o un género, como rap.</li>}
      {status==='error'&&<li role="presentation" className="g">No pudimos buscar. Intenta de nuevo.</li>}
    </ul>
    <span className="sr" role="status">{status==='loading'?'Buscando…':shown?`${items.length} ${items.length===1?"resultado":"resultados"}`:''}</span>
  </div>;
}
