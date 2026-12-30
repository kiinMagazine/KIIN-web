'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {geoDistance} from 'd3-geo';
import type {Topology} from 'topojson-specification';
import {Globe,type MapCountry} from './globe';
import ArtistCard,{type CardState} from './ArtistCard';
import SearchBox from './SearchBox';
import MyMap from './MyMap';
import {HINT_COOKIE} from '@/lib/session';
import {isExhausted,type Card,type Genre,type MapEntry,type Overview,type Recommendation} from '@/lib/mundo/types';
import * as L from '@/lib/mundo/local';

type Account={genres:string[];likes:string[];dislikes:string[]};
type RecParams={mode:'pais'|'otro'|'sorpresa'|'genero';country?:string|null;genre?:string|null;restart?:boolean};

const hasSession=()=>document.cookie.split('; ').some(c=>c.startsWith(`${HINT_COOKIE}=`));
async function post<T>(action:string,body:unknown,signal?:AbortSignal):Promise<T>{
  const r=await fetch(`/api/mundo/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  const j=await r.json().catch(()=>({error:'Respuesta no válida.'}));
  if(!r.ok)throw new Error(j.error??'Algo falló. Intenta de nuevo.');
  return j as T;
}
const fmtDate=(iso:string)=>new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'long',year:'numeric',timeZone:'America/Mexico_City'}).format(new Date(iso));

export default function MundoApp({overview,genres}:{overview:Overview;genres:Genre[]}){
  const canvas=useRef<HTMLCanvasElement>(null),escena=useRef<HTMLDivElement>(null),probe=useRef<HTMLElement>(null),cardRef=useRef<HTMLDivElement>(null);
  const globe=useRef<Globe|null>(null);
  // Un solo estado define el país activo para globo, etiqueta y tarjeta: el de la tarjeta, o el que se acaba de tocar
  // mientras llega su respuesta (pending; '' = ninguno, durante el giro de «Sorpréndeme»). Gana siempre el último pedido.
  const seq=useRef(0),inflight=useRef<AbortController|null>(null);
  const pickRef=useRef<(p:MapCountry)=>void>(()=>{});
  const [ready,setReady]=useState<'cargando'|'listo'|'error'>('cargando');
  const [label,setLabel]=useState('Elige un país');
  const [pending,setPending]=useState<string|null>(null);
  const [local,setLocal]=useState<L.LocalState>(L.emptyState);
  const localRef=useRef(local);
  useEffect(()=>{localRef.current=local;},[local]);
  const [account,setAccount]=useState<Account|null>(null);
  const accountRef=useRef(account);
  useEffect(()=>{accountRef.current=account;},[account]);
  const [card,setCard]=useState<CardState>({kind:'intro'});
  const cardState=useRef(card);
  useEffect(()=>{cardState.current=card;},[card]);
  const [spinning,setSpinning]=useState(false);
  const [mapData,setMapData]=useState<MapEntry[]|null>(null);
  const [mapTick,setMapTick]=useState(0);
  const [note,setNote]=useState('');
  const [editGenres,setEditGenres]=useState(false);

  const active=useMemo(()=>new Map(overview.countries.map(c=>[c.iso,c.n])),[overview]);
  const quieto=useCallback(()=>typeof window!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,[]);
  const logged=account!==null;
  const myGenres=logged?account.genres:local.genres;
  const reaction=(mbid:string):-1|0|1=>{const likes=account?account.likes:local.likes,dis=account?account.dislikes:local.dislikes;return likes.includes(mbid)?1:dis.includes(mbid)?-1:0;};

  const updateLocal=useCallback((f:(s:L.LocalState)=>L.LocalState)=>{setLocal(prev=>{const next=f(prev);L.save(next);localRef.current=next;return next;});},[]);

  // ───── Arranque: estado local, sesión y globo ─────
  useEffect(()=>{
    const s=L.load();localRef.current=s;queueMicrotask(()=>setLocal(s));
    if(!hasSession())return;
    fetch('/api/mundo/estado').then(r=>r.json()).then(async (st:{logged:boolean}&Partial<Account>)=>{
      if(!st.logged)return;
      // Al iniciar sesión se junta el historial del navegador con el de la cuenta (sin duplicar) y se limpia el local.
      const cur=localRef.current;
      if(cur.history.length||cur.likes.length||cur.dislikes.length||cur.genres.length){
        try{
          await post('fusionar',{views:cur.history.map(([a,,t])=>({a,t:Math.floor(t)})),likes:cur.likes,dislikes:cur.dislikes,genres:cur.genres});
          updateLocal(()=>L.emptyState());
        }catch{/* se reintenta la próxima vez */}
      }
      const fresh=await fetch('/api/mundo/estado').then(r=>r.json());
      setAccount({genres:fresh.genres??[],likes:fresh.likes??[],dislikes:fresh.dislikes??[]});
      setMapTick(t=>t+1);
    }).catch(()=>{});
  },[updateLocal]);

  useEffect(()=>{
    if(!canvas.current||!escena.current||!probe.current)return;
    const g=new Globe(canvas.current,escena.current,probe.current,{onPick:p=>pickRef.current(p),onLabel:setLabel,quieto});
    globe.current=g;g.colores();
    (window as unknown as {__kiinGlobe?:Globe}).__kiinGlobe=g;
    let alive=true;
    Promise.all(['/mundo/paises.json','/mundo/mundo-110m.json'].map(u=>fetch(u).then(r=>{if(!r.ok)throw new Error(String(r.status));return r.json();})))
      .then(([paises,topo])=>{
        if(!alive)return;
        g.load(topo as Topology,paises as MapCountry[],overview.points.map(p=>({i:-1,iso:p.iso,es:p.es,en:p.en,c:p.c})));
        g.setActive(active.keys());
        setReady('listo');
      }).catch(()=>alive&&setReady('error'));
    return ()=>{alive=false;g.destroy();globe.current=null;};
  },[overview,active,quieto]);

  const cardIso=card.kind==='card'?card.data.country:card.kind==='exhausted'?card.data.country:card.kind==='empty'?card.country.iso:null;
  const activeIso=pending!==null?(pending||null):cardIso;
  useEffect(()=>{
    if(ready!=='listo')return;
    const g=globe.current,p=activeIso?g?.byIso(activeIso)??null:null;
    g?.marca(p);
    if(pending!=='')setLabel(p?p.es:'Elige un país');
  },[activeIso,pending,ready]);

  // Países descubiertos (rayas naranjas).
  useEffect(()=>{
    if(ready!=='listo')return;
    globe.current?.setSeen(logged?(mapData??[]).map(m=>m.iso):L.seenCountries(local));
  },[ready,local,logged,mapData]);

  // «Tu mapa»
  useEffect(()=>{
    const ids=logged?[]:localRef.current.history.map(h=>h[0]);
    if(!logged&&!ids.length){setMapData([]);return;}
    const ctl=new AbortController();
    post<MapEntry[]>('mapa',{ids},ctl.signal).then(setMapData).catch(()=>{});
    return ()=>ctl.abort();
  },[mapTick,logged]);

  const enseña=useCallback(()=>{
    if(innerWidth>=900||!cardRef.current)return;
    const r=cardRef.current.getBoundingClientRect();
    if(r.top>innerHeight-220)scrollBy({top:r.top-innerHeight+330,behavior:quieto()?'auto':'smooth'});
  },[quieto]);

  // ───── Pedir una recomendación al servidor ─────
  const request=useCallback(async(p:RecParams):Promise<Recommendation|null>=>{
    // El último toque gana: el pedido anterior se cancela y una respuesta vieja nunca se muestra.
    // (Un doble toque sobre el mismo país da el mismo artista: lo resuelve el servidor.)
    const id=++seq.current;inflight.current?.abort();const ctl=new AbortController();inflight.current=ctl;
    try{
      const s=localRef.current,a=accountRef.current,cs=cardState.current;
      const current=cs.kind==='card'?cs.data.mbid:null;
      const body=a?{mode:p.mode,country:p.country??null,genre:p.genre??null,current,restart:!!p.restart}
        :{mode:p.mode,country:p.country??null,genre:p.genre??null,current,restart:false,seen:L.allSeen(s),
          prefer:p.country&&(p.mode==='pais'||p.mode==='otro')?(s.prefer[p.country]??[]).slice(-1500):[],genres:s.genres,likes:s.likes,dislikes:s.dislikes,surprise_n:s.surpriseN};
      const res=await post<Recommendation>('recomendar',body,ctl.signal);
      if(id!==seq.current)return null;
      if(!a&&!isExhausted(res)){
        const c=res as Card;
        updateLocal(st=>{let n=L.markSeen(st,c.country,c.mbid);if(p.mode==='sorpresa'&&typeof c.surprise_n==='number')n={...n,surpriseN:c.surprise_n};return n;});
      }
      return res;
    }catch(e){
      if(ctl.signal.aborted||id!==seq.current)return null;
      setPending(null);setNote(e instanceof Error?e.message:'Algo falló.');return null;
    }
  },[updateLocal]);

  const show=useCallback((res:Recommendation)=>{
    if(isExhausted(res))setCard({kind:'exhausted',data:res});
    else{setCard({kind:'card',data:res as Card,key:Date.now()});setMapTick(t=>t+1);}
    setNote('');setPending(null);
  },[]);

  const pickCountry=useCallback(async(p:MapCountry,mode:'pais'|'otro'='pais',restart=false)=>{
    const g=globe.current;if(!g)return;
    g.salta();
    setPending(p.iso);
    if(mode==='pais')g.ve(p,false,enseña);
    if(!active.has(p.iso)){
      // País sin artistas suficientes: se dice y se ofrece el más cercano con artistas.
      const near=g.all().filter(q=>active.has(q.iso)).sort((a,b)=>geoDistance(p.c,a.c)-geoDistance(p.c,b.c))[0]??null;
      seq.current++;inflight.current?.abort();
      setCard({kind:'empty',country:p,nearest:near});setPending(null);return;
    }
    if(restart&&!accountRef.current)updateLocal(s=>L.restartCountry(s,p.iso));
    const res=await request({mode,country:p.iso,restart});
    if(res)show(res);
  },[active,enseña,request,show,updateLocal]);
  useEffect(()=>{pickRef.current=pickCountry;},[pickCountry]);

  const surprise=useCallback(async()=>{
    const g=globe.current;if(!g)return;
    if(g.salta())return;
    const res=await request({mode:'sorpresa'});if(!res)return;
    if(isExhausted(res)){setCard({kind:'exhausted',data:res});return;}
    const c=res as Card,dest=g.byIso(c.country);if(!dest){show(res);return;}
    setPending('');setSpinning(true);setCard(prev=>({...prev,busy:true}) as CardState);
    g.ve(dest,true,()=>{setSpinning(false);show(res);enseña();});
  },[enseña,request,show]);

  const otro=useCallback(()=>{if(card.kind!=='card')return;const p=globe.current?.byIso(card.data.country);if(p)void pickCountry(p,'otro');},[card,pickCountry]);
  const restart=useCallback((iso:string)=>{const p=globe.current?.byIso(iso);if(p)void pickCountry(p,'pais',true);},[pickCountry]);

  const openArtist=useCallback(async(mbid:string)=>{
    const id=++seq.current;inflight.current?.abort();const ctl=new AbortController();inflight.current=ctl;
    try{
      const res=await post<Card>('artista',{mbid,seen:accountRef.current?[]:L.allSeen(localRef.current)},ctl.signal);
      if(!res||id!==seq.current)return;
      if(!accountRef.current&&res.state==='activo')updateLocal(s=>L.markSeen(s,res.country,res.mbid));
      const p=globe.current?.byIso(res.country);if(p)globe.current?.ve(p,false,enseña);
      setCard({kind:'card',data:res,key:Date.now()});setPending(null);setMapTick(t=>t+1);
    }catch(e){if(!ctl.signal.aborted&&id===seq.current)setNote(e instanceof Error?e.message:'Algo falló.');}
  },[enseña,updateLocal]);

  const openGenre=useCallback(async(slug:string)=>{
    const res=await request({mode:'genero',genre:slug});if(!res)return;
    if(!isExhausted(res)){const p=globe.current?.byIso((res as Card).country);if(p)globe.current?.ve(p,false,enseña);}
    show(res);
  },[enseña,request,show]);

  const react=useCallback(async(mbid:string,v:-1|1,genreName:string|null)=>{
    const a0=accountRef.current,s0=localRef.current;
    const cur=(a0?a0.likes:s0.likes).includes(mbid)?1:(a0?a0.dislikes:s0.dislikes).includes(mbid)?-1:0,next=(cur===v?0:v) as -1|0|1;
    const msg=next===0?'Quitamos tu respuesta.':next>0?(genreName?`Anotado: más ${genreName} para ti.`:'Anotado: te late.'):'Anotado: verás menos de esto.';
    if(accountRef.current){
      try{await post('reaccion',{mbid,value:next});}catch(e){setNote(e instanceof Error?e.message:'No se guardó.');return;}
      setAccount(a=>a&&{...a,likes:a.likes.filter(x=>x!==mbid).concat(next===1?[mbid]:[]),dislikes:a.dislikes.filter(x=>x!==mbid).concat(next===-1?[mbid]:[])});
    }else updateLocal(s=>L.react(s,mbid,next));
    setNote(msg);
  },[updateLocal]);

  const toggleGenre=useCallback((slug:string)=>{
    const cur=accountRef.current?accountRef.current.genres:localRef.current.genres;
    const next=cur.includes(slug)?cur.filter(g=>g!==slug):[...cur,slug];
    if(accountRef.current){setAccount(a=>a&&{...a,genres:next});post('generos',{genres:next}).catch(()=>setNote('No se guardaron tus géneros. Intenta de nuevo.'));}
    else updateLocal(s=>({...s,genres:next}));
  },[updateLocal]);

  const forget=useCallback(async()=>{
    if(accountRef.current){try{await post('olvidar',{});setAccount(a=>a&&{...a,likes:[],dislikes:[]});}catch{setNote('No pudimos borrar tu historial.');return;}}
    else updateLocal(s=>({...L.emptyState(),genres:s.genres}));
    setMapTick(t=>t+1);setNote('Tu mapa quedó vacío. Empieza por cualquier país.');
  },[updateLocal]);

  const report=useCallback(async(mbid:string)=>{try{await post('reportar',{mbid});return true;}catch{return false;}},[]);

  const goCountry=useCallback((iso:string)=>{const p=globe.current?.byIso(iso);if(p){void pickCountry(p);escena.current?.scrollIntoView({block:'center',behavior:quieto()?'auto':'smooth'});}},[pickCountry,quieto]);

  const lastUpdate=overview.last_update;
  return <div className="mundo wrap">
    <i ref={probe} hidden/>
    <div className="m-cabeza">
      <div><h1>Mundo</h1><p className="m-lede">Recomendación mundial</p></div>
      <SearchBox active={active} onCountry={goCountry} onArtist={openArtist} onGenre={openGenre}/>
    </div>
    <div className="m-main">
      <section className="m-izq" aria-label="Globo"><div className="m-izq-in">
        <div className="m-escena" ref={escena}>
          <canvas ref={canvas} id="globo" tabIndex={0} role="img" aria-label="Globo terráqueo. Usa las flechas para girarlo y + o − para acercarlo. También puedes elegir un país con el buscador o desde Tu mapa."/>
          {ready!=='listo'&&<p className="m-carga">{ready==='error'?'No se pudo cargar el mapa. Revisa tu conexión y vuelve a abrir la página.':'Cargando el globo…'}</p>}
          <div className="m-placa" aria-hidden="true">{label}</div>
          <div className="m-zoom"><button type="button" aria-label="Acercar" onClick={()=>globe.current?.acerca(1.4)}>+</button><button type="button" aria-label="Alejar" onClick={()=>globe.current?.acerca(1/1.4)}>−</button></div>
        </div>
        <button type="button" className="m-gira" onClick={surprise} disabled={ready!=='listo'}>{spinning?'Girando… toca para saltar':card.kind==='card'&&card.data.mode==='sorpresa'?'Sorpréndeme otra vez':'Sorpréndeme'}</button>
      </div></section>
      <section className="m-der" aria-label="Tu recomendación">
        <div ref={cardRef}>
          <ArtistCard state={card} spinning={spinning} note={note} reaction={reaction} total={overview.total} countries={active.size}
            onReact={react} onOtro={otro} onRestart={restart} onCountry={goCountry} onArtist={openArtist} onReport={report}/>
        </div>
        <div className="m-gustos">
          <div className="m-gustos-cabeza"><h2>Tus gustos</h2><button type="button" className="m-btn" aria-expanded={editGenres} aria-controls="m-generos-lista" onClick={()=>setEditGenres(v=>!v)}>{editGenres?'Listo':'Editar'}</button></div>
          {!editGenres&&<p className="m-sub">{myGenres.length?genres.filter(g=>myGenres.includes(g.slug)).map(g=>g.name).join(' · '):'Todavía no eliges géneros. Con Editar los marcas y las recomendaciones los toman en cuenta.'}</p>}
          {editGenres&&<div id="m-generos-lista" className="m-fila" role="group" aria-label="Géneros que te gustan">
            {genres.map(g=><button key={g.slug} type="button" className="m-chip" aria-pressed={myGenres.includes(g.slug)} onClick={()=>toggleGenre(g.slug)}>{g.name}</button>)}
          </div>}
          <p className="m-sub">{logged?'Se guardan en tu cuenta.':'Se guardan en este navegador. Inicia sesión para llevarlos a tu cuenta.'}</p>
        </div>
      </section>
    </div>
    <MyMap entries={mapData} totalCountries={active.size} onCountry={goCountry} onForget={forget}/>
    <footer className="m-pie">
      <p>{lastUpdate?<>Catálogo actualizado el {fmtDate(lastUpdate.at)}: {overview.total.toLocaleString('es-MX')} artistas emergentes en {active.size} países{lastUpdate.added?<>; entraron {lastUpdate.added.toLocaleString('es-MX')} en la última actualización</>:null}.</>:'El catálogo todavía no tiene una actualización completa.'}</p>
      <p>Datos de <a href="https://musicbrainz.org" target="_blank" rel="noopener noreferrer">MusicBrainz</a>, <a href="https://listenbrainz.org" target="_blank" rel="noopener noreferrer">ListenBrainz</a> y <a href="https://www.wikidata.org" target="_blank" rel="noopener noreferrer">Wikidata</a>. Las recomendaciones salen de esos datos públicos: no son una selección editorial de KIIN. Mapa: Natural Earth.</p>
    </footer>
  </div>;
}
