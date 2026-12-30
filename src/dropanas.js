// Production is read-only. Only a separate sandbox deployment may select test data.
const pending=new Map()
async function pageOf(env,page,mode){
 const key=mode==='sandbox'?env.DROPANAS_SANDBOX_KEY:env.DROPANAS_LIVE_KEY
 if(!key?.startsWith(mode==='sandbox'?'test_sk_':'live_sk_'))throw Error('Missing credential')
 const r=await fetch('https://app.dropanas.com/api/v1/productos?per_page=100&page='+page+'&visibilidad=publico',{
 headers:{Authorization:'Bearer '+key,Accept:'application/json','User-Agent':'Detodito/1.0'},redirect:'manual',signal:AbortSignal.timeout(16000)}).catch(()=>{throw Error('Network')})
 if(!r.ok)throw Error('HTTP '+r.status)
 if(r.headers.get('X-DroPanas-Mode')!==mode)throw Error('Upstream rejected')
 const {data,meta}=await r.json().catch(()=>{throw Error('Format')})
 if(!Array.isArray(data)||meta?.current_page!==page||!Number.isInteger(meta.last_page)||meta.last_page<page)throw Error('Invalid page')
 const items=[]
 for(const x of data){
  if(String(x.visibilidad)!=='0'||(mode==='live'&&x.is_sandbox!==false)||!Number.isSafeInteger(x.id)||!x.nombre)continue
  const usd=Number(x.precio_sugerido_usd),bs=Number(x.precio_sugerido_ves)
  const image=[x.imagen,...(Array.isArray(x.galeria)?x.galeria.map(i=>i.url):[])].map(v=>String(v||'').replace(/^\/?storage\/images\//,'')).find(v=>/^[\w.-]+\.(jpe?g|png|webp|avif)$/i.test(v))
  items.push({id:x.id,name:String(x.nombre).slice(0,160),usd:usd>0&&Number.isFinite(usd)?usd:null,bs:bs>0&&Number.isFinite(bs)?bs:null,image:image||null,description:String(x.descripcion_corta||'').slice(0,2000).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,460)})
 }
 return {items,pages:meta.last_page,page}
}
async function catalog(req,env,ctx){
 if(req.method!=='GET')return new Response(null,{status:405})
 const page=Number(new URL(req.url).searchParams.get('page')||1)
 if(!Number.isInteger(page)||page<1||page>100)return new Response(null,{status:400})
 const mode=env.DROPANAS_MODE==='sandbox'?'sandbox':'live'
 if(mode==='sandbox'&&new URL(req.url).hostname==='detoditove.com')return new Response(null,{status:403})
 const cache=caches.default
 async function read(n){
  const k='https://'+new URL(req.url).hostname+'/api/catalogo/'+mode+'/v1/'+n
  const hit=await cache.match(k).catch(()=>null)
  if(hit)return hit.json()
  if(!pending.has(k))pending.set(k,(async()=>{
   const value=await pageOf(env,n,mode)
   ctx.waitUntil(cache.put(k,Response.json(value,{headers:{'Cache-Control':'public,max-age=900'}})))
   return value
  })().finally(()=>pending.delete(k)))
  return pending.get(k)
 }
 try{
  const first=await read(1)
  if(page>first.pages)return new Response(null,{status:404})
  return Response.json(page===1?first:await read(page),{headers:{'Cache-Control':'public,max-age=120','X-Robots-Tag':'noindex'}})
 }catch{return Response.json({error:'Catálogo temporalmente no disponible'},{status:503,headers:{'Retry-After':'60'}})}
}
export default {async fetch(req,env,ctx){
 const p=new URL(req.url).pathname
 if(p==='/api/catalogo')return catalog(req,env,ctx)
 if(p.startsWith('/api/'))return new Response(null,{status:404})
 return env.ASSETS.fetch(req)
}}
