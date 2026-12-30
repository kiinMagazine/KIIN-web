import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import SpotifyPlayer from './SpotifyPlayer';
import {parseSpotifyUrl} from '@/lib/embeds';

type HastNode={type:string;tagName?:string;value?:string;properties?:Record<string,unknown>;children?:HastNode[]};
/** Párrafo que solo contiene un enlace de Spotify cuyo texto es la misma dirección: se convierte en reproductor. */
function soloSpotify(node:HastNode|undefined){
  const kids=(node?.children??[]).filter(c=>!(c.type==='text'&&!c.value?.trim()));
  const a=kids.length===1&&kids[0].type==='element'&&kids[0].tagName==='a'?kids[0]:null;
  const href=typeof a?.properties?.href==='string'?a.properties.href:null;
  const text=(a?.children??[]).map(c=>c.value??'').join('').trim();
  return href&&text===href.trim()&&parseSpotifyUrl(href)?href:null;
}

export default function Markdown({text}:{text:string}){
  return <div className="prose"><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} skipHtml components={{
    img:({alt})=><span className="muted">[Imagen: {alt||'sin descripción'}]</span>,
    a:({href,children})=><a href={href} rel="noopener noreferrer">{children}</a>,
    p:({node,children})=>{const sp=soloSpotify(node as HastNode|undefined);return sp?<SpotifyPlayer url={sp} title="enlace de la publicación"/>:<p>{children}</p>;},
  }}>{text}</ReactMarkdown></div>;
}
