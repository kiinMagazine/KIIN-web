import Link from 'next/link';
import Wordmark from './Wordmark';
import SiteHeader from './SiteHeader';
import IntroSplash from './IntroSplash';
import {site} from '@/config/site';

/** Armazón público: barra fija, contenido y pie con el mismo contenedor. Valores, Manifiesto y Nosotros viven en el pie. */
export default function Shell({children}:{children:React.ReactNode}){
  return <>
    <IntroSplash/>
    <SiteHeader/>
    <div className="bar-space" aria-hidden="true"/>
    <main id="contenido">{children}</main>
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div><Link href="/" aria-label="KIIN, inicio"><Wordmark/></Link><p>La cultura no es noticia.</p><span className="eyebrow">Querétaro, México</span></div>
        <div><p className="eyebrow">Hay más detrás.</p><Link href="/nosotros">Nosotros</Link><Link href="/manifiesto">Manifiesto</Link><Link href="/#valores">Valores</Link><Link href="/semana">La selección semanal</Link></div>
        <div><p className="eyebrow">Sigamos explorando</p>{site.socials.map(s=><a key={s.label} href={s.url} target="_blank" rel="noopener noreferrer">{s.label} <span aria-hidden="true">↗</span><span className="sr-only"> (abre en otra pestaña)</span></a>)}<Link href="/rss">RSS</Link><Link href="/privacidad">Privacidad</Link><Link href="/terminos">Términos</Link><Link href="/cookies">Cookies</Link><Link href="/derechos-musica">Derechos</Link></div>
      </div>
      <nav className="wrap footer-sections" aria-label="Territorios"><Link href="/territorio/musica">Música</Link><Link href="/territorio/moda">Moda</Link><Link href="/territorio/deportes">Deportes</Link><Link href="/territorio/eventos">Eventos / Festivales</Link><Link href="/territorio/actualidad">Actualidad</Link></nav>
    </footer>
  </>;
}
