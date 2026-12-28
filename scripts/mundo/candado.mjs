// Candado: los scripts de /mundo solo corren contra Supabase local (127.0.0.1 o localhost).
// Revisa la URL de la API y la de la base. Si cualquiera apunta a otro host, se niega antes de conectar.
const LOCAL_HOSTS=new Set(['127.0.0.1','localhost','::1','[::1]']);

export class CandadoError extends Error{}

/** Devuelve el host de una URL http(s) o postgres(ql); null si no se puede leer. */
export function hostOf(url){
  if(!url||typeof url!=='string')return null;
  try{return new URL(url.replace(/^postgres(ql)?:/,'http:')).hostname.toLowerCase();}catch{return null;}
}

export function isLocalUrl(url){const h=hostOf(url);return h!==null&&LOCAL_HOSTS.has(h);}

/**
 * Lanza CandadoError si el entorno no es local. Exige ambas variables: sin ellas no hay forma de saber a dónde iría.
 * @param {Record<string,string|undefined>} env
 */
export function assertLocal(env=process.env){
  const api=env.NEXT_PUBLIC_SUPABASE_URL,db=env.MUNDO_DB_URL;
  if(!api||!db)throw new CandadoError('Candado: faltan NEXT_PUBLIC_SUPABASE_URL o MUNDO_DB_URL. Corre los scripts con .env.development.local (npm run mundo:…).');
  for(const [name,url] of [['NEXT_PUBLIC_SUPABASE_URL',api],['MUNDO_DB_URL',db]]){
    if(!isLocalUrl(url))throw new CandadoError(`Candado: ${name} apunta a «${hostOf(url)??'(no se pudo leer)'}», no a 127.0.0.1 ni localhost. Estos scripts solo corren contra Supabase local.`);
  }
  return {api,db};
}
