// Pruebas de interfaz de /mundo con el Chrome instalado (headless, perfil temporal: no toca tu perfil).
// Uso: node scripts/mundo/prueba-ui.mjs [http://127.0.0.1:3000]
// 1) Sin errores de consola a 375, 768 y 1366 px en los tres temas.  2) Solo con teclado.
// 3) Cuadros por segundo del globo con la CPU 4× más lenta.  4) Cerrar y volver a abrir no repite artistas.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

const BASE=process.argv[2]??'http://127.0.0.1:3000';
const OUT=path.resolve('.cache/mundo/capturas');fs.mkdirSync(OUT,{recursive:true});
const results=[];const ok=(name,pass,detail='')=>{results.push({name,pass,detail});console.log(`${pass?'✔':'✘'} ${name}${detail?` — ${detail}`:''}`);};
const IGNORE=[/Download the React DevTools/i,/\[HMR\]/,/\[Fast Refresh\]/];

async function newPage(ctx,errors){
  const page=await ctx.newPage();
  page.on('console',m=>{if(m.type()==='error'&&!IGNORE.some(r=>r.test(m.text())))errors.push(m.text().slice(0,200));});
  page.on('pageerror',e=>errors.push('pageerror: '+e.message.slice(0,200)));
  return page;
}
async function ready(page){await page.goto(`${BASE}/mundo`,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!document.querySelector('.m-carga'),null,{timeout:60_000});}
async function searchCountry(page,text){
  await page.fill('#m-q',text);
  await page.waitForSelector('#m-lista [role=option]',{timeout:15_000});
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('.m-tarjeta h2')?.textContent&&document.querySelector('.m-tarjeta h2')?.textContent!=='Elige un país',null,{timeout:15_000});
}

const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  // 1) Anchos y temas
  for(const theme of ['noche','claro','papel'])for(const width of [375,768,1366]){
    const errors=[];
    const ctx=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1});
    await ctx.addInitScript(t=>{try{localStorage.setItem('kiin-theme',t);}catch{}},theme);
    const page=await newPage(ctx,errors);
    await ready(page);
    await searchCountry(page,'japon');
    const otro=page.getByRole('button',{name:/^Otro de /});
    if(await otro.count())await otro.click();
    await page.waitForTimeout(800);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1);
    await page.screenshot({path:path.join(OUT,`mundo-${theme}-${width}.png`),fullPage:false});
    ok(`Consola limpia · ${theme} · ${width}px`,errors.length===0&&!overflow,errors.length?errors.join(' | '):overflow?'desplazamiento horizontal':'');
    await ctx.close();
  }

  // 2) Solo teclado
  {
    const errors=[];const ctx=await browser.newContext({viewport:{width:1366,height:900}});const page=await newPage(ctx,errors);
    await ready(page);
    let reached=false;
    for(let i=0;i<60&&!reached;i++){await page.keyboard.press('Tab');reached=await page.evaluate(()=>document.activeElement?.id==='m-q');}
    await page.keyboard.type('corea');
    await page.waitForSelector('#m-lista [role=option]');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowUp');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/Corea/.test(document.querySelector('.m-tarjeta .m-de')?.textContent??''),null,{timeout:15_000});
    const first=await page.textContent('.m-tarjeta h2');
    let onOtro=false;
    for(let i=0;i<40&&!onOtro;i++){await page.keyboard.press('Tab');onOtro=await page.evaluate(()=>/^Otro de/.test(document.activeElement?.textContent??''));}
    const focusVisible=await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle!=='none');
    await page.keyboard.press('Enter');
    await page.waitForFunction(f=>document.querySelector('.m-tarjeta h2')?.textContent!==f,first,{timeout:15_000});
    // El globo también se gira con flechas
    await page.focus('#globo');await page.keyboard.press('ArrowLeft');await page.keyboard.press('+');
    ok('Solo con teclado: buscar, elegir, «Otro de…» y girar el globo',reached&&onOtro&&focusVisible&&errors.length===0,`${!reached?'no llegó al buscador ':''}${!onOtro?'no llegó a «Otro de» ':''}${!focusVisible?'sin foco visible ':''}${errors.join(' | ')}`);
    await ctx.close();
  }

  // 3) Rendimiento con CPU 4× más lenta
  {
    const ctx=await browser.newContext({viewport:{width:1366,height:900}});const page=await ctx.newPage();
    await ready(page);
    const cdp=await ctx.newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    const fps=await page.evaluate(async()=>{
      const g=window.__kiinGlobe;g.giraPrueba(6000);
      await new Promise(r=>setTimeout(r,800));
      const f0=g.frames,t0=performance.now();
      await new Promise(r=>setTimeout(r,4000));
      return (g.frames-f0)/((performance.now()-t0)/1000);
    });
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
    ok('Globo ≥ 30 cuadros por segundo con CPU 4× más lenta',fps>=30,`${fps.toFixed(1)} fps`);
    await ctx.close();
  }

  // 4) Cerrar y volver: el historial del navegador evita repetir
  {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kiin-mundo-'));
    const seen=[];
    for(let round=0;round<2;round++){
      const ctx=await chromium.launchPersistentContext(dir,{channel:'chrome',headless:true,viewport:{width:1366,height:900}});
      const page=ctx.pages()[0]??await ctx.newPage();
      await ready(page);
      await searchCountry(page,'mexico');
      seen.push(await page.textContent('.m-tarjeta h2'));
      for(let i=0;i<2;i++){const prev=seen.at(-1);await page.getByRole('button',{name:/^Otro de /}).click();await page.waitForFunction(p=>document.querySelector('.m-tarjeta h2')?.textContent!==p,prev);seen.push(await page.textContent('.m-tarjeta h2'));}
      await ctx.close();
    }
    fs.rmSync(dir,{recursive:true,force:true});
    ok('Cerrar el navegador y volver no repite a los ya vistos',new Set(seen).size===seen.length,seen.join(' → '));
  }
}finally{await browser.close();}
fs.writeFileSync(path.join(OUT,'resultados-ui.json'),JSON.stringify(results,null,2));
process.exit(results.every(r=>r.pass)?0:1);
