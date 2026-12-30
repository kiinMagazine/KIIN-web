'use client';
import {useState} from 'react';
import type {MapCountry} from './globe';
import SpotifyPlayer from '../SpotifyPlayer';
import type {ArtistLink,Card,Exhausted,Platform} from '@/lib/mundo/types';
import {displayName} from '@/lib/mundo/script';
import {parseSpotifyUrl} from '@/lib/embeds';

export type CardState=({kind:'intro'}|{kind:'card';data:Card;key:number}|{kind:'exhausted';data:Exhausted}|{kind:'empty';country:MapCountry;nearest:MapCountry|null})&{busy?:boolean};

const NAMES:Record<Platform,string>={spotify:'Spotify',youtube:'YouTube',tiktok:'TikTok',bandcamp:'Bandcamp',soundcloud:'SoundCloud',apple_music:'Apple Music'};
const KINDS:Record<string,string>={Album:'álbum',Single:'sencillo',EP:'EP',Broadcast:'transmisión',Other:'lanzamiento'};
const ext=<><span aria-hidden="true"> ↗</span><span className="sr"> (abre en otra pestaña)</span></>;

/** Para escuchar: Spotify (con reproductor en la tarjeta); si no hay, YouTube o Bandcamp, y después SoundCloud o Apple Music. */
function primaryOf(links:ArtistLink[]){
  for(const p of ['spotify','youtube','bandcamp','soundcloud','apple_music'] as Platform[]){const l=links.find(x=>x.platform===p&&(p!=='spotify'||parseSpotifyUrl(x.url)));if(l)return l;}
  return null;
}

export default function ArtistCard({state,spinning,note,reaction,total,countries,onReact,onOtro,onRestart,onCountry,onArtist,onReport}:{
  state:CardState;spinning:boolean;note:string;reaction:(mbid:string)=>-1|0|1;total:number;countries:number;
  onReact:(mbid:string,v:-1|1,genre:string|null)=>void;onOtro:()=>void;onRestart:(iso:string)=>void;onCountry:(iso:string)=>void;onArtist:(mbid:string)=>void;
  onReport:(mbid:string)=>Promise<boolean>;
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
    {state.kind==='card'&&<Tarjeta key={state.key} c={state.data} note={note} reaction={reaction(state.data.mbid)} onReact={onReact} onOtro={onOtro} onArtist={onArtist} onReport={onReport}/>}
    {state.kind!=='card'&&note&&<p className="m-nota" role="status">{note}</p>}
  </div>;
}

function Agotado({data,onRestart,onCountry}:{data:Exhausted;onRestart:(iso:string)=>void;onCountry:(iso:string)=>void}){
  if(!data.country)return <><h2>No queda nadie por descubrir</h2><p className="m-motivo">Ya viste a todos los artistas que podíamos sorprenderte. Vuelve a empezar desde Tu mapa.</p></>;
  return <>
    <p className="m-de">{data.country_es}</p>
    <h2>Viste a todos</h2>
    <p className="m-motivo">Ya conoces a los {data.total} artistas emergentes de {data.country_es} que tenemos por ahora.</p>
    <div className="m-fila">
      {data.nearest&&<button type="button" className="m-btn si" onClick={()=>onCountry(data.nearest!.iso)}>Ver lo más cercano: {data.nearest.es}</button>}
      <button type="button" className="m-btn" onClick={()=>onRestart(data.country!)}>Volver a empezar con {data.country_es}</button>
    </div>
    <p className="m-avance">Viste {data.seen} de {data.total} de {data.country_es}</p>
    <p className="m-sub">Si vuelves a empezar, primero aparecen los que viste hace más tiempo.</p>
  </>;
}

function Tarjeta({c,note,reaction,onReact,onOtro,onArtist,onReport}:{c:Card;note:string;reaction:-1|0|1;onReact:(mbid:string,v:-1|1,genre:string|null)=>void;onOtro:()=>void;onArtist:(mbid:string)=>void;onReport:(mbid:string)=>Promise<boolean>}){
  const [reported,setReported]=useState<'no'|'enviando'|'si'|'error'>('no');
  const main=primaryOf(c.links);
  const tiktok=c.links.find(l=>l.platform==='tiktok'&&l.verified);
  const others=c.links.filter(l=>l!==main&&l.platform!=='tiktok'&&l.platform!=='spotify');
  const kind=c.last_release.kind?KINDS[c.last_release.kind]??null:null;
  const tag=c.state==='activo'?c.label:'Ya despegó';
  const {title,original,script}=displayName(c);
  const searchName=title;
  async function report(){setReported('enviando');setReported(await onReport(c.mbid)?'si':'error');}
  return <div className="m-entra">
    {/* 1. Etiqueta y país */}
    <p className="m-de"><span className={`m-etq${c.label==='Nuevo'||c.label==='En crecimiento'?' si':''}`}>{tag}</span> de {c.country_es}{c.explore?<span className="m-etq">Fuera de tus géneros</span>:null}</p>
    {/* 2. Nombre: versión latina como título y el original debajo, con su idioma y dirección */}
    <div className="m-nombre">
      <h2 lang={original?undefined:script?.lang} dir={original?undefined:script?.dir}>{title}</h2>
      {original&&script&&<p className="m-original" lang={script.lang} dir={script.dir}>{original}</p>}
      {c.disambiguation&&<p className="m-dato">{c.disambiguation}</p>}
    </div>
    {/* 3. Motivo */}
    <p className="m-motivo">{c.reason}</p>
    {c.genres.length>0&&<ul className="m-generos" aria-label="Géneros">{c.genres.map(g=><li key={g.slug}>{g.name}</li>)}</ul>}
    {c.state!=='activo'&&c.similar&&c.similar.length>0&&<div className="m-parecidos">
      <p className="m-sub">Emergentes parecidos:</p>
      <div className="m-fila">{c.similar.map(s=><button key={s.mbid} type="button" className="m-btn" onClick={()=>onArtist(s.mbid)}>{s.name} <small>· {s.country_es}</small></button>)}</div>
    </div>}
    {/* 4. Reproductor o botón para escuchar */}
    <div className="m-escucha">
      {main?.platform==='spotify'?<SpotifyPlayer url={main.url} title={title}/>
        :main?<a className="m-btn si" href={main.url} target="_blank" rel="noopener noreferrer">Escuchar en {NAMES[main.platform]}{ext}</a>:null}
      {(others.length>0||tiktok)&&<div className="m-fila">
        {others.map(l=><a key={l.platform} className="m-btn" href={l.url} target="_blank" rel="noopener noreferrer">{NAMES[l.platform]}{ext}</a>)}
        {tiktok&&<a className="m-btn" href={tiktok.url} target="_blank" rel="noopener noreferrer">TikTok{ext}</a>}
      </div>}
      {!tiktok&&<p className="m-busca-tt"><a href={`https://www.tiktok.com/search?q=${encodeURIComponent(searchName)}`} target="_blank" rel="noopener noreferrer">Buscar «{searchName}» en TikTok{ext}</a> <span>Es una búsqueda, no su perfil.</span></p>}
    </div>
    {/* 5. Acciones */}
    {c.state==='activo'&&<div className="m-fila">
      <button type="button" className="m-btn" aria-pressed={reaction===1} onClick={()=>onReact(c.mbid,1,c.genres[0]?.name.toLowerCase()??null)}>Me late</button>
      <button type="button" className="m-btn" aria-pressed={reaction===-1} onClick={()=>onReact(c.mbid,-1,null)}>No es lo mío</button>
      <button type="button" className="m-btn" onClick={onOtro}>Otro de {c.country_es}</button>
    </div>}
    {/* 6. Avance */}
    {c.state==='activo'&&c.total>0&&<p className="m-avance">Viste {Math.min(c.seen,c.total)} de {c.total} de {c.country_es}</p>}
    {note&&<p className="m-nota" role="status">{note}</p>}
    {/* 7. Al final: último lanzamiento, fuentes y reporte */}
    <div className="m-detalles">
      <p className="m-dato">Último lanzamiento: «{c.last_release.title}»{kind?` (${kind})`:''}, {c.last_release.date_text}.</p>
      <p className="m-fuentes">Fuentes: <a href={c.sources.musicbrainz} target="_blank" rel="noopener noreferrer">MusicBrainz</a>
        {c.sources.wikidata&&<> · <a href={c.sources.wikidata} target="_blank" rel="noopener noreferrer">Wikidata</a></>}
        {c.sources.listenbrainz&&<> · ListenBrainz</>}{c.sources.lastfm&&<> · Last.fm</>}</p>
      {reported==='si'?<p className="m-fuentes" role="status">Gracias. El equipo revisará el país de {title}.</p>
        :<button type="button" className="m-reporta" disabled={reported==='enviando'} onClick={report}>{reported==='error'?'No se envió. Intentar de nuevo':`¿${title} no es de ${c.country_es}? Avísanos`}</button>}
    </div>
  </div>;
}
