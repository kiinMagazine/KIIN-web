'use client';
import type {MapEntry,Platform} from '@/lib/mundo/types';
import SpotifyPlayer from '../SpotifyPlayer';
import {displayName} from '@/lib/mundo/script';

const NAMES:Record<Platform,string>={spotify:'Spotify',youtube:'YouTube',tiktok:'TikTok',bandcamp:'Bandcamp',soundcloud:'SoundCloud',apple_music:'Apple Music'};

/** «Tu mapa»: países descubiertos y los artistas vistos en cada uno, con sus enlaces. */
export default function MyMap({entries,totalCountries,onCountry,onForget}:{entries:MapEntry[]|null;totalCountries:number;onCountry:(iso:string)=>void;onForget:()=>void}){
  const n=entries?.length??0;
  return <section className="m-mapa" aria-labelledby="h-mapa">
    <header><h2 id="h-mapa">Tu mapa</h2>
      <p>{entries===null?'Cargando…':`Descubriste ${n} de ${totalCountries} países.`} {n>0&&<button type="button" className="m-limpia" onClick={onForget}>Empezar de nuevo</button>}</p>
    </header>
    {entries&&n===0&&<p className="m-sub">Aún no descubres ningún país. Cada artista que veas aparece aquí con sus enlaces.</p>}
    {entries&&n>0&&<div className="m-sellos">
      {entries.map(e=><article key={e.iso} className="m-sello visto">
        <h3><button type="button" onClick={()=>onCountry(e.iso)}>{e.es}<span className="sr">: pedir otro artista</span></button></h3>
        <small>Viste {e.artists.length} de {e.total}</small>
        <ul>{e.artists.map(a=>{const d=displayName({...a,country:e.iso}),sp=a.links.find(l=>l.platform==='spotify');return <li key={a.mbid}>
          <span className="nom">{d.title}{d.original&&d.script&&<span className="m-original-mini" lang={d.script.lang} dir={d.script.dir}> {d.original}</span>}</span>
          {sp&&<SpotifyPlayer url={sp.url} title={d.title} label="Escuchar"/>}
          {a.links.filter(l=>l.platform!=='spotify'&&(l.platform!=='tiktok'||l.verified)).map(l=><a key={l.platform} href={l.url} target="_blank" rel="noopener noreferrer">{NAMES[l.platform]}<span className="sr"> de {d.title} (abre en otra pestaña)</span></a>)}
        </li>;})}</ul>
      </article>)}
    </div>}
  </section>;
}
