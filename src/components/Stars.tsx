/** Estrellas KIIN: de 1 a 5 con medias estrellas. SVG con relleno naranja y contorno del color del texto, para que se lean (≥ 3:1) en los tres temas sin depender solo del color. El texto accesible da la calificación exacta. */
const STAR='M12 2.4l2.85 6.07 6.65.78-4.92 4.56 1.3 6.57L12 17.1l-5.88 3.28 1.3-6.57L2.5 9.25l6.65-.78z';
export default function Stars({value,size='md'}:{value:number|null;size?:'sm'|'md'|'lg'}){
  if(value==null)return null;
  const full=Math.floor(value),half=value-full>=0.5;
  return <span className={`stars stars-${size}`} role="img" aria-label={`Calificación KIIN: ${value.toString().replace('.',',')} de 5 estrellas`}>
    <span className="stars-row" aria-hidden="true">{Array.from({length:5},(_,i)=>{
      const kind=i<full?'on':i===full&&half?'half':'off';
      return <svg key={i} className={`star ${kind}`} viewBox="0 0 24 24" focusable="false">
        {kind!=='off'&&<path className="star-fill" d={STAR} style={kind==='half'?{clipPath:'inset(0 50% 0 0)'}:undefined}/>}
        <path className="star-empty" d={STAR}/>
      </svg>;
    })}</span>
    <span className="stars-number" aria-hidden="true">{value.toFixed(1).replace('.',',')}</span>
  </span>;
}
