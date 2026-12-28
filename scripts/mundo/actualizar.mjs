// npm run mundo:actualizar — Actualiza el catálogo de /mundo desde los volcados JSON de MusicBrainz.
// - Toma el volcado más reciente (archivo LATEST), lo descarga con reanudación y verifica SHA-256.
// - Lee los .tar.xz en flujo, línea por línea, con tar (incluido en Windows 10+), sin descomprimir a disco.
// - Cada etapa guarda su resultado en .cache/mundo/<volcado>/: si se corta, continúa donde quedó.
// - La escritura a la base es UNA transacción: si algo falla o la fuente trae muchos menos datos, se cancela y queda el catálogo anterior.
// - Idempotente: correrlo dos veces seguidas no duplica nada (claves primarias + upsert).
// Opciones: --sin-enlaces (no verifica enlaces al final), --volcado=AAAAMMDD-HHMMSS
//           MUNDO_FUENTE_EXTRA=ruta.json agrega entradas a la fuente (para la prueba del artista nuevo).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {assertLocal,CandadoError} from './candado.mjs';
import {classifyUrl,wikidataToUrl,parseMbDate,makeGenreMapper,selectCountry,growthOf,growthScores,LISTEN_PLATFORMS,yearsAgo,monthsAgo} from './lib.mjs';

let env;
try{env=assertLocal();}catch(e){console.error(e instanceof CandadoError?e.message:e);process.exit(2);}

const HERE=path.dirname(fileURLToPath(import.meta.url));
const ROOT=path.resolve(HERE,'../..');
const MB_DIR=path.join(ROOT,'.cache','musicbrainz');
const BASE='https://data.metabrainz.org/pub/musicbrainz/data/json-dumps';
const UA='KIIN-mundo/0.1 (catalogo local de prueba; +https://kiinmagazine.com)';
const args=new Set(process.argv.slice(2));
const argVal=k=>process.argv.slice(2).find(a=>a.startsWith(`--${k}=`))?.split('=')[1];
const TODAY=new Date().toISOString().slice(0,10);
const GENRES=JSON.parse(fs.readFileSync(path.join(HERE,'generos.json'),'utf8'));
const META=JSON.parse(fs.readFileSync(path.join(HERE,'paises.json'),'utf8'));
const MAP_COUNTRIES=JSON.parse(fs.readFileSync(path.join(ROOT,'public','mundo','paises.json'),'utf8'));
const MIN_POP=Number(process.env.MUNDO_MIN_OYENTES??3); // mínimo de oyentes (ListenBrainz) para descartar perfiles vacíos
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
const TAR=process.platform==='win32'?path.join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe'):'tar';

// ───────────── Descarga reanudable y verificada ─────────────
async function fetchText(url,tries=4){
  for(let i=1;;i++){
    try{const r=await fetch(url,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(60_000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);return await r.text();}
    catch(e){if(i>=tries)throw new Error(`No se pudo leer ${url}: ${e.message}`);await sleep(3000*i);}
  }
}
function sha256File(file){
  return new Promise((res,rej)=>{const h=crypto.createHash('sha256');fs.createReadStream(file).on('data',d=>h.update(d)).on('end',()=>res(h.digest('hex'))).on('error',rej);});
}
async function download(dump,name,expected){
  const file=path.join(MB_DIR,dump,name),ok=file+'.ok';
  fs.mkdirSync(path.dirname(file),{recursive:true});
  // Volcado descargado a mano en .cache/musicbrainz/<archivo> (primera vez): se reutiliza si coincide la suma.
  const legacy=path.join(MB_DIR,name);
  if(!fs.existsSync(file)&&fs.existsSync(legacy)&&fs.readFileSync(path.join(MB_DIR,'DUMP'),'utf8').trim()===dump)fs.renameSync(legacy,file);
  if(fs.existsSync(ok)&&fs.readFileSync(ok,'utf8').trim()===expected)return file;
  for(let attempt=1;attempt<=6;attempt++){
    const have=fs.existsSync(file)?fs.statSync(file).size:0;
    const r=await fetch(`${BASE}/${dump}/${name}`,{headers:{'User-Agent':UA,...(have?{Range:`bytes=${have}-`}:{})}});
    if(r.status===416){break;}
    if(!r.ok&&r.status!==206)throw new Error(`Descarga de ${name}: HTTP ${r.status}`);
    const append=r.status===206;
    const total=Number(r.headers.get('content-length')??0)+(append?have:0);
    log(`Descargando ${name}${append?` (reanuda en ${(have/1e9).toFixed(2)} GB)`:''} de ${(total/1e9).toFixed(2)} GB…`);
    const out=fs.createWriteStream(file,{flags:append?'a':'w'});
    let got=append?have:0,lastLog=Date.now();
    try{
      for await(const chunk of r.body){
        if(!out.write(chunk))await new Promise(res=>out.once('drain',res));
        got+=chunk.length;
        if(Date.now()-lastLog>30_000){lastLog=Date.now();log(`  ${name}: ${(got/1e9).toFixed(2)} / ${(total/1e9).toFixed(2)} GB`);}
      }
      await new Promise(res=>out.end(res));
      break;
    }catch(e){out.destroy();log(`  corte en ${name} (${e.message}); reintento ${attempt}…`);await sleep(5000*attempt);}
  }
  log(`Verificando SHA-256 de ${name}…`);
  const got=await sha256File(file);
  if(got!==expected){fs.renameSync(file,file+'.corrupto');throw new Error(`${name}: la suma SHA-256 no coincide. Se apartó como .corrupto; vuelve a correr el comando para descargarlo de nuevo.`);}
  fs.writeFileSync(ok,expected);
  return file;
}

/** Recorre las líneas JSON de un .tar.xz en flujo. */
async function eachLine(tarFile,member,fn,{filter}={}){
  const child=spawn(TAR,['-xOJf',tarFile,member],{stdio:['ignore','pipe','pipe']});
  let err='';child.stderr.on('data',d=>{err+=d;});
  const rl=readline.createInterface({input:child.stdout,crlfDelay:Infinity});
  let n=0,parsed=0;
  for await(const line of rl){
    n++;
    if(filter&&!filter(line))continue;
    let o;try{o=JSON.parse(line);}catch{continue;}
    parsed++;fn(o);
    if(n%500_000===0)log(`  ${member}: ${n.toLocaleString('es-MX')} líneas`);
  }
  const code=await new Promise(res=>child.on('close',res));
  if(code!==0)throw new Error(`tar terminó con código ${code}: ${err.slice(0,300)}`);
  return {lines:n,parsed};
}

// ───────────── Etapas con punto de control ─────────────
function stage(dir,name){
  const file=path.join(dir,`${name}.json`);
  return {done:()=>fs.existsSync(file),load:()=>JSON.parse(fs.readFileSync(file,'utf8')),save:v=>{fs.writeFileSync(file+'.tmp',JSON.stringify(v));fs.renameSync(file+'.tmp',file);}};
}

async function stageAreas(dir,file){
  const st=stage(dir,'areas');if(st.done())return st.load();
  log('Etapa 1/6: áreas (país de ciudades y regiones)…');
  const info=new Map();
  await eachLine(file,'mbdump/area',a=>{
    const parent=(a.relations??[]).find(r=>r.type==='part of'&&r.direction==='backward'&&r['target-type']==='area')?.area?.id??null;
    const iso1=a['iso-3166-1-codes']?.[0]??null;
    const iso2=a['iso-3166-2-codes']?.[0]?.split('-')[0]??null;
    info.set(a.id,{iso:iso1??iso2,parent});
  });
  const out={};
  for(const id of info.keys()){
    let cur=id,iso=null;
    for(let i=0;i<12&&cur;i++){const x=info.get(cur);if(!x)break;if(x.iso){iso=x.iso;break;}cur=x.parent;}
    if(iso&&/^[A-Z]{2}$/.test(iso))out[id]=iso;
  }
  log(`  ${Object.keys(out).length.toLocaleString('es-MX')} áreas con país`);
  st.save(out);return out;
}

const LISTEN_HINT=/open\.spotify\.com|youtube\.com|bandcamp\.com|soundcloud\.com|music\.apple\.com|itunes\.apple\.com/;
function artistCandidate(a,areas){
  if(a.type!=='Person'&&a.type!=='Group')return null;
  if(a['life-span']?.ended)return null;
  const country=(a.country&&/^[A-Z]{2}$/.test(a.country)?a.country:null)??(a.area?areas[a.area.id]??null:null);
  if(!country)return null;
  const links={};let wikidata=null;
  for(const r of a.relations??[]){
    if(r['target-type']!=='url'||r.ended)continue;
    const url=r.url?.resource;
    if(r.type==='wikidata'){const m=/wikidata\.org\/wiki\/(Q\d+)$/.exec(url??'');if(m)wikidata=m[1];continue;}
    const c=classifyUrl(url);
    if(c&&!links[c.platform])links[c.platform]=c.url;
  }
  if(!Object.keys(links).some(p=>LISTEN_PLATFORMS.has(p)))return null;
  const tags=[...(a.genres??[]),...(a.tags??[])].map(t=>({name:t.name,count:t.count??0})).filter(t=>t.count>0);
  return {mbid:a.id,name:a.name,kind:a.type==='Person'?'person':'group',country,dis:a.disambiguation??'',links,wikidata,tags};
}

async function stageArtists(dir,file,areas){
  const st=stage(dir,'artistas');if(st.done())return st.load();
  log('Etapa 2/6: artistas (persona o grupo activo, con país y enlace para escuchar)…');
  const out=[];
  const r=await eachLine(file,'mbdump/artist',a=>{const c=artistCandidate(a,areas);if(c)out.push(c);},{filter:l=>LISTEN_HINT.test(l)});
  log(`  ${r.lines.toLocaleString('es-MX')} artistas en el volcado; ${out.length.toLocaleString('es-MX')} candidatos`);
  st.save({lines:r.lines,candidates:out});return {lines:r.lines,candidates:out};
}

const SKIP_SECONDARY=new Set(['Compilation','Interview','Audiobook','Audio drama','Spokenword']);
function addRelease(agg,ids,rg){
  if((rg['secondary-types']??[]).some(t=>SKIP_SECONDARY.has(t)))return;
  const d=parseMbDate(rg['first-release-date']);if(!d)return;
  if(d.date>TODAY)return; // anunciado pero aún no sale: no cuenta como lanzamiento
  for(const credit of rg['artist-credit']??[]){
    const id=credit.artist?.id;if(!id||!ids.has(id))continue;
    const x=agg[id]??(agg[id]={first:d.date,last:d.date,title:rg.title,prec:d.prec,kind:rg['primary-type']??null,n:0});
    x.n++;
    if(d.date<x.first)x.first=d.date;
    if(d.date>x.last||(d.date===x.last&&d.prec>x.prec)){x.last=d.date;x.title=rg.title;x.prec=d.prec;x.kind=rg['primary-type']??null;}
  }
}
async function stageReleases(dir,file,cands){
  const st=stage(dir,'lanzamientos');if(st.done())return st.load();
  log('Etapa 3/6: lanzamientos (primer y último lanzamiento de cada candidato)…');
  const ids=new Set(cands.map(c=>c.mbid)),agg={};
  const r=await eachLine(file,'mbdump/release-group',rg=>addRelease(agg,ids,rg),{filter:l=>l.includes('"first-release-date":"1')||l.includes('"first-release-date":"2')});
  log(`  ${r.lines.toLocaleString('es-MX')} grupos de lanzamientos; ${Object.keys(agg).length.toLocaleString('es-MX')} candidatos con fecha`);
  st.save({lines:r.lines,agg});return {lines:r.lines,agg};
}

// ───────────── Popularidad ─────────────
function cacheFile(dir,name){
  const file=path.join(dir,`${name}.ndjson`),m=new Map();
  if(fs.existsSync(file))for(const l of fs.readFileSync(file,'utf8').split('\n'))if(l){try{const o=JSON.parse(l);m.set(o.k,o.v);}catch{}}
  return {map:m,add(k,v){m.set(k,v);fs.appendFileSync(file,JSON.stringify({k,v})+'\n');}};
}
async function stageListenBrainz(dir,mbids){
  const cache=cacheFile(dir,'listenbrainz');
  const todo=mbids.filter(m=>!cache.map.has(m));
  log(`Etapa 4/6: popularidad en ListenBrainz (${mbids.length.toLocaleString('es-MX')} candidatos, ${todo.length.toLocaleString('es-MX')} por consultar)…`);
  for(let i=0;i<todo.length;i+=400){
    const batch=todo.slice(i,i+400);
    for(let attempt=1;;attempt++){
      try{
        const r=await fetch('https://api.listenbrainz.org/1/popularity/artist',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':UA},body:JSON.stringify({artist_mbids:batch}),signal:AbortSignal.timeout(60_000)});
        if(r.status===429){const w=Number(r.headers.get('x-ratelimit-reset-in')??5);await sleep((w+1)*1000);continue;}
        if(!r.ok)throw new Error(`HTTP ${r.status}`);
        const rows=await r.json();
        const seen=new Set();
        for(const x of rows){seen.add(x.artist_mbid);cache.add(x.artist_mbid,{l:x.total_listen_count??null,u:x.total_user_count??null});}
        for(const m of batch)if(!seen.has(m))cache.add(m,{l:null,u:null});
        const remaining=Number(r.headers.get('x-ratelimit-remaining')??10);
        await sleep(remaining<3?3000:600);
        break;
      }catch(e){if(attempt>=5)throw new Error(`ListenBrainz no responde: ${e.message}`);await sleep(4000*attempt);}
    }
    if((i/400)%20===0)log(`  ${Math.min(i+400,todo.length)} / ${todo.length}`);
  }
  return cache.map;
}

async function stageLastfm(dir,mbids){
  const key=process.env.LASTFM_API_KEY;
  if(!key){log('Etapa 5/6: Last.fm omitido (no hay LASTFM_API_KEY).');return {map:new Map(),skipped:true};}
  const cache=cacheFile(dir,'lastfm'),todo=mbids.filter(m=>!cache.map.has(m));
  log(`Etapa 5/6: Last.fm para ${todo.length} finalistas (máx. 4 por segundo)…`);
  for(const mbid of todo){
    const url=`https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&mbid=${mbid}&api_key=${encodeURIComponent(key)}&format=json`;
    try{
      const r=await fetch(url,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(20_000)});
      const j=r.ok?await r.json():null;
      // Solo se acepta si Last.fm devuelve el MISMO MBID: un resultado por nombre puede ser un homónimo.
      if(j?.artist&&j.artist.mbid===mbid)cache.add(mbid,{listeners:Number(j.artist.stats?.listeners)||null,playcount:Number(j.artist.stats?.playcount)||null,tags:(j.artist.tags?.tag??[]).map(t=>t.name)});
      else cache.add(mbid,null);
    }catch{/* error temporal: se reintenta en la próxima corrida */}
    await sleep(260);
  }
  return {map:cache.map,skipped:false};
}

async function stageWikidata(dir,qids){
  const cache=cacheFile(dir,'wikidata'),todo=[...new Set(qids)].filter(q=>!cache.map.has(q));
  log(`Etapa 6/6: Wikidata (${todo.length} fichas por consultar)…`);
  for(let i=0;i<todo.length;i+=150){
    const batch=todo.slice(i,i+150);
    const q=`SELECT ?item ?p ?v WHERE { VALUES ?item { ${batch.map(x=>'wd:'+x).join(' ')} } VALUES ?p { wdt:P1902 wdt:P2397 wdt:P7085 } ?item ?p ?v . }`;
    for(let attempt=1;;attempt++){
      try{
        const r=await fetch('https://query.wikidata.org/sparql',{method:'POST',headers:{'User-Agent':UA,'Accept':'application/sparql-results+json','Content-Type':'application/x-www-form-urlencoded'},body:'query='+encodeURIComponent(q),signal:AbortSignal.timeout(90_000)});
        if(r.status===429){await sleep(Number(r.headers.get('retry-after')??10)*1000);continue;}
        if(!r.ok)throw new Error(`HTTP ${r.status}`);
        const j=await r.json(),found={};
        for(const b of j.results.bindings){
          const qid=b.item.value.split('/').pop(),prop=b.p.value.split('/').pop();
          (found[qid]??={})[prop]??=b.v.value;
        }
        for(const x of batch)cache.add(x,found[x]??{});
        break;
      }catch(e){if(attempt>=4){log(`  Wikidata falló en un lote (${e.message}); sigue sin él.`);break;}await sleep(5000*attempt);}
    }
    await sleep(1500);
  }
  return cache.map;
}

// ───────────── Fuente extra (prueba del artista nuevo) ─────────────
function loadExtra(){
  const f=process.env.MUNDO_FUENTE_EXTRA;if(!f)return null;
  const x=JSON.parse(fs.readFileSync(f,'utf8'));
  log(`Fuente extra: ${x.artists?.length??0} artistas y ${x.releaseGroups?.length??0} lanzamientos de ${path.basename(f)}`);
  return x;
}

// ───────────── Principal ─────────────
async function main(){
  const db=new pg.Client({connectionString:env.db});
  await db.connect();
  let runId=null;
  const fail=async(status,msg,report={})=>{
    if(runId)await db.query(`update public.mundo_runs set status=$2,finished_at=now(),stage='fin',report=report||$3::jsonb where id=$1`,[runId,status,JSON.stringify({motivo:msg,...report})]);
    console.error(`\n${status==='cancelada'?'CANCELADA':'FALLÓ'}: ${msg}\nEl catálogo anterior se conserva sin cambios.`);
    await db.end();process.exit(1);
  };
  try{
    const dump=argVal('volcado')??(await fetchText(`${BASE}/LATEST`)).trim();
    if(!/^\d{8}-\d{6}$/.test(dump))throw new Error(`LATEST trae un valor inesperado: ${dump.slice(0,40)}`);
    // Corrida: reanuda una «en curso» del mismo volcado o crea una nueva (el índice único impide dos a la vez).
    const prev=await db.query(`select id,dump from public.mundo_runs where status='en_curso'`);
    if(prev.rows[0]&&prev.rows[0].dump!==dump)await db.query(`update public.mundo_runs set status='fallida',finished_at=now(),report=report||'{"motivo":"reemplazada por un volcado más reciente"}' where id=$1`,[prev.rows[0].id]);
    runId=prev.rows[0]?.dump===dump?prev.rows[0].id:(await db.query(`insert into public.mundo_runs(dump) values($1) returning id`,[dump])).rows[0].id;
    log(`Volcado ${dump} · corrida #${runId}${prev.rows[0]?.dump===dump?' (reanudada)':''}`);
    const setStage=s=>db.query(`update public.mundo_runs set stage=$2 where id=$1`,[runId,s]);

    await setStage('descarga');
    const sums=await fetchText(`${BASE}/${dump}/SHA256SUMS`);
    const sum=name=>{const m=new RegExp(`^([0-9a-f]{64}) \\*?${name.replace('.','\\.')}$`,'m').exec(sums);if(!m)throw new Error(`SHA256SUMS no trae ${name}`);return m[1];};
    const free=fs.statfsSync?fs.statfsSync(ROOT):null;
    if(free&&free.bavail*free.bsize<6e9)throw new Error(`Poco espacio libre (${(free.bavail*free.bsize/1e9).toFixed(1)} GB). Se necesitan unos 6 GB para los volcados.`);
    const files={};
    for(const n of ['area.tar.xz','artist.tar.xz','release-group.tar.xz'])files[n]=await download(dump,n,sum(n));

    const dir=path.join(ROOT,'.cache','mundo',dump);fs.mkdirSync(dir,{recursive:true});
    await setStage('areas');const areas=await stageAreas(dir,files['area.tar.xz']);
    await setStage('artistas');const {lines:artistLines,candidates}=await stageArtists(dir,files['artist.tar.xz'],areas);
    await setStage('lanzamientos');const {lines:rgLines,agg}=await stageReleases(dir,files['release-group.tar.xz'],candidates);

    const extra=loadExtra();
    if(extra){
      for(const a of extra.artists??[]){const c=artistCandidate(a,areas);if(c)candidates.push(c);}
      const ids=new Set((extra.artists??[]).map(a=>a.id));
      for(const rg of extra.releaseGroups??[])addRelease(agg,ids,rg);
    }

    // Filtro de fechas (ventana amplia de 10 años; la regla de 6 años se aplica al elegir).
    const cut10=yearsAgo(TODAY,10),cut24=monthsAgo(TODAY,24);
    const mapIso=new Set([...MAP_COUNTRIES.filter(p=>p.iso).map(p=>p.iso),...META.points.map(p=>p.iso)]);
    let offMap=0;
    const dated=candidates.filter(c=>{const r=agg[c.mbid];if(!r||r.first<cut10||r.last<cut24)return false;if(!mapIso.has(c.country)){offMap++;return false;}return true;});
    log(`Con primer lanzamiento ≤ 10 años y uno en los últimos 24 meses: ${dated.length.toLocaleString('es-MX')} (fuera del mapa: ${offMap})`);

    await setStage('popularidad');
    const lb=await stageListenBrainz(dir,dated.map(c=>c.mbid));
    if(extra?.listenbrainz)for(const [k,v] of Object.entries(extra.listenbrainz))lb.set(k,v);

    // Selección por país.
    const byCountry=new Map();
    for(const c of dated){const r=agg[c.mbid];(byCountry.get(c.country)??byCountry.set(c.country,[]).get(c.country)).push({mbid:c.mbid,first:r.first,last:r.last,pop:lb.get(c.mbid)?.u??null});}
    const targets=new Set(META.targets),picked=new Map(),ceilings=new Map(),report={paises:{},umbral_minimo:MIN_POP};
    for(const [iso,list] of byCountry){
      const target=targets.has(iso)?META.targetMin:META.otherMin;
      const sel=targets.has(iso)?selectCountry(list,{today:TODAY,target,max:META.maxPerCountry,minPop:MIN_POP})
        :(()=>{const s=selectCountry(list,{today:TODAY,target:0,max:META.maxPerCountry,minPop:MIN_POP});return s;})();
      ceilings.set(iso,sel.ceiling);
      if(targets.has(iso)||sel.picked.length>=META.otherMin)for(const p of sel.picked)picked.set(p.mbid,p.rule);
      if(targets.has(iso))report.paises[iso]={candidatos:list.length,elegidos:sel.picked.length,ampliado:sel.widened,p75:sel.p75,p85:sel.p85,meta:sel.picked.length>=target};
    }
    for(const iso of targets)if(!byCountry.has(iso))report.paises[iso]={candidatos:0,elegidos:0,ampliado:[],meta:false};
    const chosen=dated.filter(c=>picked.has(c.mbid));
    log(`Elegidos: ${chosen.length.toLocaleString('es-MX')} artistas en ${new Set(chosen.map(c=>c.country)).size} países`);

    await setStage('lastfm');
    const lf=await stageLastfm(dir,chosen.map(c=>c.mbid));
    report.lastfm=lf.skipped?'omitido: falta LASTFM_API_KEY':'ok';
    await setStage('wikidata');
    const wd=await stageWikidata(dir,chosen.map(c=>c.wikidata).filter(Boolean));

    // Géneros: etiquetas de MusicBrainz (+ Last.fm si hay clave) → géneros KIIN.
    const mapGenres=makeGenreMapper(GENRES);

    // ───── Escritura atómica ─────
    await setStage('escritura');
    const prevRun=(await db.query(`select total from public.mundo_runs where status='completa' order by id desc limit 1`)).rows[0];
    if(prevRun&&prevRun.total>0&&chosen.length<prevRun.total*0.7)return fail('cancelada',`la fuente trae muchos menos artistas de lo normal (${chosen.length} contra ${prevRun.total} de la última actualización)`);
    if(artistLines<1_000_000)return fail('cancelada',`el volcado de artistas parece incompleto (${artistLines} líneas)`);

    await db.query('begin');
    await db.query(`select pg_advisory_xact_lock(hashtext('mundo:actualizar'))`);
    // Géneros y equivalencias (tabla editable).
    for(const [i,g] of GENRES.genres.entries())await db.query(`insert into public.mundo_genres(slug,name_es,phrase_es,sort) values($1,$2,$3,$4) on conflict(slug) do update set name_es=excluded.name_es,phrase_es=excluded.phrase_es,sort=excluded.sort`,[g.slug,g.name,g.phrase,i]);
    const tagRows=new Map();for(const g of GENRES.genres)for(const t of g.tags)if(!tagRows.has(t.toLowerCase()))tagRows.set(t.toLowerCase(),g.slug);
    await db.query(`delete from public.mundo_genre_tags where not (tag = any($1::text[]))`,[[...tagRows.keys()]]);
    await db.query(`insert into public.mundo_genre_tags(tag,genre) select * from unnest($1::text[],$2::text[]) on conflict(tag) do update set genre=excluded.genre`,[[...tagRows.keys()],[...tagRows.values()]]);
    // Países.
    const cRows=[...MAP_COUNTRIES.filter(p=>p.iso).map(p=>({...p,point:false})),...META.points.map(p=>({...p,point:true}))];
    await db.query(`insert into public.mundo_countries(iso,name_es,name_en,lon,lat,is_target,as_point)
      select * from unnest($1::text[],$2::text[],$3::text[],$4::float8[],$5::float8[],$6::bool[],$7::bool[])
      on conflict(iso) do update set name_es=excluded.name_es,name_en=excluded.name_en,lon=excluded.lon,lat=excluded.lat,is_target=excluded.is_target,as_point=excluded.as_point`,
      [cRows.map(p=>p.iso),cRows.map(p=>p.es),cRows.map(p=>p.en),cRows.map(p=>p.c[0]),cRows.map(p=>p.c[1]),cRows.map(p=>targets.has(p.iso)),cRows.map(p=>p.point)]);

    // Artistas: staging + upsert en lote.
    await db.query(`create temporary table stage_artists(mbid uuid,name text,country char(2),kind text,dis text,first date,last date,title text,prec smallint,rkind text,genres text[],wikidata text,lb_l bigint,lb_u bigint,lf_l bigint,lf_p bigint,rule public.mundo_entry_rule) on commit drop`);
    const rows=chosen.map(c=>{
      const r=agg[c.mbid],p=lb.get(c.mbid)??{},l=lf.map.get(c.mbid)??null;
      const tags=[...c.tags,...(l?.tags??[]).map(n=>({name:n,count:1}))];
      return [c.mbid,c.name.slice(0,300),c.country,c.kind,c.dis.slice(0,300),r.first,r.last,(r.title||'(sin título)').slice(0,500),r.prec,r.kind,`{${mapGenres(tags).join(',')}}`,c.wikidata,p.l??null,p.u??null,l?.listeners??null,l?.playcount??null,picked.get(c.mbid)];
    });
    for(let i=0;i<rows.length;i+=1000){
      const b=rows.slice(i,i+1000),cols=b[0].length;
      await db.query(`insert into stage_artists values ${b.map((_,j)=>`(${Array.from({length:cols},(_,k)=>`$${j*cols+k+1}`).join(',')})`).join(',')}`,b.flat());
    }
    const added=(await db.query(`select count(*)::int n from stage_artists s where not exists(select 1 from public.artists a where a.mbid=s.mbid)`)).rows[0].n;
    await db.query(`insert into public.artists as a(mbid,name,country,kind,disambiguation,first_release,last_release,last_release_title,last_release_precision,last_release_kind,genres,wikidata,lb_listens,lb_users,lf_listeners,lf_playcount,entry_rule,state,first_seen_run,last_seen_run)
      select mbid,name,country,kind,dis,first,last,title,prec,rkind,genres,wikidata,lb_l,lb_u,lf_l,lf_p,rule,'activo',$1,$1 from stage_artists
      on conflict(mbid) do update set name=excluded.name,country=excluded.country,kind=excluded.kind,disambiguation=excluded.disambiguation,first_release=excluded.first_release,
        last_release=excluded.last_release,last_release_title=excluded.last_release_title,last_release_precision=excluded.last_release_precision,last_release_kind=excluded.last_release_kind,
        genres=excluded.genres,wikidata=excluded.wikidata,lb_listens=excluded.lb_listens,lb_users=excluded.lb_users,lf_listeners=coalesce(excluded.lf_listeners,a.lf_listeners),
        lf_playcount=coalesce(excluded.lf_playcount,a.lf_playcount),entry_rule=excluded.entry_rule,last_seen_run=excluded.last_seen_run,updated_at=now(),
        state='activo',state_changed_at=case when a.state<>'activo' then now() else a.state_changed_at end`,[runId]);
    // Salidas: quien ya no está en la selección. Si superó el umbral de popularidad de su país → «Ya despegó»; si no, deja de recomendarse.
    const gone=(await db.query(`select mbid,country,state from public.artists where last_seen_run<>$1 and state='activo'`,[runId])).rows;
    let despego=0,fuera=0;
    for(const g of gone){
      const pop=lb.get(g.mbid)?.u??null,ceil=ceilings.get(g.country)?.wide??ceilings.get(g.country)?.base??null;
      const st=pop!==null&&ceil!==null&&pop>=ceil?'despego':'fuera';
      if(st==='despego')despego++;else fuera++;
      await db.query(`update public.artists set state=$2,state_changed_at=now(),lb_users=coalesce($3,lb_users),updated_at=now() where mbid=$1`,[g.mbid,st,pop]);
    }
    // Enlaces: MusicBrainz primero; Wikidata completa lo que falte. Si la URL cambia, vuelve a «sin verificar».
    const linkRows=[];
    for(const c of chosen){
      const have=new Set();
      for(const [p,u] of Object.entries(c.links)){linkRows.push([c.mbid,p,u,'musicbrainz']);have.add(p);}
      const w=c.wikidata?wd.get(c.wikidata):null;
      if(w)for(const prop of ['P1902','P2397','P7085']){const x=wikidataToUrl(prop,w[prop]);if(x&&!have.has(x.platform)){linkRows.push([c.mbid,x.platform,x.url,'wikidata']);have.add(x.platform);}}
    }
    for(let i=0;i<linkRows.length;i+=2000){
      const b=linkRows.slice(i,i+2000);
      await db.query(`insert into public.artist_links as l(artist,platform,url,source)
        select * from unnest($1::uuid[],$2::public.mundo_platform[],$3::text[],$4::public.mundo_link_source[])
        on conflict(artist,platform) do update set source=excluded.source,url=excluded.url,updated_at=now(),
          status=case when l.url<>excluded.url then 'sin_verificar' else l.status end,
          consecutive_failures=case when l.url<>excluded.url then 0 else l.consecutive_failures end,
          last_failure_on=case when l.url<>excluded.url then null else l.last_failure_on end,
          last_checked_at=case when l.url<>excluded.url then null else l.last_checked_at end`,
        [b.map(r=>r[0]),b.map(r=>r[1]),b.map(r=>r[2]),b.map(r=>r[3])]);
    }
    // Enlaces que ya no están en la fuente.
    await db.query(`delete from public.artist_links l using stage_artists s where l.artist=s.mbid and not exists(select 1 from unnest($1::uuid[],$2::text[]) x(a,p) where x.a=l.artist and x.p=l.platform::text)`,[linkRows.map(r=>r[0]),linkRows.map(r=>r[1])]);
    // Instantánea del día (una fila por artista y fecha; repetir el mismo día la actualiza).
    await db.query(`insert into public.artist_snapshots(artist,taken_on,lb_listens,lb_users,lf_listeners,lf_playcount)
      select mbid,current_date,lb_l,lb_u,lf_l,lf_p from stage_artists
      on conflict(artist,taken_on) do update set lb_listens=excluded.lb_listens,lb_users=excluded.lb_users,lf_listeners=coalesce(excluded.lf_listeners,artist_snapshots.lf_listeners),lf_playcount=coalesce(excluded.lf_playcount,artist_snapshots.lf_playcount)`);
    // Crecimiento contra la mediana del país (solo con 4 semanas de datos).
    const snaps=(await db.query(`select s.artist,s.taken_on::text,s.lb_listens,a.country from public.artist_snapshots s join public.artists a on a.mbid=s.artist where a.state='activo' and s.taken_on>=current_date-70`)).rows;
    const per=new Map();for(const s of snaps)(per.get(s.artist)??per.set(s.artist,{country:s.country,s:[]}).get(s.artist)).s.push({taken_on:s.taken_on,listens:s.lb_listens===null?null:Number(s.lb_listens)});
    const byC=new Map();for(const [id,x] of per){const g=growthOf(x.s,TODAY);(byC.get(x.country)??byC.set(x.country,new Map()).get(x.country)).set(id,g);}
    await db.query(`update public.artists set growth_score=null,growing=false where state='activo'`);
    let withGrowth=0;
    for(const m of byC.values())for(const [id,v] of growthScores(m)){withGrowth++;await db.query(`update public.artists set growth_score=$2,growing=$3 where mbid=$1`,[id,v.score,v.growing]);}

    const total=(await db.query(`select count(*)::int n from public.artists where state='activo'`)).rows[0].n;
    Object.assign(report,{volcado:dump,lineas_artistas:artistLines,lineas_lanzamientos:rgLines,candidatos:candidates.length,con_fechas:dated.length,fuera_del_mapa:offMap,elegidos:chosen.length,nuevos:added,ya_despegaron:despego,salieron:fuera,con_crecimiento:withGrowth});
    await db.query(`update public.mundo_runs set status='completa',stage='fin',finished_at=now(),added=$2,total=$3,report=$4 where id=$1`,[runId,added,total,JSON.stringify(report)]);
    await db.query('commit');
    log(`Listo. Activos: ${total.toLocaleString('es-MX')} · nuevos: ${added} · ya despegaron: ${despego} · salieron: ${fuera} · con crecimiento: ${withGrowth}`);
    if(lf.skipped)log('AVISO: Last.fm no se usó porque falta LASTFM_API_KEY.');
    const short=Object.entries(report.paises).filter(([,x])=>!x.meta).map(([k,x])=>`${k} (${x.elegidos})`);
    if(short.length)log(`Países con meta sin cumplir: ${short.join(', ')}`);
    await db.end();
    if(!args.has('--sin-enlaces')){
      log('Verificando enlaces (puede tardar; se puede cortar y reanudar con npm run mundo:enlaces)…');
      const child=spawn(process.execPath,[path.join(HERE,'verificar-enlaces.mjs')],{stdio:'inherit',env:process.env});
      await new Promise(res=>child.on('close',res));
    }
  }catch(e){
    try{await db.query('rollback');}catch{}
    return fail('fallida',e.message);
  }
}
main();
