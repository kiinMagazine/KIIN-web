// Crea dos cuentas de prueba y publicaciones de ejemplo en Supabase LOCAL. Idempotente: si ya existen, no duplica.
// Uso: npm run mundo:semilla   (lee .env.development.local; el candado impide correrlo contra producción)
import {createClient} from '@supabase/supabase-js';
import {assertLocal,CandadoError} from './candado.mjs';

try{assertLocal();}catch(e){console.error(e instanceof CandadoError?e.message:e);process.exit(2);}
const sb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});

async function ensureUser(n){
  const email=process.env[`MUNDO_TEST${n}_EMAIL`],password=process.env[`MUNDO_TEST${n}_PASSWORD`],username=process.env[`MUNDO_TEST${n}_USERNAME`];
  if(!email||!password||!username)throw new Error(`Faltan MUNDO_TEST${n}_* en .env.development.local`);
  const {data:list,error:le}=await sb.auth.admin.listUsers({page:1,perPage:200});
  if(le)throw le;
  let user=list.users.find(u=>u.email===email);
  if(!user){
    const {data,error}=await sb.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:`Prueba ${n}`}});
    if(error)throw error;user=data.user;console.log(`Cuenta ${n} creada (${email}).`);
  }else{
    const {error}=await sb.auth.admin.updateUserById(user.id,{password,email_confirm:true});
    if(error)throw error;console.log(`Cuenta ${n} ya existía (${email}); contraseña sincronizada con .env.development.local.`);
  }
  const {error:pe}=await sb.from('readers').upsert({user_id:user.id,username,display_name:`Prueba ${n}`},{onConflict:'user_id'});
  if(pe)throw pe;
  return user;
}

const POSTS=[
  {slug:'ejemplo-local-escena',title:'Publicación de ejemplo: una escena que se arma de noche',excerpt:'Texto de prueba para el entorno local. No es una publicación real de KIIN.'},
  {slug:'ejemplo-local-semana',title:'Publicación de ejemplo: lo que sonó esta semana',excerpt:'Texto de prueba para el entorno local. No es una publicación real de KIIN.'},
  {slug:'ejemplo-local-cultura',title:'Publicación de ejemplo: cultura desde dentro',excerpt:'Texto de prueba para el entorno local. No es una publicación real de KIIN.'}
];

const u1=await ensureUser(1),u2=await ensureUser(2);
for(const p of POSTS){
  const {error}=await sb.from('posts').upsert({...p,type:'publicacion',body_md:'Contenido de ejemplo, solo para probar la página en local.',territory:'musica',pillar:'descubrir',status:'published',published_at:new Date(Date.now()-864e5).toISOString()},{onConflict:'slug',ignoreDuplicates:true});
  if(error)throw error;
}
console.log(`Publicaciones de ejemplo listas (${POSTS.length}). Cuentas: ${u1.email}, ${u2.email}. Contraseñas en .env.development.local.`);
