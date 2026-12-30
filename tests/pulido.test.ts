import {describe,expect,it} from 'vitest';
import {pickLatin,needsLatin,isLatinText} from '../scripts/mundo/nombres-latinos.mjs';
import {scriptOf,displayName} from '@/lib/mundo/script';
import {hangs} from '@/lib/format';
import {parseSpotifyUrl} from '@/lib/embeds';

describe('nombre en alfabeto latino (solo de las fuentes)',()=>{
  it('detecta nombres en otra escritura',()=>{
    expect(needsLatin('吉凶わからず、')).toBe(true);expect(needsLatin('Бензин')).toBe(true);expect(needsLatin('Bnoth Hoshekh')).toBe(false);
    expect(isLatinText('Café Tacvba')).toBe(true);expect(isLatinText('123')).toBe(false);
  });
  it('prefiere un alias principal en alfabeto latino y nunca el nombre legal',()=>{
    const mb={name:'ヨルシカ','sort-name':'ヨルシカ',type:'Group',aliases:[{name:'Juan Pérez',type:'Legal name',primary:true,locale:'es'},{name:'Yorushika',type:'Artist name',primary:true,locale:'ja-Latn'},{name:'Yorusika',type:'Search hint',primary:false}]};
    expect(pickLatin(mb)).toEqual({name:'Yorushika',source:'musicbrainz'});
  });
  it('usa el nombre de orden latino y deshace «Apellido, Nombre» solo en personas',()=>{
    expect(pickLatin({name:'宇多田ヒカル','sort-name':'Utada, Hikaru',type:'Person',aliases:[]})).toEqual({name:'Hikaru Utada',source:'musicbrainz'});
    expect(pickLatin({name:'Кино','sort-name':'Kino',type:'Group',aliases:[]})).toEqual({name:'Kino',source:'musicbrainz'});
  });
  it('si MusicBrainz no tiene, toma Spotify; si nadie tiene, no inventa',()=>{
    expect(pickLatin({name:'سما','sort-name':'سما',aliases:[]},{spotifyName:'Sama'})).toEqual({name:'Sama',source:'spotify'});
    expect(pickLatin({name:'سما','sort-name':'سما',aliases:[]},{spotifyName:'سما'})).toBeNull();
  });
});

describe('idioma y dirección del original',()=>{
  it('reconoce escrituras y dirección de lectura',()=>{
    expect(scriptOf('בנות חשך','PS')).toEqual({lang:'he',dir:'rtl'});
    expect(scriptOf('吉凶わからず','JP')?.lang).toBe('ja');
    expect(scriptOf('방탄','KR')?.lang).toBe('ko');
    expect(scriptOf('Бумбокс','UA')?.lang).toBe('uk');
    expect(scriptOf('Julmud','PS')).toBeNull();
  });
  it('título latino con el original debajo, o el original si no hay versión latina',()=>{
    expect(displayName({name:'吉凶わからず、',name_latin:'Yoshiashi Wakarazu',country:'JP'})).toMatchObject({title:'Yoshiashi Wakarazu',original:'吉凶わからず、'});
    expect(displayName({name:'吉凶わからず、',name_latin:null,country:'JP'})).toMatchObject({title:'吉凶わからず、',original:null});
    expect(displayName({name:'DEATHMASK',name_latin:'Otro',country:'MX'})).toMatchObject({title:'DEATHMASK',original:null});
  });
});

describe('detalles del sistema',()=>{
  it('cuelga la puntuación inicial',()=>{expect(hangs('«La escena»')).toBe(true);expect(hangs('¿Qué hay detrás?')).toBe(true);expect(hangs('Reseñas')).toBe(false);});
  it('el reproductor limpia los parámetros de rastreo y solo acepta open.spotify.com',()=>{
    expect(parseSpotifyUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc123&utm_source=x')?.url).toBe('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
    expect(parseSpotifyUrl('https://open.spotify.com.evil.com/track/4uLU6hMCjMI75M1A2tKUQC')).toBeNull();
    expect(parseSpotifyUrl('https://open.spotify.com/episode/4uLU6hMCjMI75M1A2tKUQC')).toBeNull();
  });
});
