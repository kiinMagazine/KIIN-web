'use client';
import {useEffect,useId,useRef,useState} from 'react';

function Eye({open}:{open:boolean}){
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.5 10S4.5 4 10 4s8.5 6 8.5 6-3 6-8.5 6S1.5 10 1.5 10Z"/><circle cx="10" cy="10" r="2.5"/>{!open&&<path d="M3 17 17 3"/>}</svg>;
}

/**
 * Campo de contraseña único: botón «Ver» / «Ocultar» con ícono (44 px), aviso de Bloq Mayús y guía de longitud opcional.
 * Al alternar no se pierde lo escrito ni la posición del cursor; al enviar el formulario vuelve a ocultarse.
 * Conserva name y autocomplete para los gestores de contraseñas. Nunca guarda ni registra lo escrito: solo cuenta caracteres.
 */
export default function PasswordField({name,label,autoComplete,error,hint=false}:{name:string;label:string;autoComplete:'current-password'|'new-password';error?:string;hint?:boolean}){
  const id=useId(),input=useRef<HTMLInputElement>(null),sel=useRef<[number,number]|null>(null);
  const [show,setShow]=useState(false),[caps,setCaps]=useState(false),[length,setLength]=useState(0);
  const help=hint?`${id}-help`:undefined,err=error?`${id}-err`:undefined,capsId=`${id}-caps`;

  // Al enviar, se oculta otra vez (no queda a la vista si el envío falla o la página tarda).
  useEffect(()=>{const form=input.current?.form;if(!form)return;const hide=()=>setShow(false);form.addEventListener('submit',hide);return ()=>form.removeEventListener('submit',hide);},[]);
  // Cambiar el tipo puede mover el cursor al final: se restaura la selección que había.
  useEffect(()=>{const el=input.current,s=sel.current;if(el&&s){try{el.setSelectionRange(s[0],s[1]);}catch{}}},[show]);

  const remember=()=>{const el=input.current;if(el&&el.selectionStart!==null)sel.current=[el.selectionStart,el.selectionEnd??el.selectionStart];};
  const capsFrom=(e:React.KeyboardEvent)=>setCaps(e.getModifierState?.('CapsLock')??false);

  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="password-row">
      <input ref={input} id={id} name={name} type={show?'text':'password'} autoComplete={autoComplete} autoCapitalize="off" spellCheck={false} required minLength={hint?12:1} maxLength={128}
        aria-invalid={!!error} aria-describedby={[help,err,caps?capsId:undefined].filter(Boolean).join(' ')||undefined}
        onChange={e=>setLength([...e.target.value].length)} onKeyDown={capsFrom} onKeyUp={capsFrom} onSelect={remember} onBlur={()=>setCaps(false)}/>
      {/* onMouseDown evita que el clic le quite el foco al campo: el cursor se queda donde estaba. */}
      <button type="button" className="pw-toggle" aria-pressed={show} aria-controls={id} aria-label={show?'Ocultar contraseña':'Ver contraseña'}
        onMouseDown={e=>e.preventDefault()} onClick={()=>{remember();setShow(s=>!s);}}><Eye open={!show}/><span aria-hidden="true">{show?'Ocultar':'Ver'}</span></button>
    </div>
    {caps&&<small id={capsId} className="caps-warning" role="status">Bloq Mayús está activado.</small>}
    {hint&&<small id={help} className={length>=12?'hint ok':'hint'}>{length>=12?'Longitud suficiente.':`Mínimo 12 caracteres (llevas ${length}).`} Una frase de varias palabras funciona bien; evita contraseñas que uses en otros sitios.</small>}
    {error&&<small id={err} className="field-error" role="alert">{error}</small>}
  </div>;
}
