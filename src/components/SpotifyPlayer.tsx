'use client';
import {useCallback,useEffect,useId,useState} from 'react';
import {parseSpotifyUrl,parseYoutubeUrl} from '@/lib/embeds';

/** Un solo reproductor abierto a la vez en toda la página: abrir uno cierra los demás. */
const EVENT='kiin:reproductor';
function useOnlyOne(){
  const id=useId(),[open,setOpen]=useState(false);
  useEffect(()=>{
    const on=(e:Event)=>{if((e as CustomEvent<string>).detail!==id)setOpen(false);};
    window.addEventListener(EVENT,on);return ()=>window.removeEventListener(EVENT,on);
  },[id]);
  const toggle=useCallback(()=>{
    const next=!open;
    if(next)window.dispatchEvent(new CustomEvent(EVENT,{detail:id}));
    setOpen(next);
  },[id,open]);
  return {id,open,toggle};
}

function PlayIcon({open}:{open:boolean}){
  // Óptico: el triángulo pesa a la izquierda; se corre --opt-play a la derecha.
  return <svg className="sp-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">{open?<path d="M3 3h10v10H3z" fill="currentColor"/>:<path d="M4 2.5v11l9.5-5.5z" fill="currentColor" style={{transform:'translateX(var(--opt-play))'}}/>}</svg>;
}

/**
 * Reproductor de Spotify. Solo acepta open.spotify.com (artista, álbum, canción o lista), sin parámetros de rastreo.
 * No carga nada hasta tocar «Escuchar en Spotify»; el espacio queda reservado (352 px; 152 px para una canción,
 * las medidas que recomienda Spotify) y se ve un estado de carga. Nada suena solo.
 */
export default function SpotifyPlayer({url,title,label='Escuchar en Spotify'}:{url:string|null|undefined;title:string;label?:string}){
  const sp=url?parseSpotifyUrl(url):null;
  const {id,open,toggle}=useOnlyOne();
  const [loaded,setLoaded]=useState(false);
  if(!sp)return null;
  const h=sp.kind==='track'?152:352;
  return <div className="sp">
    <button type="button" className="button sp-toggle" aria-expanded={open} aria-controls={`${id}-sp`} onClick={()=>{setLoaded(false);toggle();}}><PlayIcon open={open}/>{open?'Cerrar reproductor':label}</button>
    {open&&<>
      {/* El alto exacto va en el iframe (352 o 152): Spotify elige su diseño según ese alto; con menos cae al diseño de barra. */}
      <div id={`${id}-sp`} className="sp-frame" style={{'--sp-h':`${h}px`} as React.CSSProperties}>
        {!loaded&&<p className="sp-loading" role="status">Cargando el reproductor de Spotify…</p>}
        <iframe title={`Reproductor de Spotify: ${title}`} src={sp.embedUrl} width="100%" height={h} allow="encrypted-media; clipboard-write; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" onLoad={()=>setLoaded(true)}/>
      </div>
      <p className="sp-nota">Sin sesión de Spotify pueden sonar solo fragmentos. <a href={sp.url} target="_blank" rel="noopener noreferrer">Abrir en Spotify <span aria-hidden="true">↗</span><span className="sr-only"> (abre en otra pestaña)</span></a></p>
    </>}
  </div>;
}

/** Reproductor de YouTube con la misma regla de uno a la vez (dominio youtube-nocookie). */
export function YouTubePlayer({url,title,label='Ver en YouTube'}:{url:string|null|undefined;title:string;label?:string}){
  const y=url?parseYoutubeUrl(url):null;
  const {id,open,toggle}=useOnlyOne();
  if(!y)return null;
  return <div className="sp">
    <button type="button" className="button sp-toggle" aria-expanded={open} aria-controls={`${id}-yt`} onClick={toggle}><PlayIcon open={open}/>{open?'Cerrar video':label}</button>
    {open&&<div id={`${id}-yt`} className="sp-frame yt"><iframe title={`Reproductor de YouTube: ${title}`} src={y.embedUrl} width="100%" height="100%" allow="encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"/></div>}
  </div>;
}
