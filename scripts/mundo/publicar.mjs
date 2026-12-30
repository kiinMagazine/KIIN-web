// npm run mundo:publicar -- --produccion=<ref-del-proyecto>
// Copia el catálogo de /mundo de la base LOCAL a PRODUCCIÓN (Supabase). Solo el catálogo: géneros, países, corridas,
// artistas, enlaces e instantáneas. Nunca toca cuentas, historiales ni gustos de nadie.
// Salvaguardas:
//  - Origen: solo la base local (candado: 127.0.0.1/localhost).
//  - Destino: la URL y la clave de servicio de .env.local, y solo si --produccion coincide EXACTAMENTE con el proyecto
//    de esa URL. Sin la confirmación, no escribe nada. La clave nunca se imprime.
//  - Idempotente: upsert por clave primaria. No borra artistas (borrar se llevaría el historial de quien los vio).
import fs from 'node:fs';
import pg from 'pg';
import {createClient} from '@supabase/supabase-js';
import {assertLocal,CandadoError} from './candado.mjs';

process.loadEnvFile('.env.development.local');
let local;try{local=assertLocal();}catch(e){console.error(e instanceof CandadoError?e.message:e);process.exit(2);}

// Destino: se lee .env.local a mano (sin mezclarlo con el entorno local).
// MUNDO_PUBLICAR_DESTINO permite probar contra otro archivo (por ejemplo, la propia base local).
const prodEnv=Object.fromEntries(fs.readFileSync(process.env.MUNDO_PUBLICAR_DESTINO??'.env.local','utf8').split(/\r?\n/).map(l=>/^([A-Z0-9_]+)=(.*)$/.exec(l)).filter(Boolean).map(m=>[m[1],m[2].replace(/^"|"$/g,'')]));
const url=prodEnv.NEXT_PUBLIC_SUPABASE_URL,key=prodEnv.SUPABASE_SERVICE_ROLE_KEY;
const confirm=process.argv.find(a=>a.startsWith('--produccion='))?.split('=')[1];
let host;try{host=new URL(url).hostname;}catch{console.error('No se pudo leer NEXT_PUBLIC_SUPABASE_URL de .env.local.');process.exit(2);}
const ref=host.endsWith('.supabase.co')?host.slice(0,-'.supabase.co'.length):['127.0.0.1','localhost'].includes(host)?'local':null;
if(!ref||!key){console.error('Falta la URL de Supabase o la clave de servicio en .env.local.');process.exit(2);}
if(confirm!==ref){console.error(`Para escribir en producción confirma el proyecto exacto: npm run mundo:publicar -- --produccion=${ref}`);process.exit(2);}

const sb=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const db=new pg.Client({connectionString:local.db});await db.connect();
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);

async function copy(table,sql,conflict,batch=500){
  const {rows}=await db.query(sql);
  for(let i=0;i<rows.length;i+=batch){
    const {error}=await sb.from(table).upsert(rows.slice(i,i+batch),{onConflict:conflict});
    if(error)throw new Error(`${table}: ${error.message}`);
  }
  log(`${table}: ${rows.length} filas`);
  return rows.length;
}

try{
  // Comprobación previa: la migración 13 debe existir en producción.
  const probe=await sb.from('mundo_runs').select('id',{head:true,count:'exact'});
  if(probe.error)throw new Error(`La migración 13_mundo.sql no parece aplicada en producción (${probe.error.message}).`);
  // Y la 14 (nombre en alfabeto latino): sin ella no hay columna name_latin donde escribir.
  const probe14=await sb.from('artists').select('name_latin',{head:true,count:'exact'});
  if(probe14.error)throw new Error(`La migración 14_pulido.sql no parece aplicada en producción (${probe14.error.message}). Aplícala antes de publicar el catálogo.`);
  await copy('mundo_genres','select slug,name_es,phrase_es,sort from public.mundo_genres','slug');
  await copy('mundo_genre_tags','select tag,genre from public.mundo_genre_tags','tag');
  await copy('mundo_countries','select iso,name_es,name_en,lon,lat,is_target,as_point from public.mundo_countries','iso');
  await copy('mundo_runs',`select id,dump,status,stage,started_at,finished_at,added,total,report from public.mundo_runs where status<>'en_curso' order by id`,'id');
  const n=await copy('artists',`select mbid,name,name_latin,country,kind,disambiguation,first_release::text,last_release::text,last_release_title,last_release_precision,last_release_kind,genres,wikidata,
      lb_listens,lb_users,lf_listeners,lf_playcount,growth_score,growing,state,entry_rule,kiin_pick,first_seen_at,first_seen_run,last_seen_run,state_changed_at,updated_at from public.artists`,'mbid');
  await copy('artist_links',`select artist,platform,url,source,status,consecutive_failures,last_failure_on::text,last_checked_at,created_at,updated_at from public.artist_links`,'artist,platform',1000);
  // Enlaces que ya no están en local: se quitan en producción.
  const {rows:keep}=await db.query(`select artist||'|'||platform k from public.artist_links`);
  const keepSet=new Set(keep.map(r=>r.k));let extra=0;
  for(let from=0;;from+=1000){
    const {data,error}=await sb.from('artist_links').select('artist,platform').range(from,from+999);
    if(error)throw new Error(`artist_links (lectura): ${error.message}`);
    for(const l of data)if(!keepSet.has(`${l.artist}|${l.platform}`)){await sb.from('artist_links').delete().eq('artist',l.artist).eq('platform',l.platform);extra++;}
    if(data.length<1000)break;
  }
  if(extra)log(`artist_links: ${extra} quitados (ya no están en la fuente)`);
  await copy('artist_snapshots',`select artist,taken_on::text,lb_listens,lb_users,lf_listeners,lf_playcount from public.artist_snapshots`,'artist,taken_on',1000);
  // Verificación: conteos en producción.
  const count=async t=>(await sb.from(t).select('*',{head:true,count:'exact'})).count;
  const {data:ov,error:oe}=await sb.rpc('mundo_overview');
  if(oe)throw new Error(`mundo_overview: ${oe.message}`);
  log(`Producción: ${await count('artists')} artistas (${ov.total} activos en ${ov.countries.length} países), ${await count('artist_links')} enlaces, ${await count('artist_snapshots')} instantáneas.`);
  log(n?'Listo.':'No había nada que publicar.');
}catch(e){console.error('FALLÓ la publicación:',e.message);process.exitCode=1;}
finally{await db.end();}
