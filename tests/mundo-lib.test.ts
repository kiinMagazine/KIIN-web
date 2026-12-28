import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
// @ts-expect-error módulo .mjs sin tipos
import {classifyUrl,wikidataToUrl,parseMbDate,makeGenreMapper,percentile,selectCountry,growthOf,growthScores} from '../scripts/mundo/lib.mjs';
// @ts-expect-error módulo .mjs sin tipos
import {assertLocal,isLocalUrl} from '../scripts/mundo/candado.mjs';
import * as L from '../src/lib/mundo/local';

describe('enlaces: clasificación por dominio',()=>{
  it('Spotify: solo perfiles de artista, normalizados',()=>{
    expect(classifyUrl('https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb?si=x')).toEqual({platform:'spotify',url:'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb'});
    expect(classifyUrl('https://open.spotify.com/intl-es/artist/4Z8W4fKeB5YxbusRsdQVPb')?.platform).toBe('spotify');
    expect(classifyUrl('https://open.spotify.com/track/4Z8W4fKeB5YxbusRsdQVPb')).toBeNull();
    expect(classifyUrl('https://open.spotify.com.evil.com/artist/4Z8W4fKeB5YxbusRsdQVPb')).toBeNull();
  });
  it('YouTube: canal, @usuario, /c/ y /user/; rechaza videos y búsquedas',()=>{
    expect(classifyUrl('http://www.youtube.com/channel/UCq19-LqvG35A-30oyAiPiqA')?.url).toBe('https://www.youtube.com/channel/UCq19-LqvG35A-30oyAiPiqA');
    expect(classifyUrl('https://music.youtube.com/channel/UCq19-LqvG35A-30oyAiPiqA')?.platform).toBe('youtube');
    expect(classifyUrl('https://www.youtube.com/@radiohead')?.url).toBe('https://www.youtube.com/@radiohead');
    expect(classifyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(classifyUrl('https://www.youtube.com/results?search_query=x')).toBeNull();
  });
  it('TikTok, Bandcamp, SoundCloud y Apple Music',()=>{
    expect(classifyUrl('https://www.tiktok.com/@scout2015')?.url).toBe('https://www.tiktok.com/@scout2015');
    expect(classifyUrl('https://www.tiktok.com/@scout2015/video/123')).toBeNull();
    expect(classifyUrl('https://www.tiktok.com/search?q=x')).toBeNull();
    expect(classifyUrl('https://kurayamisaka.bandcamp.com/album/x')?.url).toBe('https://kurayamisaka.bandcamp.com/');
    expect(classifyUrl('https://daily.bandcamp.com/')).toBeNull();
    expect(classifyUrl('https://soundcloud.com/artista')?.url).toBe('https://soundcloud.com/artista');
    expect(classifyUrl('https://soundcloud.com/artista/cancion')).toBeNull();
    expect(classifyUrl('https://music.apple.com/mx/artist/nombre/1234567')?.url).toBe('https://music.apple.com/mx/artist/1234567');
    expect(classifyUrl('https://itunes.apple.com/us/artist/id1234567')?.platform).toBe('apple_music');
  });
  it('rechaza credenciales, otros protocolos y dominios desconocidos',()=>{
    expect(classifyUrl('https://user:pass@open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb')).toBeNull();
    expect(classifyUrl('javascript:alert(1)')).toBeNull();
    expect(classifyUrl('https://www.facebook.com/artista')).toBeNull();
  });
  it('Wikidata: P1902, P2397 y P7085',()=>{
    expect(wikidataToUrl('P1902','4Z8W4fKeB5YxbusRsdQVPb')?.url).toBe('https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb');
    expect(wikidataToUrl('P2397','UCq19-LqvG35A-30oyAiPiqA')?.platform).toBe('youtube');
    expect(wikidataToUrl('P7085','artista.mx')?.url).toBe('https://www.tiktok.com/@artista.mx');
    expect(wikidataToUrl('P7085','no válido')).toBeNull();
  });
});

describe('fechas y géneros',()=>{
  it('fechas de MusicBrainz con su precisión',()=>{
    expect(parseMbDate('2024')).toEqual({date:'2024-01-01',prec:1});
    expect(parseMbDate('2024-05')).toEqual({date:'2024-05-01',prec:2});
    expect(parseMbDate('2024-02-30')).toBeNull();
    expect(parseMbDate('')).toBeNull();
  });
  it('etiquetas → géneros KIIN, por votos; sin coincidencias no inventa género',()=>{
    const map=makeGenreMapper(JSON.parse(fs.readFileSync('scripts/mundo/generos.json','utf8')));
    expect(map([{name:'shoegaze',count:3},{name:'dream pop',count:2},{name:'indie rock',count:1}])).toEqual(['shoegaze','indie']);
    expect(map([{name:'corridos tumbados',count:2}])).toEqual(['regional']);
    expect(map([{name:'melodic death metal',count:1}])).toEqual(['metal']);
    expect(map([{name:'british',count:5},{name:'female vocalist',count:2}])).toEqual([]);
    expect(map([{name:'rock',count:0}])).toEqual([]);
  });
  it('la tabla de géneros tiene unos 20 géneros con slug válido',()=>{
    const t=JSON.parse(fs.readFileSync('scripts/mundo/generos.json','utf8'));
    expect(t.genres.length).toBeGreaterThanOrEqual(18);expect(t.genres.length).toBeLessThanOrEqual(24);
    for(const g of t.genres)expect(g.slug).toMatch(/^[a-z]{2,20}$/);
  });
});

describe('selección por país',()=>{
  const today='2026-12-28';
  const mk=(n:number,first:string,last:string,pop:number|null)=>({mbid:`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`,first,last,pop});
  it('percentil ignora null (sin dato no es cero)',()=>{expect(percentile([1,2,3,4,null],.5)).toBe(2.5);expect(percentile([null],.5)).toBeNull();});
  it('base: ≤ 6 años, lanzamiento en 24 meses, popularidad en [mínimo, p75)',()=>{
    const list=[...Array.from({length:40},(_,i)=>mk(i,'2022-01-01','2026-06-01',i+1)),mk(100,'2015-01-01','2026-06-01',5),mk(101,'2023-01-01','2023-06-01',5),mk(102,'2023-01-01','2026-06-01',null)];
    const r=selectCountry(list,{today,target:5,max:300,minPop:3});
    const ids=new Set(r.picked.map((p:{mbid:string})=>p.mbid));
    expect(r.widened).toEqual([]);
    expect(ids.has(mk(100,'','',0).mbid)).toBe(false); // primer lanzamiento hace más de 6 años
    expect(ids.has(mk(101,'','',0).mbid)).toBe(false); // nada en los últimos 24 meses
    expect(ids.has(mk(102,'','',0).mbid)).toBe(false); // sin dato de popularidad
    expect(ids.has(mk(0,'','',0).mbid)).toBe(false);   // por debajo del mínimo
    expect([...ids].every(id=>{const x=list.find(l=>l.mbid===id)!;return x.pop!==null&&x.pop<r.p75;})).toBe(true);
  });
  it('si no llega a la meta amplía a 10 años y luego a p85, y lo etiqueta',()=>{
    const list=[...Array.from({length:8},(_,i)=>mk(i,'2022-01-01','2026-06-01',10+i)),...Array.from({length:30},(_,i)=>mk(50+i,'2018-01-01','2026-06-01',10+i))];
    const r=selectCountry(list,{today,target:30,max:300,minPop:3});
    expect(r.widened[0]).toBe('diez_anios');
    expect(r.picked.some((p:{rule:string})=>p.rule==='diez_anios')).toBe(true);
    expect(r.picked.filter((p:{rule:string})=>p.rule==='base').every((p:{mbid:string})=>list.find(l=>l.mbid===p.mbid)!.first>='2020-12-28')).toBe(true);
  });
  it('máximo por país',()=>{
    const list=Array.from({length:500},(_,i)=>mk(i,'2022-01-01','2026-06-01',10+i));
    expect(selectCountry(list,{today,target:30,max:300,minPop:3}).picked.length).toBe(300);
  });
});

describe('crecimiento',()=>{
  it('requiere 4 semanas de datos',()=>{
    expect(growthOf([{taken_on:'2026-12-20',listens:100},{taken_on:'2026-12-28',listens:150}],'2026-12-28')).toBeNull();
    expect(growthOf([{taken_on:'2026-11-29',listens:100},{taken_on:'2026-12-28',listens:150}],'2026-12-28')).toBeCloseTo(.5);
  });
  it('se compara contra la mediana del país',()=>{
    const s=growthScores(new Map([['a',.05],['b',.1],['c',.1],['d',.12],['e',1.2]]));
    expect(s.get('e')!.growing).toBe(true);expect(s.get('b')!.growing).toBe(false);
  });
});

describe('candado',()=>{
  it('acepta solo 127.0.0.1 o localhost en ambas URL',()=>{
    expect(isLocalUrl('http://127.0.0.1:54321')).toBe(true);
    expect(isLocalUrl('postgresql://postgres:postgres@localhost:54322/postgres')).toBe(true);
    expect(isLocalUrl('https://abc.supabase.co')).toBe(false);
    expect(()=>assertLocal({NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',MUNDO_DB_URL:'postgresql://p:x@127.0.0.1:54322/postgres'})).not.toThrow();
    expect(()=>assertLocal({NEXT_PUBLIC_SUPABASE_URL:'https://cdwohtawftaflhbsnfuh.supabase.co',MUNDO_DB_URL:'postgresql://p:x@127.0.0.1:54322/postgres'})).toThrow(/Candado/);
    expect(()=>assertLocal({NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',MUNDO_DB_URL:'postgresql://p:x@db.x.supabase.co:5432/postgres'})).toThrow(/Candado/);
    expect(()=>assertLocal({NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1.evil.com',MUNDO_DB_URL:'postgresql://p:x@127.0.0.1:54322/postgres'})).toThrow(/Candado/);
    expect(()=>assertLocal({})).toThrow(/Candado/);
  });
});

describe('historial en el navegador',()=>{
  const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
  it('marca vistos sin duplicar y vuelve a empezar por lo más antiguo',()=>{
    let s=L.markSeen(L.emptyState(),'JP',a,1);s=L.markSeen(s,'JP',b,2);s=L.markSeen(s,'JP',a,3);
    expect(s.seen.JP.map(x=>x[0])).toEqual([b,a]);expect(s.history).toHaveLength(2);
    s=L.restartCountry(s,'JP');
    expect(s.seen.JP).toEqual([]);expect(s.prefer.JP).toEqual([b,a]);expect(L.seenCountries(s)).toEqual(['JP']);
  });
  it('datos corruptos no rompen la página',()=>{
    expect(L.sanitize({seen:{JP:[['x',1]],xx:[]},genres:['rock','<script>'],likes:[a,'nope']})).toMatchObject({seen:{JP:[]},genres:['rock'],likes:[a]});
    expect(L.sanitize('basura')).toEqual(L.emptyState());
  });
});
