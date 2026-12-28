/**
 * Historial de /mundo en el navegador (solo para quien no tiene cuenta, o hasta que inicie sesión).
 * Todo acceso a localStorage va en try/catch: si no hay almacenamiento, la página sigue funcionando sin memoria.
 */
export const LOCAL_KEY='kiin-mundo-v2';
export const MAX_SEEN=1500;
export type LocalState={
  genres:string[];
  /** Vistos por país en la vuelta actual: [mbid, epoch_ms] del más antiguo al más reciente. */
  seen:Record<string,[string,number][]>;
  /** Al volver a empezar un país, lo visto pasa aquí (del más antiguo al más reciente) para mostrar primero lo de hace más tiempo. */
  prefer:Record<string,string[]>;
  /** Historial completo (para «Tu mapa»), no se borra al volver a empezar un país. */
  history:[string,string,number][];
  likes:string[];dislikes:string[];surpriseN:number;
};
export const emptyState=():LocalState=>({genres:[],seen:{},prefer:{},history:[],likes:[],dislikes:[],surpriseN:0});

const isId=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s);
/** Valida lo leído: datos corruptos o de otra versión no rompen la página. */
export function sanitize(raw:unknown):LocalState{
  const s=emptyState();
  if(!raw||typeof raw!=='object')return s;
  const r=raw as Record<string,unknown>;
  if(Array.isArray(r.genres))s.genres=r.genres.filter(g=>typeof g==='string'&&/^[a-z]{2,20}$/.test(g)).slice(0,30);
  if(r.seen&&typeof r.seen==='object')for(const [k,v] of Object.entries(r.seen as object))if(/^[A-Z]{2}$/.test(k)&&Array.isArray(v))s.seen[k]=v.filter(x=>Array.isArray(x)&&isId(x[0])&&Number.isFinite(x[1])).map(x=>[x[0],x[1]] as [string,number]);
  if(r.prefer&&typeof r.prefer==='object')for(const [k,v] of Object.entries(r.prefer as object))if(/^[A-Z]{2}$/.test(k)&&Array.isArray(v))s.prefer[k]=v.filter(isId);
  if(Array.isArray(r.history))s.history=(r.history as unknown[][]).filter(x=>Array.isArray(x)&&isId(x[0])&&typeof x[1]==='string'&&/^[A-Z]{2}$/.test(x[1])&&Number.isFinite(x[2])).map(x=>[x[0] as string,x[1] as string,x[2] as number] as [string,string,number]).slice(-3000);
  for(const k of ['likes','dislikes'] as const)if(Array.isArray(r[k]))s[k]=(r[k] as unknown[]).filter(isId).slice(-500);
  if(Number.isInteger(r.surpriseN)&&(r.surpriseN as number)>=0)s.surpriseN=r.surpriseN as number;
  return s;
}
export function load():LocalState{try{return sanitize(JSON.parse(localStorage.getItem(LOCAL_KEY)??'null'));}catch{return emptyState();}}
export function save(s:LocalState){try{localStorage.setItem(LOCAL_KEY,JSON.stringify(s));}catch{}}

/** Todos los vistos (vuelta actual de cada país), acotados a los MAX_SEEN más recientes. */
export function allSeen(s:LocalState){
  return Object.values(s.seen).flat().sort((a,b)=>a[1]-b[1]).slice(-MAX_SEEN).map(x=>x[0]);
}
export function markSeen(s:LocalState,country:string,mbid:string,now=Date.now()):LocalState{
  const list=(s.seen[country]??[]).filter(x=>x[0]!==mbid);
  const history=s.history.filter(x=>x[0]!==mbid);
  return {...s,seen:{...s.seen,[country]:[...list,[mbid,now]]},history:[...history,[mbid,country,now] as [string,string,number]].slice(-3000)};
}
/** Volver a empezar un país: lo visto pasa a «prefer» (más antiguo primero) y la vuelta queda vacía. */
export function restartCountry(s:LocalState,country:string):LocalState{
  const old=(s.seen[country]??[]).slice().sort((a,b)=>a[1]-b[1]).map(x=>x[0]);
  return {...s,seen:{...s.seen,[country]:[]},prefer:{...s.prefer,[country]:old}};
}
export function seenCountries(s:LocalState){return [...new Set(s.history.map(x=>x[1]))];}
export function react(s:LocalState,mbid:string,value:-1|0|1):LocalState{
  const likes=s.likes.filter(x=>x!==mbid),dislikes=s.dislikes.filter(x=>x!==mbid);
  if(value===1)likes.push(mbid);if(value===-1)dislikes.push(mbid);
  return {...s,likes,dislikes};
}
