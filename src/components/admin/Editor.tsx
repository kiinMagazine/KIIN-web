'use client';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {useActionLock} from '@/lib/use-action-lock';
import type {Post,Pick,Media} from '@/lib/data/types';
import {postSchema,pickSchema,territories,territoryNames,pillars} from '@/lib/validators';
import {slugify} from '@/lib/slugify';
import {isoWeek,pickSlug,localDateTime,mexicoToIso} from '@/lib/week';
import {score,scoreFields,scoreNames} from '@/lib/score';
import {parseSpotifyUrl,parseYoutubeUrl} from '@/lib/embeds';
import {savePost,savePick,type ActionResult} from '@/app/admin/actions';
import Markdown from '@/components/Markdown';
import Music from '@/components/Music';
import KiinImage from '@/components/KiinImage';
import MediaUploader from './MediaUploader';
import StarInput from './StarInput';
import brand from '@/content/brand.json';
export default function Editor({kind,item,media,demo,initialKind='contenido'}:{kind:'post'|'pick';item?:Post|Pick;media:Media[];demo:boolean;initialKind?:'contenido'|'review'}){
 const isPick=kind==='pick',post=item as Post|undefined,pick=item as Pick|undefined,week=isoWeek();
 const [form,setForm]=useState<Record<string,string|number|boolean|null>>({title:item?.title??'',slug:item?.slug??'',type:post?.type??'articulo',territory:post?.territory??'musica',pillar:post?.pillar??'descubrir',excerpt:post?.excerpt??'',body_md:post?.body_md??'',cover_media_id:item?.cover_media_id??'',spotify_url:item?.spotify_url??'',youtube_url:item?.youtube_url??'',status:item?.status??'draft',published_at:localDateTime(item?.published_at?new Date(item.published_at):new Date()),featured:post?.featured??false,credit:post?.credit??'',kind:pick?.kind??'cancion',week_start:pick?.week_start??week.week_start,artist:pick?.artist??post?.artist??'',note_md:pick?.note_md??'',postKind:post?.kind??initialKind,subject:post?.review?.subject??'album',sources_md:post?.review?.sources_md??'',my_stars:0,submit:false,...Object.fromEntries(scoreFields.map(k=>[k,post?.[k]??'']))});
 const [result,setResult]=useState<ActionResult|null>(null),[upload,setUpload]=useState(false),[isDirty,setIsDirty]=useState(false);const lock=useActionLock(),{busy,ready}=lock;const dirty=useRef(false),slugTouched=useRef(!!item),router=useRouter();
 useEffect(()=>{function before(e:BeforeUnloadEvent){if(dirty.current){e.preventDefault();e.returnValue='';}}function click(e:MouseEvent){const anchor=(e.target as Element).closest('a');if(dirty.current&&anchor&&anchor.target!=='_blank'&&!window.confirm('Hay cambios sin guardar. ¿Salir del editor?')){e.preventDefault();e.stopPropagation();}}window.addEventListener('beforeunload',before);document.addEventListener('click',click,true);return()=>{window.removeEventListener('beforeunload',before);document.removeEventListener('click',click,true);};},[]);
 function set(name:string,value:string|boolean){dirty.current=true;setIsDirty(true);setForm(f=>({...f,[name]:value,...(name==='title'&&!slugTouched.current&&!isPick?{slug:slugify(String(value))}:{})}));}
 function field(name:string,label:string,options:{type?:string;max?:number;required?:boolean}={}){return <label key={name}>{label}<input name={name} value={String(form[name]??'')} type={options.type||'text'} maxLength={options.max} required={options.required} min={options.type==='datetime-local'?'2023-01-01T00:00':undefined} aria-invalid={!!result?.errors?.[name]} aria-describedby={result?.errors?.[name]?`err-${name}`:undefined} onChange={e=>{if(name==='slug')slugTouched.current=true;set(name,e.target.value);}}/>{result?.errors?.[name]&&<span id={`err-${name}`} className="field-error">{result.errors[name]}</span>}</label>;}
 function select(name:string,label:string,options:readonly string[],names?:Record<string,string>){return <label>{label}<select value={String(form[name]??'')} onChange={e=>set(name,e.target.value)}>{options.map(o=><option key={o} value={o}>{names?.[o]||o}</option>)}</select></label>;}
 const scoreValues=scoreFields.map(k=>Number(form[k])||0),scored=score(scoreValues),cover=media.find(m=>m.id===form.cover_media_id)??null;
 const isReview=!isPick&&form.postKind==='review',reviewState=post?.review?.state??'draft';
 const s=String(form.spotify_url||''),y=String(form.youtube_url||''),badSpotify=!!s&&!parseSpotifyUrl(s),badYoutube=!!y&&!parseYoutubeUrl(y);
 function submit(e:React.FormEvent|null,override:{status?:string;submit?:boolean}={}){e?.preventDefault();void lock.run(async()=>{try{const date=form.published_at?mexicoToIso(String(form.published_at)):null;const {postKind,subject,sources_md,my_stars,submit:sendToVote,...rest}=form;if(override.status)rest.status=override.status;const submit=override.submit??sendToVote;const payload={...rest,...(isPick?{}:{kind:postKind,review:isReview?{subject,sources_md:String(sources_md),my_stars:Number(my_stars)||null,submit:!!submit}:null}),published_at:date,cover_media_id:form.cover_media_id||null,spotify_url:s||null,youtube_url:y||null,...Object.fromEntries(scoreFields.map(k=>[k,form[k]?Number(form[k]):null]))};if(isPick){const w=isoWeek(String(form.week_start));Object.assign(payload,{year:w.year,iso_week:w.week,week_start:w.week_start,slug:pickSlug(String(form.kind),w.year,w.week)});}const parsed=(isPick?pickSchema:postSchema).safeParse(payload);if(!parsed.success){setResult({ok:false,message:'Revisa los campos señalados.',errors:Object.fromEntries(parsed.error.issues.map(i=>[String(i.path[0]),i.message]))});return false;}const r=isPick?await savePick(item?.id??null,parsed.data):await savePost(item?.id??null,parsed.data);setResult(r);if(r.ok){dirty.current=false;setIsDirty(false);router.replace(`/admin/${isPick?'semana':isReview?'resenas':'posts'}/${r.id}`);router.refresh();return true;}}catch{setResult({ok:false,message:'No se pudo guardar. Revisa la fecha y tu conexión.'});}return false;},navigating=>navigating);}
 const scheduled=!!form.published_at&&new Date(mexicoToIso(String(form.published_at))||0).getTime()>Date.now();
 const spotifyHelp=spotifyProblem(s);
 const saveLabel=busy?'Guardando…':isDirty?'Cambios sin guardar':result?.ok?'Guardado':item?'Sin cambios':'Nuevo, sin guardar';
 const blocked=demo||!ready||busy||badSpotify||badYoutube;
 return <><form method="post" onSubmit={e=>submit(e)} className="editor" aria-describedby="estado-guardado">
  {/* Barra de acciones siempre visible */}
  <div className="editor-bar" role="toolbar" aria-label="Acciones del editor">
   <p id="estado-guardado" className={`save-state${isDirty?' dirty':''}`} role="status">{saveLabel}</p>
   <div className="editor-bar-actions">
    <button type="button" onClick={()=>document.getElementById('vista-previa')?.scrollIntoView({behavior:'smooth',block:'start'})}>Vista previa</button>
    {isReview?<>
      <button type="button" disabled={blocked} aria-busy={busy||undefined} onClick={()=>submit(null,{status:'draft',submit:false})}>Guardar borrador</button>
      {reviewState==='draft'&&<button type="button" className="primary" disabled={blocked} aria-busy={busy||undefined} onClick={()=>submit(null,{status:'draft',submit:true})}>Enviar a votación</button>}
      {reviewState!=='draft'&&<button type="submit" className="primary" disabled={blocked} aria-busy={busy||undefined}>Guardar cambios</button>}
    </>:<>
      <button type="button" disabled={blocked} aria-busy={busy||undefined} onClick={()=>submit(null,{status:'draft'})}>Guardar borrador</button>
      <button type="button" className="primary" disabled={blocked} aria-busy={busy||undefined} onClick={()=>submit(null,{status:'published'})}>{scheduled?'Programar':'Publicar'}</button>
    </>}
   </div>
  </div>
  {result&&!result.ok&&<div className="notice-error" role="alert"><p>{result.message}</p>{result.errors&&<ul>{Object.entries(result.errors).map(([key,value])=><li key={key}>{value}</li>)}</ul>}</div>}

  {/* 1. Contenido */}
  <section className="editor-section" aria-labelledby="ed-contenido"><h2 id="ed-contenido">Contenido</h2>
   {!isPick&&<fieldset className="kind-picker"><legend>Tipo de publicación</legend>{(['contenido','review'] as const).map(k=><label key={k} className={form.postKind===k?'on':''}><input type="radio" name="postKind" value={k} checked={form.postKind===k} disabled={!!item} onChange={()=>set('postKind',k)}/><strong>{k==='contenido'?'Contenido':'Reseña de álbum o sencillo'}</strong><small>{k==='contenido'?'Historia, artículo o publicación de redes.':'Valoración con estrellas KIIN; se publica cuando todo el equipo la autoriza.'}</small></label>)}{item&&<small className="muted">El tipo no se puede cambiar después de crear la publicación.</small>}</fieldset>}
   <div className="form-grid">{field('title','Título',{max:120,required:true})}{isPick?field('artist','Artista',{max:120,required:true}):field('artist',isReview?'Artista':'Artista o proyecto (para buscar por nombre)',{max:120,required:isReview})}</div>
   {!isPick&&<label>Resumen (máximo 220)<textarea value={String(form.excerpt)} maxLength={220} rows={3} onChange={e=>set('excerpt',e.target.value)}/></label>}
   <label>{isPick?'Nota editorial':isReview?'Análisis (mínimo 200 caracteres para votar)':'Cuerpo'} en Markdown<textarea value={String(form[isPick?'note_md':'body_md'])} maxLength={20000} onChange={e=>set(isPick?'note_md':'body_md',e.target.value)} rows={14}/><small className="hint">Un enlace de Spotify solo en su propia línea se muestra como reproductor.</small></label>
   {!isPick&&field('credit','Crédito editorial',{max:500})}
  </section>

  {/* 2. Portada y música */}
  <section className="editor-section" aria-labelledby="ed-portada"><h2 id="ed-portada">Portada y música</h2>
   <div className="cover-pick"><label>Portada {isPick?'(1:1)':''}<select value={String(form.cover_media_id||'')} onChange={e=>set('cover_media_id',e.target.value)}><option value="">Sin portada todavía</option>{media.filter(m=>!isPick||m.width===m.height).map(m=><option key={m.id} value={m.id}>{m.alt}</option>)}</select></label>
    <button type="button" onClick={()=>setUpload(!upload)} aria-expanded={upload}>{upload?'Ocultar subida':'Subir una portada'}</button></div>
   {cover&&<figure className="cover-preview"><KiinImage media={cover} square={isPick}/><figcaption className="hint">{cover.credit}</figcaption></figure>}
   {upload&&<div className="editor-upload"><MediaUploader demo={demo} onDone={id=>{set('cover_media_id',id);setUpload(false);}}/></div>}
   <label>Enlace de Spotify<input type="url" value={s} maxLength={300} aria-invalid={badSpotify} aria-describedby="spotify-help" placeholder="https://open.spotify.com/album/…" onChange={e=>set('spotify_url',e.target.value)}/><span id="spotify-help" className={badSpotify?'field-error':'hint'}>{badSpotify?spotifyHelp:result?.errors?.spotify_url??'Artista, álbum, canción o lista. Se guarda sin los parámetros de rastreo.'}</span></label>
   <label>Enlace de YouTube<input type="url" value={y} maxLength={300} aria-invalid={badYoutube} aria-describedby="youtube-error" onChange={e=>set('youtube_url',e.target.value)}/>{(badYoutube||result?.errors?.youtube_url)&&<span id="youtube-error" className="field-error">{badYoutube?'Usa un enlace de youtube.com o youtu.be con el código del video o de la lista.':result?.errors?.youtube_url}</span>}</label>
   {(s&&!badSpotify||y&&!badYoutube)&&<Music spotify={badSpotify?null:s||null} youtube={badYoutube?null:y||null} title={String(form.title)||'Vista previa'}/>}
  </section>

  {/* 3. Publicación */}
  <section className="editor-section" aria-labelledby="ed-publicacion"><h2 id="ed-publicacion">Publicación</h2>
   <div className="form-grid">
    {isPick?<>{select('kind','Tipo de selección',['cancion','album'],{cancion:'Canción',album:'Álbum'})}{field('week_start','Semana (elige una fecha; se usará el lunes)',{type:'date',required:true})}</>:<>{!isReview&&select('type','Formato',['articulo','publicacion'],{articulo:'Artículo',publicacion:'Publicación de redes'})}{isReview&&select('subject','Obra reseñada',['album','sencillo'],{album:'Álbum',sencillo:'Sencillo'})}{select('territory','Territorio',territories,territoryNames)}{select('pillar','Pilar editorial',pillars)}</>}
    {isReview?select('status','Estado',['draft','archived'],{draft:'Sin publicar',archived:'Archivada'}):select('status','Estado',['draft','published','archived'],{draft:'Borrador',published:'Publicado / programado',archived:'Archivado'})}
    {field('published_at','Fecha y hora · Ciudad de México (UTC−6)',{type:'datetime-local',required:form.status==='published'})}
   </div>
   {!isPick&&<label className="field-inline"><input type="checkbox" checked={!!form.featured} onChange={e=>set('featured',e.target.checked)}/>Destacar esta historia</label>}
   {!isPick&&<details className="advanced"><summary>Opciones avanzadas</summary>
    {field('slug','Dirección (slug)',{max:100,required:true})}
    <small className="hint">Se genera del título mientras no lo cambies. {post?.status==='published'?'Esta publicación ya está publicada: el slug no cambia solo, para no romper enlaces.':''}</small>
   </details>}
  </section>

  {/* 4. Evaluación KIIN */}
  {!isPick&&<section className="editor-section" aria-labelledby="ed-evaluacion"><h2 id="ed-evaluacion">Evaluación KIIN</h2>
   {isReview&&<div className="review-fields"><h3>Estrellas KIIN</h3><p className="muted">Tu valoración cuenta como tu voto. La calificación pública es el promedio de todo el equipo, redondeado a media estrella.</p>
    <StarInput name="my_stars" value={Number(form.my_stars)||0} onChange={n=>set('my_stars',String(n))} label={post?.review&&reviewState!=='draft'?'Actualizar mi voto (opcional)':'Mis estrellas KIIN'} error={result?.errors?.review}/>
    <label>Cómo lo escuchamos y fuentes (opcional)<textarea value={String(form.sources_md)} maxLength={5000} rows={3} onChange={e=>set('sources_md',e.target.value)}/></label>
    {reviewState!=='draft'&&<p className="notice-card" role="note">Esta reseña ya está en votación. Si cambias título, artista, resumen, análisis, obra o fuentes, la votación se reinicia y deja de estar publicada.</p>}</div>}
   <h3>Score KIIN <span className="muted">· guía interna, no se publica</span></h3><div className="score-grid">{scoreFields.map((key,i)=><label key={key}>{scoreNames[i]}<select value={String(form[key]||'')} onChange={e=>set(key,e.target.value)}><option value="">Sin evaluar</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n}</option>)}</select></label>)}</div><p>{scored.total}/25 · {scoreValues.every(Boolean)?scored.label:'Evaluación incompleta'} · Ayuda editorial; no bloquea el guardado.</p>
   <h3>Filtro Editorial KIIN</h3><div className="checklist">{brand.filter.split('\n').map((q,i)=><label className="field-inline" key={i}><input type="checkbox"/>{q.replace(/^\d+\. /,'')}</label>)}</div>
  </section>}
 </form>
 <section id="vista-previa" className="editor-preview" aria-labelledby="ed-vista"><p className="eyebrow">Vista previa · Contenido sin publicar</p><h2 id="ed-vista">{String(form.title)||'Tu historia empieza aquí'}</h2><Markdown text={String(form[isPick?'note_md':'body_md'])}/><Music spotify={badSpotify?null:s||null} youtube={badYoutube?null:y||null} title={String(form.title)||'Vista previa'}/></section></>;
}

/** Qué le falta a un enlace de Spotify para servir (o null si sirve). */
function spotifyProblem(s:string){
  if(!s||parseSpotifyUrl(s))return null;
  let u:URL;try{u=new URL(s);}catch{return 'No es un enlace completo: cópialo desde Spotify con «Compartir → Copiar enlace».';}
  if(u.protocol!=='https:')return 'El enlace debe empezar con https://';
  if(u.hostname!=='open.spotify.com')return 'El enlace debe ser de open.spotify.com (no de la app ni de otro sitio).';
  if(!/\/(track|album|playlist|artist)\//.test(u.pathname))return 'Falta el tipo: usa un enlace de artista, álbum, canción o lista.';
  return 'El código del enlace está incompleto: vuelve a copiarlo desde Spotify.';
}
