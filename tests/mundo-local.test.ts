// Integración contra Supabase LOCAL con el catálogo real. Solo corre con MUNDO_INTEGRACION=1:
//   PowerShell:  $env:MUNDO_INTEGRACION='1'; npx vitest run tests/mundo-local.test.ts
import {describe,it,expect,beforeAll} from 'vitest';
import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {assertLocal} from '../scripts/mundo/candado.mjs';

const RUN=process.env.MUNDO_INTEGRACION==='1';
type Rec={mbid?:string;name?:string;country?:string;seen?:number;total?:number;exhausted?:boolean;nearest?:{iso:string}|null;reason?:string;restarted?:boolean};

describe.skipIf(!RUN)('Mundo contra Supabase local',()=>{
  let anon:SupabaseClient,u1:SupabaseClient,u2:SupabaseClient,u1id:string,big:string,small:{iso:string;n:number};
  beforeAll(async()=>{
    process.loadEnvFile('.env.development.local');
    assertLocal();
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL!,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const mk=()=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    anon=mk();u1=mk();u2=mk();
    const s1=await u1.auth.signInWithPassword({email:process.env.MUNDO_TEST1_EMAIL!,password:process.env.MUNDO_TEST1_PASSWORD!});
    const s2=await u2.auth.signInWithPassword({email:process.env.MUNDO_TEST2_EMAIL!,password:process.env.MUNDO_TEST2_PASSWORD!});
    if(s1.error||s2.error)throw new Error('No se pudo entrar con las cuentas de prueba: corre npm run mundo:semilla');
    u1id=s1.data.user!.id;
    await u1.rpc('mundo_forget');await u2.rpc('mundo_forget');
    const {data}=await anon.rpc('mundo_overview');
    const cs=(data.countries as {iso:string;n:number}[]).sort((a,b)=>a.n-b.n);
    big=(cs.find(c=>c.iso==='JP'&&c.n>=10)??cs.at(-1)!).iso;
    small=cs.find(c=>c.n>=5)!;
  },60_000);

  it('1a. sin cuenta: 10 pedidos seguidos del mismo país dan 10 artistas distintos',async()=>{
    const seen:string[]=[];
    for(let i=0;i<10;i++){
      const {data,error}=await anon.rpc('mundo_recommend',{p_mode:i?'otro':'pais',p_country:big,p_seen:seen,p_current:seen.at(-1)??null});
      expect(error).toBeNull();seen.push((data as Rec).mbid!);
    }
    console.log(`[1a] ${big}: ${seen.length} pedidos, ${new Set(seen).size} distintos`);
    expect(new Set(seen).size).toBe(10);
  });

  it('1b. con cuenta: 10 pedidos seguidos del mismo país dan 10 artistas distintos',async()=>{
    const seen:string[]=[];
    for(let i=0;i<10;i++){
      const {data,error}=await u1.rpc('mundo_recommend',{p_mode:i?'otro':'pais',p_country:big,p_current:seen.at(-1)??null});
      expect(error).toBeNull();seen.push((data as Rec).mbid!);
      await new Promise(r=>setTimeout(r,2100)); // fuera de la ventana de doble toque (2 s)
    }
    const {data:last}=await u1.rpc('mundo_recommend',{p_mode:'otro',p_country:big,p_current:seen.at(-1)});
    console.log(`[1b] ${big}: ${new Set(seen).size} distintos; contador «Viste ${(last as Rec).seen} de ${(last as Rec).total}»`);
    expect(new Set(seen).size).toBe(10);
    expect((last as Rec).seen).toBe(11);
  },60_000);

  it('doble toque: dos pedidos simultáneos no se saltan ni repiten',async()=>{
    await new Promise(r=>setTimeout(r,2100));
    const {data:cur}=await u1.rpc('mundo_recommend',{p_mode:'pais',p_country:big});
    await new Promise(r=>setTimeout(r,2100));
    const [a,b]=await Promise.all([0,1].map(()=>u1.rpc('mundo_recommend',{p_mode:'otro',p_country:big,p_current:(cur as Rec).mbid})));
    expect((a.data as Rec).mbid).toBe((b.data as Rec).mbid);
    const same={p_mode:'otro',p_country:big,p_seen:[],p_current:null};
    const [c,d]=await Promise.all([anon.rpc('mundo_recommend',same),anon.rpc('mundo_recommend',same)]);
    expect((c.data as Rec).mbid).toBe((d.data as Rec).mbid);
    console.log(`[doble toque] con cuenta: ${(a.data as Rec).name} = ${(b.data as Rec).name}; sin cuenta: ${(c.data as Rec).name} = ${(d.data as Rec).name}`);
  },30_000);

  it('3. agotar un país pequeño muestra el aviso y no falla; volver a empezar sigue',async()=>{
    const seen:string[]=[];
    for(let i=0;i<small.n;i++){const {data}=await anon.rpc('mundo_recommend',{p_mode:'pais',p_country:small.iso,p_seen:seen});seen.push((data as Rec).mbid!);}
    expect(new Set(seen).size).toBe(small.n);
    const {data,error}=await anon.rpc('mundo_recommend',{p_mode:'pais',p_country:small.iso,p_seen:seen});
    expect(error).toBeNull();
    expect((data as Rec).exhausted).toBe(true);
    expect((data as Rec).nearest?.iso).toMatch(/^[A-Z]{2}$/);
    const {data:again}=await anon.rpc('mundo_recommend',{p_mode:'pais',p_country:small.iso,p_seen:[],p_prefer:seen});
    expect((again as Rec).mbid).toBe(seen[0]); // el que vio hace más tiempo
    console.log(`[3] ${small.iso} (${small.n}): agotado → «más cercano» ${(data as Rec).nearest?.iso}; al volver a empezar sale primero ${(again as Rec).name}`);
  },60_000);

  it('al iniciar sesión se junta el historial del navegador con el de la cuenta, sin duplicar',async()=>{
    const count=async()=>(await u1.from('mundo_views').select('artist',{count:'exact',head:true})).count!;
    const before=await count();
    const {data:own}=await u1.from('mundo_views').select('artist').limit(2);
    const {data:extra}=await anon.rpc('mundo_recommend',{p_mode:'pais',p_country:small.iso,p_seen:[]});
    const views=[...own!.map(o=>({a:o.artist,t:Date.now()-86_400_000})),{a:(extra as Rec).mbid!,t:Date.now()}];
    const r1=await u1.rpc('mundo_merge',{p_views:views,p_likes:[(extra as Rec).mbid],p_dislikes:[],p_genres:['rock']});
    const after1=await count();
    const r2=await u1.rpc('mundo_merge',{p_views:views,p_likes:[(extra as Rec).mbid],p_dislikes:[],p_genres:['rock']});
    const after2=await count();
    const {data:state}=await u1.rpc('mundo_my_state');
    console.log(`[fusión] antes ${before} · tras juntar 3 (2 repetidos) ${after1} · al repetir ${after2} · me late: ${(state as {likes:string[]}).likes.length}`);
    expect(r1.error).toBeNull();expect(r2.error).toBeNull();
    expect(after1).toBe(before+1);expect(after2).toBe(after1);
    expect((state as {genres:string[]}).genres).toContain('rock');
  });

  it('7. una cuenta no puede leer el historial ni los gustos de la otra',async()=>{
    const mine=await u1.from('mundo_views').select('artist').eq('user_id',u1id);
    const theirs=await u2.from('mundo_views').select('artist').eq('user_id',u1id);
    const theirsAll=await u2.from('mundo_views').select('user_id');
    const anonRead=await anon.from('mundo_views').select('user_id');
    const catalog=await anon.from('artists').select('mbid').limit(1);
    console.log(`[7] prueba1 ve ${mine.data?.length} filas suyas; prueba2 ve ${theirs.data?.length} de prueba1; anon: ${anonRead.error?.code??anonRead.data?.length}; catálogo directo: ${catalog.error?.code??catalog.data?.length}`);
    expect(mine.data!.length).toBeGreaterThan(0);
    expect(theirs.data).toEqual([]);
    expect((theirsAll.data??[]).every(r=>r.user_id!==u1id)).toBe(true);
    expect(anonRead.error).not.toBeNull();
    expect(catalog.error).not.toBeNull(); // el navegador no puede bajar el catálogo completo
  });
});
