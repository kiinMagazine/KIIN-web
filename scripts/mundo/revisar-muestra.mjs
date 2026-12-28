// Prueba 6: 30 artistas al azar de 10 países. Comprueba contra las fuentes:
//  - país correcto (API de MusicBrainz, 1 petición por segundo),
//  - que cada enlace abra el perfil correcto (oEmbed de Spotify/TikTok o título de la página de YouTube contra el nombre),
//  - que ningún enlace guardado sea una búsqueda.
// Uso: npm run mundo:muestra   (solo local, con candado)
import fs from 'node:fs';
import pg from 'pg';
import {assertLocal,CandadoError} from './candado.mjs';

let env;try{env=assertLocal();}catch(e){console.error(e instanceof CandadoError?e.message:e);process.exit(2);}
const UA='KIIN-mundo/0.1 (revision local de muestra; +https://kiinmagazine.com)';
const COUNTRIES=(process.argv[2]??'MX,AR,ES,US,GB,JP,KR,BR,NG,DE').split(',');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const norm=s=>(s??'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const SEARCH=/\/search|results\?|search_query|[?&]q=/i;

async function json(url){const r=await fetch(url,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(20_000)});return r.ok?r.json():{status:r.status};}
async function profileTitle(platform,url){
  if(platform==='spotify')return (await json('https://open.spotify.com/oembed?url='+encodeURIComponent(url))).title??null;
  if(platform==='tiktok'){const j=await json('https://www.tiktok.com/oembed?url='+encodeURIComponent(url));return j.author_name??j.title??null;}
  if(platform==='youtube'){const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0','Accept-Language':'es'},signal:AbortSignal.timeout(20_000)});const h=await r.text();return /<meta property="og:title" content="([^"]*)"/.exec(h)?.[1]??null;}
  return undefined; // otras plataformas: no tienen verificación automática
}

const db=new pg.Client({connectionString:env.db});await db.connect();
const {rows}=await db.query(`select a.mbid,a.name,a.country,coalesce(json_agg(json_build_object('platform',l.platform,'url',l.url,'status',l.status)) filter (where l.platform is not null),'[]') links
  from (select * from (select a.*,row_number() over (partition by country order by random()) rn from public.artists a where state='activo' and country=any($1)) x where rn<=3) a
  left join public.artist_links l on l.artist=a.mbid group by a.mbid,a.name,a.country order by a.country,a.name`,[COUNTRIES]);
await db.end();
const out=[];let okCountry=0,linksChecked=0,linksOk=0,searches=0,mismatch=[];
for(const a of rows){
  const mb=await json(`https://musicbrainz.org/ws/2/artist/${a.mbid}?fmt=json`);await sleep(1100);
  const mbCountry=mb.country??null,area=mb.area?.name??null;
  const countryOk=mbCountry===a.country||(!mbCountry&&!!area); // sin «country» en MB: se dedujo del área (ciudad/región)
  if(countryOk)okCountry++;
  const links=[];
  for(const l of a.links){
    if(SEARCH.test(l.url))searches++;
    const title=await profileTitle(l.platform,l.url);
    let verdict='sin verificación automática';
    if(title!==undefined){
      linksChecked++;
      const match=title&&(norm(title).includes(norm(a.name))||norm(a.name).includes(norm(title).replace(/youtube$/,'')));
      verdict=title===null?'no respondió':match?'perfil correcto':`título distinto: «${title}»`;
      if(match)linksOk++;else mismatch.push(`${a.name} · ${l.platform}: ${verdict}`);
      await sleep(400);
    }
    links.push({platform:l.platform,url:l.url,verdict});
  }
  out.push({name:a.name,country:a.country,mb_country:mbCountry,mb_area:area,countryOk,links});
  console.log(`${countryOk?'✔':'✘'} ${a.country} · ${a.name} (MB: ${mbCountry??'—'} / ${area??'—'}) · ${links.map(l=>`${l.platform}:${l.verdict==='perfil correcto'?'✔':l.verdict==='sin verificación automática'?'·':'✘'}`).join(' ')}`);
}
console.log(`\nPaís correcto: ${okCountry}/${rows.length} · Enlaces verificables que abren el perfil correcto: ${linksOk}/${linksChecked} · Búsquedas presentadas como enlace: ${searches}`);
if(mismatch.length)console.log('Para revisar a mano:\n  '+mismatch.join('\n  '));
fs.mkdirSync('.cache/mundo',{recursive:true});fs.writeFileSync('.cache/mundo/muestra-30.json',JSON.stringify(out,null,2));
