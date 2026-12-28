// Funciones puras del catálogo de /mundo (sin red ni base). Probadas en tests/mundo-lib.test.ts.

export const PLATFORMS=['spotify','youtube','tiktok','bandcamp','soundcloud','apple_music'];
/** Plataformas que cuentan como «enlace directo para escuchar». */
export const LISTEN_PLATFORMS=new Set(['spotify','youtube','bandcamp','soundcloud','apple_music']);

/**
 * Clasifica una URL por su DOMINIO (no por el tipo de relación de MusicBrainz) y la normaliza a un perfil.
 * Solo acepta perfiles de artista: un video, una canción o una búsqueda devuelven null.
 * @returns {{platform:string,url:string}|null}
 */
export function classifyUrl(raw){
  if(typeof raw!=='string'||raw.length>400)return null;
  let u;try{u=new URL(raw.trim());}catch{return null;}
  if(u.protocol!=='https:'&&u.protocol!=='http:')return null;
  if(u.username||u.password)return null;
  const host=u.hostname.toLowerCase().replace(/^www\./,'').replace(/^m\./,'');
  const parts=u.pathname.split('/').filter(Boolean);
  if(host==='open.spotify.com'){
    const i=parts[0]?.startsWith('intl-')?1:0;
    if(parts[i]==='artist'&&/^[A-Za-z0-9]{22}$/.test(parts[i+1]??''))return {platform:'spotify',url:`https://open.spotify.com/artist/${parts[i+1]}`};
    return null;
  }
  if(host==='youtube.com'||host==='music.youtube.com'){
    if(parts[0]==='channel'&&/^UC[A-Za-z0-9_-]{22}$/.test(parts[1]??''))return {platform:'youtube',url:`https://www.youtube.com/channel/${parts[1]}`};
    if(parts.length>=1&&/^@[\p{L}\p{N}._-]{2,60}$/u.test(decodeURIComponent(parts[0])))return {platform:'youtube',url:`https://www.youtube.com/${parts[0]}`};
    if((parts[0]==='c'||parts[0]==='user')&&/^[A-Za-z0-9._-]{1,100}$/.test(parts[1]??''))return {platform:'youtube',url:`https://www.youtube.com/${parts[0]}/${parts[1]}`};
    return null;
  }
  if(host==='tiktok.com'){
    const m=/^@([A-Za-z0-9._]{2,24})$/.exec(parts[0]??'');
    return m&&parts.length===1?{platform:'tiktok',url:`https://www.tiktok.com/@${m[1]}`}:null;
  }
  if(host.endsWith('.bandcamp.com')){
    const sub=host.slice(0,-'.bandcamp.com'.length);
    if(!/^[a-z0-9-]{1,63}$/.test(sub)||['www','daily','blog','help'].includes(sub))return null;
    return {platform:'bandcamp',url:`https://${sub}.bandcamp.com/`};
  }
  if(host==='soundcloud.com'){
    if(parts.length!==1||!/^[a-z0-9_-]{2,60}$/i.test(parts[0])||['discover','search','stream','charts','you','upload','pages'].includes(parts[0].toLowerCase()))return null;
    return {platform:'soundcloud',url:`https://soundcloud.com/${parts[0]}`};
  }
  if(host==='music.apple.com'||host==='itunes.apple.com'){
    const i=parts.indexOf('artist');
    const id=(parts.at(-1)??'').replace(/^id/,'');
    if(i===-1||!/^[0-9]{3,15}$/.test(id))return null;
    const cc=/^[a-z]{2}$/.test(parts[0]??'')?parts[0]:'us';
    return {platform:'apple_music',url:`https://music.apple.com/${cc}/artist/${id}`};
  }
  return null;
}

/** Enlaces de Wikidata a URL de perfil. */
export function wikidataToUrl(prop,value){
  if(typeof value!=='string')return null;
  if(prop==='P1902'&&/^[A-Za-z0-9]{22}$/.test(value))return {platform:'spotify',url:`https://open.spotify.com/artist/${value}`};
  if(prop==='P2397'&&/^UC[A-Za-z0-9_-]{22}$/.test(value))return {platform:'youtube',url:`https://www.youtube.com/channel/${value}`};
  if(prop==='P7085'&&/^[A-Za-z0-9._]{2,24}$/.test(value))return {platform:'tiktok',url:`https://www.tiktok.com/@${value}`};
  return null;
}

/** Fecha de MusicBrainz ("2024", "2024-05", "2024-05-17") → {date:'AAAA-MM-DD', prec:1|2|3} o null. */
export function parseMbDate(s){
  if(typeof s!=='string')return null;
  const m=/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s.trim());
  if(!m)return null;
  const y=+m[1],mo=m[2]?+m[2]:1,d=m[3]?+m[3]:1;
  if(y<1900||mo<1||mo>12||d<1||d>31)return null;
  const date=new Date(Date.UTC(y,mo-1,d));
  if(date.getUTCMonth()!==mo-1)return null;
  return {date:date.toISOString().slice(0,10),prec:m[3]?3:m[2]?2:1};
}

/** Construye el clasificador de géneros a partir de generos.json. */
export function makeGenreMapper(table){
  const exact=new Map();
  for(const g of table.genres)for(const t of g.tags)if(!exact.has(t.toLowerCase()))exact.set(t.toLowerCase(),g.slug);
  const contains=table.genres.flatMap(g=>(g.contains??[]).map(k=>[k.toLowerCase(),g.slug]));
  const one=tag=>{const t=tag.toLowerCase().trim();if(exact.has(t))return exact.get(t);for(const [k,slug] of contains)if(t.includes(k))return slug;return null;};
  /**
   * @param {{name:string,count:number}[]} tags etiquetas con votos (count<=0 se ignora)
   * @returns {string[]} hasta 3 géneros KIIN, del más votado al menos
   */
  return function map(tags,max=3){
    const score=new Map();
    for(const {name,count} of tags){
      if(!name||!(count>0))continue;
      const slug=one(name);if(slug)score.set(slug,(score.get(slug)??0)+count);
    }
    return [...score].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,max).map(([s])=>s);
  };
}

/** Percentil (0–1) con interpolación lineal. Ignora null. */
export function percentile(values,p){
  const v=values.filter(x=>x!==null&&x!==undefined&&Number.isFinite(x)).sort((a,b)=>a-b);
  if(!v.length)return null;
  const i=(v.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);
  return v[lo]+(v[hi]-v[lo])*(i-lo);
}
export function median(values){return percentile(values,.5);}

export function yearsAgo(today,years){const d=new Date(today);d.setUTCFullYear(d.getUTCFullYear()-years);return d.toISOString().slice(0,10);}
export function monthsAgo(today,months){const d=new Date(today);d.setUTCMonth(d.getUTCMonth()-months);return d.toISOString().slice(0,10);}

/**
 * Elige quién entra en un país.
 * - Base: primer lanzamiento ≤ 6 años, alguno en los últimos 24 meses, popularidad en [mínimo, p75) de los candidatos del país.
 * - Si no llega a la meta: primer lanzamiento ≤ 10 años; luego percentil 85. Quien entra así es «Por descubrir».
 * - Popularidad = oyentes de ListenBrainz (null = sin dato). Sin dato no supera el mínimo: no hay evidencia de que alguien lo escuche.
 * @param {{mbid:string,first:string,last:string,pop:number|null}[]} cands candidatos del país (ya con enlace para escuchar)
 * @returns {{picked:{mbid:string,rule:'base'|'diez_anios'|'p85'}[],p75:number|null,p85:number|null,widened:string[],ceiling:{base:number|null,wide:number|null}}}
 */
export function selectCountry(cands,{today,target,max,minPop}){
  const cut6=yearsAgo(today,6),cut10=yearsAgo(today,10),cut24=monthsAgo(today,24);
  const recent=cands.filter(c=>c.last>=cut24);
  const pool6=recent.filter(c=>c.first>=cut6),pool10=recent.filter(c=>c.first>=cut10);
  const p75=percentile(pool6.map(c=>c.pop),.75),p85=percentile(pool10.map(c=>c.pop),.85);
  const p75w=percentile(pool10.map(c=>c.pop),.75);
  const ok=(c,ceil)=>c.pop!==null&&c.pop>=minPop&&(ceil===null||c.pop<ceil);
  const order=(a,b)=>b.last.localeCompare(a.last)||(b.pop??0)-(a.pop??0)||a.mbid.localeCompare(b.mbid);
  const picked=new Map(),widened=[];
  for(const c of pool6.filter(c=>ok(c,p75)).sort(order))picked.set(c.mbid,'base');
  if(picked.size<target){
    widened.push('diez_anios');
    for(const c of pool10.filter(c=>ok(c,p75w)).sort(order))if(!picked.has(c.mbid))picked.set(c.mbid,'diez_anios');
  }
  if(picked.size<target){
    widened.push('p85');
    for(const c of pool10.filter(c=>ok(c,p85)).sort(order))if(!picked.has(c.mbid))picked.set(c.mbid,'p85');
  }
  const byRule={base:0,diez_anios:1,p85:2},lookup=new Map(cands.map(c=>[c.mbid,c]));
  const list=[...picked].map(([mbid,rule])=>({mbid,rule})).sort((a,b)=>byRule[a.rule]-byRule[b.rule]||order(lookup.get(a.mbid),lookup.get(b.mbid))).slice(0,max);
  return {picked:list,p75,p85,widened,ceiling:{base:p75,wide:widened.includes('p85')?p85:widened.length?p75w:p75}};
}

/**
 * Crecimiento: los oyentes son acumulados, así que se compara el aumento relativo en 4 semanas contra la mediana del país.
 * @param {{taken_on:string,listens:number|null}[]} snaps instantáneas de un artista (cualquier orden)
 * @returns {number|null} aumento relativo en ~28 días, o null si no hay 4 semanas de datos
 */
export function growthOf(snaps,today){
  const s=snaps.filter(x=>x.listens!==null&&x.listens!==undefined).sort((a,b)=>a.taken_on.localeCompare(b.taken_on));
  if(s.length<2)return null;
  const last=s.at(-1),cut=new Date(new Date(today).getTime()-28*864e5).toISOString().slice(0,10);
  const base=[...s].reverse().find(x=>x.taken_on<=cut);
  if(!base)return null;
  return (last.listens-base.listens)/Math.max(base.listens,1);
}
/** Puntaje 0–1 (rango percentil dentro del país) y etiqueta «En crecimiento» (por encima de 1.5× la mediana y en el cuartil alto). */
export function growthScores(growthByArtist){
  const entries=[...growthByArtist].filter(([,g])=>g!==null);
  const med=median(entries.map(([,g])=>g));
  const sorted=entries.map(([,g])=>g).sort((a,b)=>a-b);
  const out=new Map();
  for(const [id,g] of entries){
    const rank=sorted.length>1?sorted.filter(x=>x<g).length/(sorted.length-1):.5;
    out.set(id,{score:Math.max(0,Math.min(1,rank)),growing:g>0&&med!==null&&g>Math.max(med*1.5,0)&&rank>=.75});
  }
  return out;
}
