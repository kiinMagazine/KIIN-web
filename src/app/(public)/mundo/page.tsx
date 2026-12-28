import type {Metadata} from 'next';
import MundoApp from '@/components/mundo/MundoApp';
import {publicClient} from '@/lib/supabase/public';
import {isDemo} from '@/lib/supabase/config';
import type {Genre,Overview} from '@/lib/mundo/types';
import './mundo.css';

export const revalidate=300;
export const metadata:Metadata={
  title:'Recomendación mundial',
  description:'Gira el globo, toca un país y descubre artistas emergentes de todo el mundo, con enlaces a Spotify, YouTube y TikTok.',
  alternates:{canonical:'/mundo'},
};

async function load():Promise<{overview:Overview;genres:Genre[]}|null>{
  if(isDemo())return null;
  const sb=publicClient();
  const [o,g]=await Promise.all([sb.rpc('mundo_overview'),sb.rpc('mundo_genre_list')]);
  if(o.error||g.error){console.error('[mundo] resumen',o.error?.code??g.error?.code);return null;}
  return {overview:o.data as Overview,genres:(g.data??[]) as Genre[]};
}

export default async function MundoPage(){
  const data=await load();
  if(!data)return <section className="wrap section"><h1>Recomendación mundial</h1><p>La sección Mundo no está disponible en este momento. Vuelve a intentarlo en un rato.</p></section>;
  return <MundoApp overview={data.overview} genres={data.genres}/>;
}
