import {geoOrthographic,geoPath,geoGraticule10,geoDistance,geoContains,geoStream,geoCentroid,type GeoPermissibleObjects} from 'd3-geo';
import {feature,merge,mesh} from 'topojson-client';
import type {Topology,GeometryCollection} from 'topojson-specification';
import type {Feature,Geometry} from 'geojson';

/** País del mapa. i: índice en countries-110m (o -1 si es un punto), c: centro [lon, lat], r: radio angular (se calcula). */
export type MapCountry={i:number;iso:string;es:string;en:string;c:[number,number];r?:number;point?:boolean};

type Colors=Record<'bg'|'fg'|'firme'|'linea'|'mar'|'tierra'|'tierra2'|'naranja'|'sobre',string>;
type Anim={a:[number,number];b:[number,number];t0:number;ms:number;giro:boolean;ult:number;fin:()=>void};

/**
 * Globo en canvas 2D con d3-geo (sin Three.js). Port de la demo de KIIN: mismo aspecto y comportamiento.
 * La interfaz de React se comunica con callbacks; el globo no conoce artistas, solo países.
 */
export class Globe{
  private cx:CanvasRenderingContext2D;
  private pr=geoOrthographic().clipAngle(90).precision(.4);
  private ruta;
  private ret=geoGraticule10();
  private dedos=new Map<number,[number,number]>();
  private W=0;private H=0;private dpr=1;private zoom=1;
  private geo:null|{f:Feature<Geometry>[];todo:GeoPermissibleObjects;con:GeoPermissibleObjects;borde:GeoPermissibleObjects;vistos:GeoPermissibleObjects|null;topo:Topology;rings:[number,number][][][];meta:{c:[number,number];r:number}[];fast:{pts:Float64Array;starts:number[]}[];gs:GeometryCollection['geometries'];ids:Map<number,MapCountry>}=null;
  private sel:MapCountry|null=null;private sobre:MapCountry|null=null;
  private anim:Anim|null=null;private inercia:[number,number]|null=null;private pulso=0;private raf=0;
  private col={} as Colors;private vis=true;private antes0=0;private ritmo=16;
  private paises:MapCountry[]=[];private activos=new Set<string>();private vistos=new Set<string>();
  private ini:[number,number]|null=null;private movio=false;private vel:[number,number]=[0,0];private pell=0;
  private cleanup:(()=>void)[]=[];
  /** Cuadros por segundo medidos (para la prueba de rendimiento). */
  public frames=0;

  constructor(private cv:HTMLCanvasElement,private escena:HTMLElement,private probe:HTMLElement,private cb:{
    onPick:(p:MapCountry)=>void;onLabel:(text:string)=>void;quieto:()=>boolean;
  }){
    this.cx=cv.getContext('2d')!;
    this.ruta=geoPath(this.pr,this.cx);
    this.pr.rotate([102,-23]);
    this.bind();
  }

  // ───── Datos ─────
  load(topo:Topology,paises:MapCountry[],points:MapCountry[]){
    const o=topo.objects.countries as GeometryCollection,gs=o.geometries;
    this.paises=[...paises.filter(p=>p.iso),...points.map(p=>({...p,i:-1,point:true}))];
    const ids=new Map(paises.filter(p=>p.iso).map(p=>[p.i,p]));
    const fc=feature(topo,o) as unknown as {features:Feature<Geometry>[]};
    // Para los cuadros en movimiento: anillos de cada país, su centro y su radio angular (para descartar o dibujar sin recorte).
    const rings=fc.features.map(f=>{const g=f.geometry;return g.type==='Polygon'?g.coordinates as [number,number][][]:g.type==='MultiPolygon'?(g.coordinates as [number,number][][][]).flat():[];});
    const meta=fc.features.map((f,i)=>{const c=geoCentroid(f) as [number,number];let r=0;for(const ring of rings[i])for(const pt of ring)r=Math.max(r,geoDistance(c,pt));return {c,r:r+.01};});
    // Por punto: longitud en radianes, coseno y seno de la latitud (se reutilizan en cada cuadro).
    const rad=Math.PI/180;
    const fast=rings.map(rs=>{const n=rs.reduce((a,r)=>a+r.length,0),pts=new Float64Array(n*3),starts:number[]=[];let j=0;
      for(const ring of rs){starts.push(j/3);for(const [lon,lat] of ring){pts[j++]=lon*rad;pts[j++]=Math.cos(lat*rad);pts[j++]=Math.sin(lat*rad);}}return {pts,starts};});
    this.geo={f:fc.features,todo:merge(topo,gs.filter((_,i)=>ids.has(i)) as never),con:merge(topo,[] as never),borde:mesh(topo,o,(a,b)=>a!==b),vistos:null,topo,gs,ids,rings,meta,fast};
    for(const p of this.paises){
      if(p.point){p.r=.02;continue;}
      let m=0;const c=p.c;
      geoStream(this.geo.f[p.i],{point(x:number,y:number){m=Math.max(m,geoDistance(c,[x,y]))},lineStart(){},lineEnd(){},polygonStart(){},polygonEnd(){},sphere(){}});
      p.r=m+.02;
    }
    this.refreshSets();
  }
  setActive(isos:Iterable<string>){this.activos=new Set(isos);this.refreshSets();}
  setSeen(isos:Iterable<string>){this.vistos=new Set(isos);this.refreshSets();}
  private refreshSets(){
    if(!this.geo)return;
    const {topo,gs,ids}=this.geo;
    const act=(_:unknown,i:number)=>this.activos.has(ids.get(i)?.iso??''),vis=(_:unknown,i:number)=>this.vistos.has(ids.get(i)?.iso??'');
    // Tierra en dos grupos que no se enciman: sin artistas (todo) y con artistas (con). Cada punto se proyecta una vez.
    const noAct=(g:unknown,i:number)=>ids.has(i)&&!act(g,i);
    this.geo.todo=merge(topo,gs.filter(noAct) as never);
    this.geo.con=merge(topo,gs.filter(act) as never);
    const v=gs.filter(vis);
    this.geo.vistos=v.length?merge(topo,v as never):null;
    this.pide();
  }
  byIso(iso:string){return this.paises.find(p=>p.iso===iso)??null;}
  all(){return this.paises;}

  // ───── Dibujo ─────
  colores(){
    for(const k of ['bg','fg','firme','linea','mar','tierra','tierra2','naranja','sobre'] as const){this.probe.style.color=`var(--m-${k})`;this.col[k]=getComputedStyle(this.probe).color;}
    this.patron=null;this.pide();
  }
  private mide=()=>{const r=this.escena.getBoundingClientRect(),antes=this.W>0;this.W=r.width;this.H=r.height;this.dpr=Math.min(devicePixelRatio||1,2);this.cv.width=this.W*this.dpr;this.cv.height=this.H*this.dpr;this.escala(antes&&!this.cb.quieto());};
  /** Cambio de tamaño del bloque (p. ej. al abrir el reproductor): el globo pasa de su tamaño anterior al nuevo en 250 ms. */
  private escAnim:{a:number;b:number;ta:[number,number];tb:[number,number];t0:number}|null=null;
  /** Sin acercar, el globo y su sombra dura (8 y 9 px) caben con 24 px libres por lado; se centra contando la sombra.
   *  Al acercar crece dentro del marco (el canvas no pinta sobre el borde). */
  private escala(suave=false){
    const pad=24,sx=8,sy=9,R=Math.max(40,(Math.min(this.W-sx,this.H-sy)-2*pad)/2),r=R*this.zoom,t:[number,number]=[(this.W-sx)/2,(this.H-sy)/2];
    if(suave)this.escAnim={a:this.pr.scale(),b:r,ta:this.pr.translate() as [number,number],tb:t,t0:performance.now()};
    else{this.escAnim=null;this.pr.scale(r).translate(t);}
    this.pide();
  }
  pide=()=>{if(!this.raf&&this.vis)this.raf=requestAnimationFrame(this.cuadro);};
  private traza(o:GeoPermissibleObjects,relleno:string|CanvasPattern|null,borde?:string,g?:number){const cx=this.cur;cx.beginPath();this.ruta(o);if(relleno){cx.fillStyle=relleno;cx.fill();}if(borde){cx.strokeStyle=borde;cx.lineWidth=g??1;cx.stroke();}}
  private patron:CanvasPattern|null=null;
  private rayado(){
    if(this.patron)return this.patron;
    const p=document.createElement('canvas');p.width=p.height=8;const c=p.getContext('2d')!;c.strokeStyle=this.col.naranja;c.lineWidth=2.4;c.beginPath();
    for(const d of [-8,0,8]){c.moveTo(d-1,9);c.lineTo(d+9,-1);}c.stroke();
    return this.patron=this.cx.createPattern(p,'repeat');
  }
  private dibuja(ahora:number){
    const mueve=!!(this.anim||this.inercia||this.dedos.size||this.escAnim);this.pr.precision(mueve?0:.4);
    // En equipos lentos, mientras se mueve se omiten retícula y fronteras.
    if(mueve&&this.antes0)this.ritmo+=(Math.min(120,ahora-this.antes0)-this.ritmo)*.2;this.antes0=mueve?ahora:0;
    const ligero=mueve&&this.ritmo>24;
    this.cx.setTransform(this.dpr,0,0,this.dpr,0,0);this.cx.clearRect(0,0,this.W,this.H);
    if(ligero){
      // Equipo lento en movimiento: se dibuja a media resolución en un canvas aparte y se escala (¼ de píxeles por rellenar).
      const k=.5,w=Math.ceil(this.W*k),h=Math.ceil(this.H*k);
      if(!this.low){this.low=document.createElement('canvas');}
      if(this.low.width!==w||this.low.height!==h){this.low.width=w;this.low.height=h;}
      const lc=this.low.getContext('2d')!;lc.setTransform(k,0,0,k,0,0);lc.clearRect(0,0,this.W,this.H);
      this.pinta(lc,ahora,true);
      this.cx.imageSmoothingEnabled=true;this.cx.drawImage(this.low,0,0,this.W,this.H);
    }else this.pinta(this.cx,ahora,false);
  }
  private low:HTMLCanvasElement|null=null;
  /**
   * Tierra durante el movimiento. Países de espaldas: no se dibujan. Países completamente de frente: se proyectan punto
   * por punto sin el recorte de d3 (lo más caro por cuadro). Solo los que cruzan el horizonte pasan por el recorte.
   */
  private tierraRapida(cx:CanvasRenderingContext2D){
    const g=this.geo!,r=this.pr.rotate(),centro:[number,number]=[-r[0],-r[1]],H=Math.PI/2;
    // Ortográfica rotada con γ=0: x = tx + s·sin(λ+λ0)·cosφ ; y = ty − s·(sinφ·cosΔφ + cos(λ+λ0)·cosφ·sinΔφ).
    const rad=Math.PI/180,l0=r[0]*rad,cP=Math.cos(r[1]*rad),sP=Math.sin(r[1]*rad),[tx,ty]=this.pr.translate(),sc=this.pr.scale();
    const exact=Math.abs(r[2]??0)<1e-9;
    const paths=[new Path2D(),new Path2D(),new Path2D()];let anySeen=false;
    for(let i=0;i<g.f.length;i++){
      const iso=g.ids.get(i)?.iso;if(!iso)continue;
      const m=g.meta[i],d=geoDistance(m.c,centro);
      if(d-m.r>H)continue;
      const targets=[paths[this.activos.has(iso)?1:0]];
      if(this.vistos.has(iso)){targets.push(paths[2]);anySeen=true;}
      for(const p of targets){
        if(d+m.r<H&&exact){
          const {pts,starts}=g.fast[i],n=pts.length/3;
          for(let s=0;s<starts.length;s++){
            const a0=starts[s],a1=s+1<starts.length?starts[s+1]:n;
            for(let k=a0;k<a1;k++){
              const a=pts[k*3]+l0,cl=pts[k*3+1],sl=pts[k*3+2];
              const x=tx+sc*Math.sin(a)*cl,y=ty-sc*(sl*cP+Math.cos(a)*cl*sP);
              if(k===a0)p.moveTo(x,y);else p.lineTo(x,y);
            }
            p.closePath();
          }
        }else{this.ruta.context(p as unknown as CanvasRenderingContext2D);this.ruta(g.f[i]);}
      }
    }
    this.ruta.context(cx);
    cx.fillStyle=this.col.tierra;cx.fill(paths[0]);
    cx.fillStyle=this.col.tierra2;cx.fill(paths[1]);
    if(anySeen){cx.fillStyle=this.rayado()!;cx.fill(paths[2]);}
  }
  private cur!:CanvasRenderingContext2D;
  private pinta(cx:CanvasRenderingContext2D,ahora:number,ligero:boolean){
    this.cur=cx;this.ruta.context(cx);
    const [x,y]=this.pr.translate(),R=this.pr.scale();
    cx.beginPath();cx.arc(x+8,y+9,R,0,7);cx.fillStyle=this.col.firme;cx.fill();
    cx.beginPath();cx.arc(x,y,R,0,7);cx.fillStyle=this.col.mar;cx.fill();
    if(!this.geo)return;
    const g=this.geo;
    if(!ligero)this.traza(this.ret,null,this.col.linea,1);
    const mov=!!(this.anim||this.inercia||this.dedos.size||this.escAnim),f=g.f;
    if(mov)this.tierraRapida(cx);
    else{this.traza(g.todo,this.col.tierra);this.traza(g.con,this.col.tierra2);if(g.vistos)this.traza(g.vistos,this.rayado());}
    if(this.sobre&&this.sobre!==this.sel&&!this.sobre.point)this.traza(f[this.sobre.i],this.col.fg);
    if(this.sel&&!this.sel.point)this.traza(f[this.sel.i],this.col.naranja,this.col.sobre,1.5);
    if(!ligero)this.traza(g.borde,null,this.col.mar,.8);
    // Países pequeños: puntos tocables (solo los activos o el seleccionado).
    const r=this.pr.rotate(),centro:[number,number]=[-r[0],-r[1]];
    // Territorio elegido que mide menos de 24 px en pantalla: anillo naranja para que se vea.
    if(this.sel&&geoDistance(this.sel.c,centro)<Math.PI/2-.02){
      const q=this.pr(this.sel.c);let chico=!!this.sel.point;
      if(!chico){const b=this.ruta.bounds(f[this.sel.i]);chico=Math.max(b[1][0]-b[0][0],b[1][1]-b[0][1])<24;}
      if(q&&chico){cx.beginPath();cx.arc(q[0],q[1],18,0,7);cx.lineWidth=3;cx.strokeStyle=this.col.naranja;cx.stroke();cx.beginPath();cx.arc(q[0],q[1],21,0,7);cx.lineWidth=1.5;cx.strokeStyle=this.col.sobre;cx.stroke();}
    }
    for(const p of this.paises){
      if(!p.point||(!this.activos.has(p.iso)&&p!==this.sel))continue;
      if(geoDistance(p.c,centro)>Math.PI/2-.05)continue;
      const q=this.pr(p.c);if(!q)continue;
      const act=p===this.sel,hov=p===this.sobre;
      cx.beginPath();cx.arc(q[0],q[1],act?6.5:5,0,7);
      cx.fillStyle=act?this.col.naranja:this.vistos.has(p.iso)?this.col.naranja:hov?this.col.fg:this.col.tierra2;cx.fill();
      cx.lineWidth=2;cx.strokeStyle=act?this.col.sobre:this.col.firme;cx.stroke();
    }
    cx.beginPath();cx.arc(x,y,R,0,7);cx.strokeStyle=this.col.firme;cx.lineWidth=3;cx.stroke();
    // Pulso de ocho barras redondeadas, eco del isotipo.
    if(this.pulso&&this.sel){
      const t=(ahora-this.pulso)/760;
      if(t>=1)this.pulso=0;else{
        const c=this.pr(this.sel.c);
        if(c){const e=1-(1-t)**3;cx.globalAlpha=1-t*t;cx.strokeStyle=this.col.naranja;cx.lineCap='round';cx.lineWidth=10*(1-t*.5);
          for(let i=0;i<8;i++){const a=i*Math.PI/4,r1=20+e*46,r2=r1+(i%2?14:26);cx.beginPath();cx.moveTo(c[0]+Math.cos(a)*r1,c[1]+Math.sin(a)*r1);cx.lineTo(c[0]+Math.cos(a)*r2,c[1]+Math.sin(a)*r2);cx.stroke();}
          cx.globalAlpha=1;cx.lineCap='butt';}
      }
    }
  }
  private cuadro=(ahora:number)=>{
    this.raf=0;this.frames++;
    if(this.escAnim){
      const e=this.escAnim,t=Math.min(1,(ahora-e.t0)/250),k=1-(1-t)**3;
      this.pr.scale(e.a+(e.b-e.a)*k).translate([e.ta[0]+(e.tb[0]-e.ta[0])*k,e.ta[1]+(e.tb[1]-e.ta[1])*k]);
      if(t>=1)this.escAnim=null;
    }
    if(this.anim){
      const an=this.anim,t=Math.min(1,(ahora-an.t0)/an.ms),e=an.giro?1-(1-t)**4:t<.5?4*t**3:1-(-2*t+2)**3/2;
      this.pr.rotate([an.a[0]+(an.b[0]-an.a[0])*e,an.a[1]+(an.b[1]-an.a[1])*e]);
      if(an.giro&&t<.9&&ahora-an.ult>110){an.ult=ahora;const p=this.bajo(this.pr.translate() as [number,number]);if(p)this.cb.onLabel(p.es);}
      if(t>=1){const f=an.fin;this.anim=null;f();}
    }else if(this.inercia){
      const r=this.pr.rotate();this.pr.rotate([r[0]+this.inercia[0],this.lim(r[1]+this.inercia[1])]);
      this.inercia=this.inercia.map(v=>v*.94) as [number,number];if(Math.hypot(...this.inercia)<.04)this.inercia=null;
    }
    this.dibuja(ahora);
    if(this.anim||this.inercia||this.pulso||this.escAnim)this.pide();
  };
  private lim(v:number){return Math.max(-65,Math.min(65,v));}

  // ───── Interacción ─────
  /** País bajo un punto de la pantalla (primero descarta por distancia). */
  private bajo(pt:[number,number]){
    if(!this.geo)return null;const [x,y]=this.pr.translate();if(Math.hypot(pt[0]-x,pt[1]-y)>this.pr.scale())return null;
    const ll=this.pr.invert!(pt);if(!ll)return null;
    return this.paises.find(p=>!p.point&&geoDistance(p.c,ll)<(p.r??0)&&geoContains(this.geo!.f[p.i],ll))??null;
  }
  /** Tolerancia de 20 px para países pequeños con artistas y para los puntos. */
  private toca(pt:[number,number]){
    const p=this.bajo(pt);if(p&&this.activos.has(p.iso))return p;
    const r=this.pr.rotate(),centro:[number,number]=[-r[0],-r[1]];
    let best:[MapCountry,number]|null=null;
    for(const q of this.paises){
      if(!this.activos.has(q.iso)||geoDistance(q.c,centro)>1.5)continue;
      const s=this.pr(q.c);if(!s)continue;const d=Math.hypot(s[0]-pt[0],s[1]-pt[1]);
      if(!best||d<best[1])best=[q,d];
    }
    return best&&best[1]<20?best[0]:p;
  }
  /** Centra un país (700 ms) o gira hasta él (≈2.8 s, «Sorpréndeme»). */
  ve(p:MapCountry,giro:boolean,fin?:()=>void){
    // Solo gira: qué país queda marcado lo decide la interfaz con marca() (un solo estado para globo, etiqueta y tarjeta).
    this.inercia=null;this.pulso=0;
    const a=this.pr.rotate(),dest:[number,number]=[-p.c[0],this.lim(-p.c[1])];
    let dx=((dest[0]-a[0])%360+540)%360-180;if(giro)dx=(dx>0?dx-360:dx)-720;
    const llega=()=>{this.pr.rotate(dest);this.pulso=this.cb.quieto()?0:performance.now();this.pide();fin?.();};
    if(this.cb.quieto()){llega();return;}
    this.anim={a:[a[0],a[1]],b:[a[0]+dx,dest[1]],t0:performance.now(),ms:giro?2800:700,giro,ult:0,fin:llega};this.pide();
  }
  salta(){if(this.anim?.giro){const f=this.anim.fin;this.anim=null;f();return true;}return false;}
  girando(){return !!this.anim?.giro;}
  marca(p:MapCountry|null){this.sel=p;this.pide();}
  acerca(f:number){this.zoom=Math.max(1,Math.min(4,this.zoom*f));this.escala();}
  /** Para la prueba de rendimiento: gira sin parar durante ms. */
  giraPrueba(ms:number){const a=this.pr.rotate();this.anim={a:[a[0],a[1]],b:[a[0]-720,a[1]],t0:performance.now(),ms,giro:false,ult:0,fin:()=>{}};this.pide();}

  private loc(e:PointerEvent):[number,number]{const r=this.cv.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
  private bind(){
    const cv=this.cv,on=<K extends keyof HTMLElementEventMap>(el:HTMLElement,k:K,f:(e:HTMLElementEventMap[K])=>void)=>{el.addEventListener(k,f as EventListener);this.cleanup.push(()=>el.removeEventListener(k,f as EventListener));};
    on(cv,'pointerdown',e=>{
      if(this.salta()){this.ini=null;return;}
      this.anim=null;this.inercia=null;this.dedos.set(e.pointerId,this.loc(e));try{cv.setPointerCapture(e.pointerId);}catch{}
      this.ini=this.loc(e);this.movio=this.dedos.size>1;this.vel=[0,0];this.pell=0;cv.classList.add('agarra');
    });
    on(cv,'pointermove',e=>{
      const p=this.loc(e);
      if(!this.dedos.has(e.pointerId)){
        if(e.pointerType==='mouse'&&!this.anim){const n=this.bajo(p)??this.puntoCerca(p);if(n!==this.sobre){this.sobre=n;cv.style.cursor=n?'pointer':'';this.cb.onLabel(n?n.es:this.sel?this.sel.es:'Elige un país');this.pide();}}
        return;
      }
      const antes=this.dedos.get(e.pointerId)!;this.dedos.set(e.pointerId,p);
      if(this.dedos.size===2){const [a,b]=[...this.dedos.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(this.pell)this.acerca(d/this.pell);this.pell=d;this.movio=true;return;}
      if(!this.ini)return;if(!this.movio&&Math.hypot(p[0]-this.ini[0],p[1]-this.ini[1])<6)return;this.movio=true;
      const k=57.3/this.pr.scale(),dx=(p[0]-antes[0])*k,dy=-(p[1]-antes[1])*k,r=this.pr.rotate();this.vel=[dx,dy];this.pr.rotate([r[0]+dx,this.lim(r[1]+dy)]);this.pide();
    });
    const suelta=(e:PointerEvent,cancela=false)=>{
      if(!this.dedos.delete(e.pointerId))return;cv.classList.remove('agarra');this.pide();if(this.dedos.size)return;
      if(!this.movio&&!cancela&&this.ini){const p=this.toca(this.loc(e));this.sobre=null;if(p)this.cb.onPick(p);}
      else if(this.movio&&!cancela&&!this.cb.quieto()&&Math.hypot(...this.vel)>.3){this.inercia=this.vel.map(v=>Math.max(-9,Math.min(9,v))) as [number,number];this.pide();}
      this.ini=null;
    };
    on(cv,'pointerup',e=>suelta(e));on(cv,'pointercancel',e=>suelta(e,true));
    on(cv,'pointerleave',()=>{if(this.sobre){this.sobre=null;this.cb.onLabel(this.sel?this.sel.es:'Elige un país');this.pide();}});
    on(cv,'keydown',e=>{
      const d=({ArrowLeft:[12,0],ArrowRight:[-12,0],ArrowUp:[0,-10],ArrowDown:[0,10]} as Record<string,[number,number]>)[e.key];
      if(d){e.preventDefault();this.anim=null;const r=this.pr.rotate();this.pr.rotate([r[0]+d[0],this.lim(r[1]+d[1])]);this.pide();}
      else if(e.key==='+')this.acerca(1.3);else if(e.key==='-')this.acerca(1/1.3);
    });
    const ro=new ResizeObserver(this.mide);ro.observe(this.escena);this.cleanup.push(()=>ro.disconnect());
    const io=new IntersectionObserver(([en])=>{this.vis=en.isIntersecting;this.pide();});io.observe(cv);this.cleanup.push(()=>io.disconnect());
    const mo=new MutationObserver(()=>this.colores());mo.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});this.cleanup.push(()=>mo.disconnect());
  }
  private puntoCerca(pt:[number,number]){
    const r=this.pr.rotate(),centro:[number,number]=[-r[0],-r[1]];
    for(const q of this.paises){if(!q.point||!this.activos.has(q.iso)||geoDistance(q.c,centro)>1.5)continue;const s=this.pr(q.c);if(s&&Math.hypot(s[0]-pt[0],s[1]-pt[1])<12)return q;}
    return null;
  }
  destroy(){cancelAnimationFrame(this.raf);this.cleanup.forEach(f=>f());}
}
