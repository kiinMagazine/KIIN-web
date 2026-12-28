'use client';
import {useState} from 'react';
import type {MapCountry} from './globe';
import type {ArtistLink,Card,Exhausted,Platform} from '@/lib/mundo/types';

export type CardState=({kind:'intro'}|{kind:'card';data:Card;key:number}|{kind:'exhausted';data:Exhausted}|{kind:'empty';country:MapCountry;nearest:MapCountry|null})&{busy?:boolean};

const NAMES:Record<Platform,string>={spotify:'Spotify',youtube:'YouTube',tiktok:'TikTok',bandcamp:'Bandcamp',soundcloud:'SoundCloud',apple_music:'Apple Music'};
const KINDS:Record<string,string>={Album:'álbum',Single:'sencillo',EP:'EP',Broadcast:'transmisión',Other:'lanzamiento'};
const spotifyId=(url:string)=>/open\.spotify\.com\/artist\/([A-Za-z0-9]{22})$/.exec(url)?.[1]??null;

/** Botón principal: Spotify (con reproductor en la tarjeta); si no, YouTube; si no, Bandcamp o SoundCloud. */
function primaryOf(links:ArtistLink[]){
  for(const p of ['spotify','youtube','bandcamp','soundcloud','apple_music'] as Platform[]){const l=links.find(x=>x.platform===p);if(l)return l;}
  return null;
}

export default function ArtistCard({state,spinning,note,reaction,total,countries,onReact,onOtro,onRestart,onCountry,onArtist}:{
  state:CardState;spinning:boolean;note:string;reaction:(mbid:string)=>-1|0|1;total:number;countries:number;
  onReact:(mbid:string,v:-1|1,genre:string|null)=>void;onOtro:()=>void;onRestart:(iso:string)=>void;onCountry:(iso:string)=>void;onArtist:(mbid:string)=>void;
}){
  const busy=spinning||state.busy;
  return <div className="m-tarjeta" aria-live="polite" aria-busy={busy?'true':'false'}>
    {state.kind==='intro'&&<>
      <p className="m-de">{total.toLocaleString('es-MX')} artistas emergentes · {countries} países</p>
      <h2>Elige un país</h2>
      <p className="m-motivo">Toca un país en el globo, búscalo por nombre o pulsa Sorpréndeme. Cada vez que vuelvas a un país te mostramos a alguien que no has visto.</p>
    </>}
    {state.kind==='empty'&&<>
      <p className="m-de">{state.country.es}</p>
      <h2>Aún explorando</h2>
      <p className="m-motivo">Todavía no tenemos cinco artistas emergentes de {state.country.es} con datos suficientes para recomendar.</p>
      {state.nearest&&<div className="m-fila"><button type="button" className="m-btn si" onClick={()=>onCountry(state.nearest!.iso)}>Ver lo más cercano: {state.nearest.es}</button></div>}
    </>}
    {state.kind==='exhausted'&&<Agotado data={state.data} onRestart={onRestart} onCountry={onCountry}/>}
    {state.kind==='card'&&<Tarjeta key={state.key} c={state.data} note={note} reaction={reaction(state.data.mbid)} onReact={onReact} onOtro={onOtro} onArtist={onArtist}/>}
    {state.kind!=='card'&&note&&<p className="m-nota">{note}</p>}
  </div>;
}

function Agotado({data,onRestart,onCountry}:{data:Exhausted;onRestart:(iso:string)=>void;onCountry:(iso:string)=>void}){
  if(!data.country)return <><h2>No queda nadie por descubrir</h2><p className="m-motivo">Ya viste a todos los artistas que podíamos sorprenderte. Vuelve a empezar desde Tu mapa.</p></>;
  return <>
    <p className="m-de">{data.country_es}</p>
    <h2>Viste a todos</h2>
    <p className="m-motivo">Ya conoces a los {data.total} artistas emergentes de {data.country_es} que tenemos por ahora.</p>
    <p className="m-dato">Viste {data.seen} de {data.total} de {data.country_es}.</p>
    <div className="m-fila">
      {data.nearest&&<button type="button" className="m-btn si" onClick={()=>onCountry(data.nearest!.iso)}>Ver lo más cercano: {data.nearest.es}</button>}
      <button type="button" className="m-btn" onClick={()=>onRestart(data.country!)}>Volver a empezar con {data.country_es}</button>
    </div>
    <p className="m-sub">Si vuelves a empezar, primero aparecen los que viste hace más tiempo.</p>
  </>;
}

function Tarjeta({c,note,reaction,onReact,onOtro,onArtist}:{c:Card;note:string;reaction:-1|0|1;onReact:(mbid:string,v:-1|1,genre:string|null)=>void;onOtro:()=>void;onArtist:(mbid:string)=>void}){
  const [player,setPlayer]=useState(false);
  const main=primaryOf(c.links);
  const sp=main?.platform==='spotify'?spotifyId(main.url):null;
  const tiktok=c.links.find(l=>l.platform==='tiktok'&&l.verified);
  const others=c.links.filter(l=>l!==main&&l.platform!=='tiktok');
  const kind=c.last_release.kind?KINDS[c.last_release.kind]??null:null;
  const tag=c.state==='activo'?c.label:'Ya despegó';
  return <div className="m-entra">
    <p className="m-de"><span className={`m-etq${c.label==='Nuevo'||c.label==='En crecimiento'?' si':''}`}>{tag}</span> de {c.country_es}{c.explore?<span className="m-etq">Fuera de tus géneros</span>:null}</p>
    <h2>{c.name}</h2>
    {c.disambiguation&&<p className="m-dato">{c.disambiguation}</p>}
    {c.genres.length>0&&<ul className="m-generos" aria-label="Géneros">{c.genres.map(g=><li key={g.slug}>{g.name}</li>)}</ul>}
    <p className="m-motivo">{c.reason}</p>
    <p className="m-dato">Último lanzamiento: «{c.last_release.title}»{kind?` (${kind})`:''}, {c.last_release.date_text}.</p>
    {c.state!=='activo'&&c.similar&&c.similar.length>0&&<div className="m-parecidos">
      <p className="m-sub">Emergentes parecidos:</p>
      <div className="m-fila">{c.similar.map(s=><button key={s.mbid} type="button" className="m-btn" onClick={()=>onArtist(s.mbid)}>{s.name} <small>· {s.country_es}</small></button>)}</div>
    </div>}
    <div className="m-fila">
      {main&&(sp
        ?<button type="button" className="m-btn si" aria-expanded={player} aria-controls={`sp-${c.mbid}`} onClick={()=>setPlayer(v=>!v)}>{player?'Cerrar reproductor':'Escuchar en Spotify'}</button>
        :<a className="m-btn si" href={main.url} target="_blank" rel="noopener noreferrer">Escuchar en {NAMES[main.platform]}<span className="sr"> (abre en otra pestaña)</span></a>)}
      {others.map(l=><a key={l.platform} className="m-btn" href={l.url} target="_blank" rel="noopener noreferrer">{NAMES[l.platform]}<span className="sr"> (abre en otra pestaña)</span></a>)}
      {tiktok&&<a className="m-btn" href={tiktok.url} target="_blank" rel="noopener noreferrer">TikTok<span className="sr"> (abre en otra pestaña)</span></a>}
    </div>
    {sp&&player&&<div className="m-player" id={`sp-${c.mbid}`}>
      <iframe title={`Reproductor de Spotify: ${c.name}`} src={`https://open.spotify.com/embed/artist/${sp}`} width="100%" height="352" loading="lazy" allow="encrypted-media; clipboard-write; fullscreen; picture-in-picture"/>
    </div>}
    {!tiktok&&<p className="m-busca-tt"><a href={`https://www.tiktok.com/search?q=${encodeURIComponent(c.name)}`} target="_blank" rel="noopener noreferrer">Buscar «{c.name}» en TikTok ↗</a> <span>Es una búsqueda, no su perfil.</span></p>}
    {c.state==='activo'&&<div className="m-fila">
      <button type="button" className="m-btn" aria-pressed={reaction===1} onClick={()=>onReact(c.mbid,1,c.genres[0]?.name.toLowerCase()??null)}>Me late</button>
      <button type="button" className="m-btn" aria-pressed={reaction===-1} onClick={()=>onReact(c.mbid,-1,null)}>No es lo mío</button>
      <button type="button" className="m-btn" onClick={onOtro}>Otro de {c.country_es}</button>
    </div>}
    {c.state==='activo'&&c.total>0&&<p className="m-avance">Viste {Math.min(c.seen,c.total)} de {c.total} de {c.country_es}</p>}
    <p className="m-nota" role="status">{note}</p>
    <p className="m-fuentes">Fuentes: <a href={c.sources.musicbrainz} target="_blank" rel="noopener noreferrer">MusicBrainz</a>
      {c.sources.wikidata&&<> · <a href={c.sources.wikidata} target="_blank" rel="noopener noreferrer">Wikidata</a></>}
      {c.sources.listenbrainz&&<> · ListenBrainz</>}{c.sources.lastfm&&<> · Last.fm</>}</p>
  </div>;
}
