// Nombre en alfabeto latino para artistas cuyo nombre usa otra escritura (japonés, cirílico, hebreo, coreano…).
// Fuente: MusicBrainz (alias en alfabeto latino o nombre de orden) y, si no hay, el nombre del perfil de Spotify ya enlazado.
// Nunca se inventa ni se translitera por nuestra cuenta: si las fuentes no lo tienen, queda null y la tarjeta muestra el original.
// Uso: npm run mundo:latinos   (solo Supabase local por el candado; reanudable: guarda lo consultado en .cache/mundo/latinos.json)
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {assertLocal,CandadoError} from './candado.mjs';

const OTHER_SCRIPT=/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
/** El nombre usa alguna escritura distinta del alfabeto latino. */
export const needsLatin=s=>OTHER_SCRIPT.test(s);
/** El texto está escrito solo en alfabeto latino (más números y signos) y tiene al menos una letra latina. */
export const isLatinText=s=>typeof s==='string'&&/\p{Script=Latin}/u.test(s)&&!OTHER_SCRIPT.test(s);
const ARTICLES=/^(The|Los|Las|La|El|Le|Les|Die|Der|Das|Il|I|Gli)$/;

/**
 * Elige la versión latina a partir de los datos de MusicBrainz (y, opcional, el nombre en Spotify).
 * Orden: alias en alfabeto latino (principal primero; nunca «Legal name» ni «Search hint»), nombre de orden en alfabeto latino
 * (deshaciendo «Apellido, Nombre» o «Grupo, The»), nombre en Spotify. Devuelve {name, source} o null.
 * @param {any} mb Respuesta de la API de MusicBrainz para el artista (con inc=aliases), o null.
 * @param {{spotifyName?: string|null}} [opts]
 * @returns {{name: string, source: "musicbrainz"|"spotify"}|null}
 */
export function pickLatin(mb,{spotifyName=null}={}){
  const aliases=(mb?.aliases??[]).filter(a=>isLatinText(a.name)&&a.type!=='Legal name'&&a.type!=='Search hint'&&!a.ended);
  const rank=a=>(a.primary?0:4)+(a.type==='Artist name'||!a.type?0:2)+(/^en\b|-Latn$/i.test(a.locale??'')?0:1);
  const best=aliases.sort((a,b)=>rank(a)-rank(b))[0];
  if(best)return {name:best.name.trim(),source:'musicbrainz'};
  const sort=mb?.['sort-name'];
  if(isLatinText(sort)){
    const m=/^([^,]+), ([^,]+)$/.exec(sort.trim());
    if(m&&(mb.type==='Person'||ARTICLES.test(m[2])))return {name:`${m[2]} ${m[1]}`,source:'musicbrainz'};
    if(!m)return {name:sort.trim(),source:'musicbrainz'};
  }
  if(isLatinText(spotifyName))return {name:spotifyName.trim(),source:'spotify'};
  return null;
}

const UA='KIIN-catalogo/1.0 ( https://kiinmagazine.com )';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getJson(url,{retries=8}={}){
  for(let i=0;i<retries;i++){
    const r=await fetch(url,{headers:{'User-Agent':UA,Accept:'application/json'}});
    if(r.status===503||r.status===429){await sleep((+r.headers.get('retry-after')||2)*1000+400*i);continue;}
    if(r.status===404)return null;
    if(!r.ok)throw new Error(`${r.status} en ${new URL(url).hostname}`);
    return r.json();
  }
  throw new Error(`Sin respuesta de ${new URL(url).hostname}`);
}

async function main(){
  try{assertLocal();}catch(e){console.error(e instanceof CandadoError?e.message:e);process.exit(2);}
  const cacheFile=path.resolve('.cache/mundo/latinos.json');fs.mkdirSync(path.dirname(cacheFile),{recursive:true});
  const cache=fs.existsSync(cacheFile)?JSON.parse(fs.readFileSync(cacheFile,'utf8')):{};
  const db=new pg.Client({connectionString:process.env.MUNDO_DB_URL});await db.connect();
  try{
    const rows=(await db.query(`select a.mbid,a.name,(select l.url from public.artist_links l where l.artist=a.mbid and l.platform='spotify' and l.status<>'fallo' limit 1) spotify
                                from public.artists a where a.state='activo' and a.name_latin is null order by a.country,a.name`)).rows.filter(r=>needsLatin(r.name));
    console.log(`Por revisar: ${rows.length} artistas con nombre en otra escritura (${Object.keys(cache).length} ya consultados antes).`);
    let found=0,none=0,done=0;
    for(const r of rows){
      let res=cache[r.mbid];
      if(res===undefined){
        const mb=await getJson(`https://musicbrainz.org/ws/2/artist/${r.mbid}?fmt=json&inc=aliases`);await sleep(1100);
        res=pickLatin(mb);
        if(!res&&r.spotify){const o=await getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(r.spotify)}`).catch(()=>null);res=pickLatin(null,{spotifyName:o?.title??null});await sleep(300);}
        cache[r.mbid]=res;if(++done%25===0)fs.writeFileSync(cacheFile,JSON.stringify(cache));
      }
      if(res){await db.query('update public.artists set name_latin=$2 where mbid=$1',[r.mbid,res.name.slice(0,300)]);found++;}else none++;
      if((found+none)%50===0)console.log(`  ${found+none}/${rows.length}: ${found} con versión latina, ${none} sin ella`);
    }
    fs.writeFileSync(cacheFile,JSON.stringify(cache));
    console.log(`Listo: ${found} con versión latina; ${none} sin versión en las fuentes (se muestra el original).`);
  }finally{await db.end();}
}
if(import.meta.url===`file:///${process.argv[1]?.replace(/\\/g,'/')}`||process.argv[1]?.endsWith('nombres-latinos.mjs'))await main();
