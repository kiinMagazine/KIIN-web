import Link from 'next/link';
import KiinImage from './KiinImage';
import Stars from './Stars';
import type {Review} from '@/lib/data/types';
import Music from './Music';
/** Tarjeta de reseña. Con `player`, lleva el reproductor (la reseña más reciente en la portada). */
export default function ReviewCard({review,priority=false,player=false}:{review:Review;priority?:boolean;player?:boolean}){
  return <article className="pick-card review-card"><Link href={`/resenas/${review.slug}`} aria-label={`${review.title}, reseña`}><KiinImage media={review.cover} square priority={priority}/></Link><div><p className="eyebrow">{review.kind==='album'?'Reseña de álbum':'Reseña de sencillo'}</p><h3><Link href={`/resenas/${review.slug}`}>{review.title}</Link></h3><p>{review.artist}</p><Stars value={review.stars}/>{player&&<Music spotify={review.spotify_url} youtube={review.youtube_url} title={`${review.title} · ${review.artist}`}/>}<Link className="read-more" href={`/resenas/${review.slug}`}>Leer el análisis</Link></div></article>;
}
