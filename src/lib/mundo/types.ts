/** Tipos compartidos de /mundo (respuestas de las funciones mundo_* de la base). */
export type Platform='spotify'|'youtube'|'tiktok'|'bandcamp'|'soundcloud'|'apple_music';
export type ArtistLink={platform:Platform;url:string;verified:boolean};
export type Card={
  mbid:string;name:string;name_latin?:string|null;country:string;country_es:string;label:string;state:'activo'|'despego'|'fuera';disambiguation:string|null;
  genres:{slug:string;name:string}[];
  last_release:{title:string;kind:string|null;date:string;date_text:string};
  links:ArtistLink[];
  sources:{musicbrainz:string;wikidata:string|null;listenbrainz:boolean;lastfm:boolean};
  reason:string;mode:string;explore?:boolean;seen:number;total:number;surprise_n?:number;restarted?:boolean;repeat?:boolean;
  similar?:{mbid:string;name:string;country:string;country_es:string}[]|null;
};
export type Exhausted={exhausted:true;country?:string;country_es?:string;total?:number;seen?:number;nearest?:{iso:string;es:string}|null;mode?:string};
export type Recommendation=Card|Exhausted;
export type Overview={countries:{iso:string;n:number}[];points:{iso:string;es:string;en:string;c:[number,number]}[];total:number;
  last_update:{at:string;added:number;total:number;dump:string}|null};
export type Genre={slug:string;name:string};
export type SearchResult={countries:{iso:string;es:string;n:number}[];artists:{mbid:string;name:string;country:string;country_es:string;state:string}[];genres:{slug:string;name:string;n:number}[]};
export type MapEntry={iso:string;es:string;total:number;artists:{mbid:string;name:string;name_latin?:string|null;label:string;links:ArtistLink[]}[]};
export const isExhausted=(r:Recommendation):r is Exhausted=>'exhausted' in r&&r.exhausted===true;
