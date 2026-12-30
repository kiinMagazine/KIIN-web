import SpotifyPlayer,{YouTubePlayer} from './SpotifyPlayer';
import {parseSpotifyUrl,parseYoutubeUrl} from '@/lib/embeds';

/**
 * Música de una pieza con el reproductor único de KIIN: Spotify si hay enlace; si no, YouTube; si no hay ninguno, nada
 * (sin hueco). Con los dos, YouTube queda como enlace secundario.
 */
export default function Music({spotify,youtube,title}:{spotify:string|null;youtube:string|null;title:string}){
  const s=spotify?parseSpotifyUrl(spotify):null,y=youtube?parseYoutubeUrl(youtube):null;
  if(!s&&!y)return null;
  return <div className="music">
    {s?<SpotifyPlayer url={s.url} title={title}/>:<YouTubePlayer url={y!.url} title={title}/>}
    {s&&y&&<a className="music-alt" href={y.url} target="_blank" rel="noopener noreferrer">Ver en YouTube <span aria-hidden="true">↗</span><span className="sr-only"> (abre en otra pestaña)</span></a>}
  </div>;
}
