// npm run mundo:enlaces — Verifica enlaces de artistas activos con pausas y caché (la caché es last_checked_at en la base).
// Spotify y TikTok: su servicio oEmbed. YouTube: la respuesta de la página (404, o página sin canal canónico).
// Un enlace se oculta tras DOS fallos definitivos seguidos en días distintos. Errores temporales (5xx, 429, red) no cuentan.
// Se puede cortar y volver a correr: continúa con lo que falte por revisar.
import pg from 'pg';
import {assertLocal,CandadoError} from './candado.mjs';

let env;
try{env=assertLocal();}catch(e){console.error(e instanceof CandadoError?e.message:e);process.exit(2);}
const UA='Mozilla/5.0 (KIIN-mundo/0.1; verificacion local de enlaces)';
const RECHECK_DAYS=Number(process.env.MUNDO_REVISAR_CADA_DIAS??7);
const LIMIT=Number(process.argv.find(a=>a.startsWith('--max='))?.split('=')[1]??100000);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const PAUSE={spotify:350,tiktok:600,youtube:700};

/** @returns {'ok'|'fallo'|'temporal'} */
export async function check(platform,url){
  try{
    if(platform==='spotify'||platform==='tiktok'){
      const api=platform==='spotify'?'https://open.spotify.com/oembed?url=':'https://www.tiktok.com/oembed?url=';
      const r=await fetch(api+encodeURIComponent(url),{headers:{'User-Agent':UA},signal:AbortSignal.timeout(20_000)});
      if(r.ok){const j=await r.json().catch(()=>null);return j&&(j.html||j.title)?'ok':'temporal';}
      if(r.status===404||r.status===400)return 'fallo';
      return 'temporal';
    }
    if(platform==='youtube'){
      const r=await fetch(url,{headers:{'User-Agent':UA,'Accept-Language':'es-MX,es;q=0.9'},redirect:'follow',signal:AbortSignal.timeout(25_000)});
      if(r.status===404||r.status===410)return 'fallo';
      if(!r.ok)return 'temporal';
      const html=await r.text();
      if(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/UC[\w-]{22}"/.test(html))return 'ok';
      // Consentimiento de cookies u otra página intermedia: no se puede concluir.
      if(/consent\.youtube\.com|before you continue/i.test(r.url+html.slice(0,5000)))return 'temporal';
      return 'fallo';
    }
  }catch{return 'temporal';}
  return 'temporal';
}

async function main(){
  const db=new pg.Client({connectionString:env.db});await db.connect();
  const {rows}=await db.query(`select l.artist,l.platform::text platform,l.url,l.consecutive_failures,l.last_failure_on::text last_failure_on
    from public.artist_links l join public.artists a on a.mbid=l.artist
    where a.state='activo' and l.platform in ('spotify','youtube','tiktok') and l.status<>'oculto'
      and (l.last_checked_at is null or l.last_checked_at<now()-make_interval(days=>$1)
           or (l.status='fallo' and l.last_failure_on<current_date))  -- un fallo se confirma al día siguiente
    order by l.last_checked_at nulls first,l.platform limit $2`,[RECHECK_DAYS,LIMIT]);
  console.log(`Enlaces por revisar: ${rows.length}`);
  const today=new Date().toISOString().slice(0,10),tally={ok:0,fallo:0,temporal:0,oculto:0};
  // Una cola por plataforma, en paralelo entre plataformas y en serie dentro de cada una (pausa propia).
  const queues={spotify:[],youtube:[],tiktok:[]};for(const r of rows)queues[r.platform].push(r);
  let done=0;
  await Promise.all(Object.entries(queues).map(async([platform,list])=>{
    for(const l of list){
      const res=await check(platform,l.url);tally[res]++;
      if(res==='ok')await db.query(`update public.artist_links set status='verificado',consecutive_failures=0,last_failure_on=null,last_checked_at=now() where artist=$1 and platform=$2`,[l.artist,platform]);
      else if(res==='fallo'){
        const sameDay=l.last_failure_on===today,fails=sameDay?l.consecutive_failures:l.consecutive_failures+1;
        const status=fails>=2?'oculto':'fallo';if(status==='oculto')tally.oculto++;
        await db.query(`update public.artist_links set status=$3,consecutive_failures=$4,last_failure_on=current_date,last_checked_at=now() where artist=$1 and platform=$2`,[l.artist,platform,status,Math.max(fails,1)]);
      }
      // temporal: no se marca revisado; se reintenta en la próxima corrida.
      if(++done%200===0)console.log(`  ${done}/${rows.length} · ok ${tally.ok} · fallo ${tally.fallo} · temporal ${tally.temporal}`);
      await sleep(PAUSE[platform]);
    }
  }));
  console.log(`Verificación terminada: ok ${tally.ok}, fallo ${tally.fallo} (ocultos ${tally.oculto}), temporales ${tally.temporal}.`);
  await db.end();
}
if(import.meta.url===`file:///${process.argv[1].replace(/\\/g,'/')}`||process.argv[1]?.endsWith('verificar-enlaces.mjs'))main().catch(e=>{console.error('Falló la verificación:',e.message);process.exit(1);});
