/** Idioma y dirección de lectura de un nombre según su escritura (para `lang`, `dir` y la fuente del original). */
export function scriptOf(name:string,country:string):{lang:string;dir:'ltr'|'rtl'}|null{
  if(/\p{Script=Hebrew}/u.test(name))return {lang:'he',dir:'rtl'};
  if(/\p{Script=Arabic}/u.test(name))return {lang:country==='IR'?'fa':'ar',dir:'rtl'};
  if(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name))return {lang:'ja',dir:'ltr'};
  if(/\p{Script=Hangul}/u.test(name))return {lang:'ko',dir:'ltr'};
  if(/\p{Script=Han}/u.test(name))return {lang:country==='JP'?'ja':country==='KR'?'ko':country==='TW'||country==='HK'?'zh-Hant':'zh-Hans',dir:'ltr'};
  if(/\p{Script=Cyrillic}/u.test(name))return {lang:({UA:'uk',BY:'be',BG:'bg',KZ:'kk',RS:'sr',MK:'mk',MN:'mn'} as Record<string,string>)[country]??'ru',dir:'ltr'};
  if(/\p{Script=Greek}/u.test(name))return {lang:'el',dir:'ltr'};
  if(/\p{Script=Thai}/u.test(name))return {lang:'th',dir:'ltr'};
  if(/\p{Script=Georgian}/u.test(name))return {lang:'ka',dir:'ltr'};
  if(/\p{Script=Armenian}/u.test(name))return {lang:'hy',dir:'ltr'};
  if(/\p{Script=Devanagari}/u.test(name))return {lang:'hi',dir:'ltr'};
  return null;
}

/** Título y original: la versión latina (si la fuente la tiene) arriba y el nombre original debajo, con su idioma. */
export function displayName(a:{name:string;name_latin?:string|null;country:string}){
  const script=scriptOf(a.name,a.country);
  const latin=script&&a.name_latin&&a.name_latin.trim()&&a.name_latin!==a.name?a.name_latin.trim():null;
  return {title:latin??a.name,original:latin?a.name:null,script};
}
