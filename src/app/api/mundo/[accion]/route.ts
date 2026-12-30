import {z} from 'zod';
import {sessionClient} from '@/lib/supabase/server';
import {isDemo} from '@/lib/supabase/config';
import {allow,clientIp,TOO_MANY} from '@/lib/auth/rate-limit';

/**
 * API de /mundo. La recomendación la decide la base (funciones mundo_*, security definer):
 * con sesión usa el historial de la cuenta; sin sesión, la lista que guarda el navegador.
 * El navegador nunca recibe el catálogo completo: solo conteos por país y la tarjeta en curso.
 */
export const dynamic='force-dynamic';

const uuid=z.string().uuid();
const ids=(max:number)=>z.array(uuid).max(max).default([]);
const iso=z.string().regex(/^[A-Za-z]{2}$/);
const slug=z.string().regex(/^[a-z]{2,20}$/);
const schemas={
  recomendar:z.object({mode:z.enum(['pais','otro','sorpresa','genero']),country:iso.nullish(),current:uuid.nullish(),genre:slug.nullish(),restart:z.boolean().default(false),
    seen:ids(1500),prefer:ids(1500),genres:z.array(slug).max(30).default([]),likes:ids(500),dislikes:ids(500),surprise_n:z.number().int().min(0).max(1_000_000).default(0)}),
  artista:z.object({mbid:uuid,seen:ids(1500)}),
  mapa:z.object({ids:ids(3000)}),
  reaccion:z.object({mbid:uuid,value:z.union([z.literal(-1),z.literal(0),z.literal(1)])}),
  generos:z.object({genres:z.array(slug).max(30)}),
  fusionar:z.object({views:z.array(z.object({a:uuid,t:z.number().int().min(0)})).max(3000),likes:ids(500),dislikes:ids(500),genres:z.array(slug).max(30)}),
  olvidar:z.object({}),
  reportar:z.object({mbid:uuid,note:z.string().trim().max(280).default('')}),
} as const;
type Action=keyof typeof schemas;

const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const failure=(status:number,message:string)=>json({error:message},status);

/** Mismo origen: las cookies son SameSite=Lax, y además se exige que el POST venga de esta página. */
function sameOrigin(request:Request){
  const origin=request.headers.get('origin');
  if(!origin)return true;
  try{return new URL(origin).host===new URL(request.url).host||new URL(origin).host===request.headers.get('host');}catch{return false;}
}

export async function GET(request:Request,{params}:{params:Promise<{accion:string}>}){
  const {accion}=await params;
  if(isDemo())return failure(503,'La sección Mundo necesita la base de datos.');
  const sb=await sessionClient();
  if(accion==='buscar'){
    const q=new URL(request.url).searchParams.get('q')??'';
    if(q.length>60)return failure(400,'La búsqueda es demasiado larga.');
    const {data,error}=await sb.rpc('mundo_search',{q});
    if(error){console.error('[mundo] buscar',error.code);return failure(500,'No pudimos buscar. Intenta de nuevo.');}
    return json(data);
  }
  if(accion==='estado'){
    const {data:{user}}=await sb.auth.getUser();
    if(!user)return json({logged:false});
    const {data,error}=await sb.rpc('mundo_my_state');
    if(error){console.error('[mundo] estado',error.code);return failure(500,'No pudimos leer tus gustos.');}
    return json({logged:true,...(data as object)});
  }
  return failure(404,'Acción no encontrada.');
}

export async function POST(request:Request,{params}:{params:Promise<{accion:string}>}){
  const {accion}=await params;
  if(!(accion in schemas))return failure(404,'Acción no encontrada.');
  if(!sameOrigin(request))return failure(403,'Origen no permitido.');
  if(isDemo())return failure(503,'La sección Mundo necesita la base de datos.');
  let body:unknown;
  try{body=await request.json();}catch{return failure(400,'Pedido no válido.');}
  const parsed=schemas[accion as Action].safeParse(body);
  if(!parsed.success)return failure(400,'Pedido no válido.');
  const v=parsed.data as Record<string,unknown>;
  const sb=await sessionClient();
  const needsAccount=['reaccion','generos','fusionar','olvidar'].includes(accion);
  if(needsAccount){const {data:{user}}=await sb.auth.getUser();if(!user)return failure(401,'Inicia sesión para guardar esto en tu cuenta.');}
  const call=async(fn:string,args:Record<string,unknown>)=>{
    const {data,error}=await sb.rpc(fn,args);
    if(error){console.error(`[mundo] ${fn}`,error.code,error.message.slice(0,120));return failure(error.code==='22023'?400:error.code==='42501'?401:500,error.code==='22023'?'Pedido no válido.':'Algo falló de nuestro lado. Intenta de nuevo.');}
    return json(data??null);
  };
  switch(accion as Action){
    case 'recomendar':return call('mundo_recommend',{p_mode:v.mode,p_country:v.country??null,p_current:v.current??null,p_genre:v.genre??null,p_restart:v.restart,
      p_seen:v.seen,p_prefer:v.prefer,p_genres:v.genres,p_likes:v.likes,p_dislikes:v.dislikes,p_surprise_n:v.surprise_n});
    case 'artista':return call('mundo_artist',{p_artist:v.mbid,p_seen:v.seen});
    case 'mapa':return call('mundo_my_map',{p_ids:v.ids});
    case 'reaccion':return call('mundo_react',{p_artist:v.mbid,p_value:v.value});
    case 'generos':return call('mundo_set_genres',{p_genres:v.genres});
    case 'fusionar':return call('mundo_merge',{p_views:v.views,p_likes:v.likes,p_dislikes:v.dislikes,p_genres:v.genres});
    case 'olvidar':return call('mundo_forget',{});
    case 'reportar':{
      // País incorrecto: llega al panel como aviso (uno por artista). Límite por IP para que no se use como canal de spam.
      if(!await allow('mundo_report_ip',await clientIp()))return failure(429,TOO_MANY);
      return call('mundo_report_country',{p_artist:v.mbid,p_note:v.note});
    }
  }
}
