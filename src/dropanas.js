import {panel} from './inventario.js'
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
async function catalog(req,env,ctx,admin=false){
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
  let data=page===1?first:await read(page)
  if(!admin){const row=await env.DB.prepare('SELECT published FROM inventory WHERE id=1').first();if(row.published!==null){const allow=new Set(JSON.parse(row.published));data={...data,items:data.items.filter(x=>allow.has(x.id))}}}
  return Response.json(data,{headers:{'Cache-Control':'private,no-store','X-Robots-Tag':'noindex'}})
 }catch{return Response.json({error:'Catálogo temporalmente no disponible'},{status:503,headers:{'Retry-After':'60'}})}
}
const enc=new TextEncoder()
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
const rand=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))
async function derive(p,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits'])
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256))
}
const privateHeaders={'Cache-Control':'private,no-store','X-Robots-Tag':'noindex,nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'}
async function manage(req,env,ctx,path){
 const db=env.DB,now=Date.now(),url=new URL(req.url)
 const reply=(obj,status=200,headers={})=>Response.json(obj,{status,headers:{...privateHeaders,...headers}})
 const fail=(status=403)=>reply({error:true},status)
 const cookie=(v,age)=>({'Set-Cookie':'__Host-detodito='+v+'; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict; Path=/'})
 const post=req.method==='POST'
 if(post&&(req.headers.get('Origin')!==url.origin||req.headers.get('Content-Type')!=='application/json'||Number(req.headers.get('Content-Length')||999999)>65536))return fail()
 if(!post&&req.method!=='GET')return fail(405)
 if(path==='/inventario'&&!post){
  const first=await db.prepare('SELECT activation IS NOT NULL AS setup FROM inventory').first()
  const nonce=rand()
  return new Response(panel.replace('data-setup="0"','data-setup="'+first.setup+'"').replace('<script>','<script nonce="'+nonce+'">'),{headers:{...privateHeaders,'Content-Type':'text/html;charset=UTF-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; img-src https://app.dropanas.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}})
 }
 const body=post?await req.json().catch(()=>null):{}
 if(!body)return fail(400)
 if(path==='/inventario/login'&&post){
  const ip=await digest(req.headers.get('cf-connecting-ip')||'unknown')
  const limit=await db.prepare('INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(ip) DO UPDATE SET count=CASE WHEN until_ms<? THEN 1 ELSE count+1 END,until_ms=CASE WHEN until_ms<? THEN excluded.until_ms ELSE until_ms END RETURNING count').bind(ip,now+600000,now,now).first()
  if(limit.count>10)return fail(429)
  const {activation,salt,verifier}=await db.prepare('SELECT activation,salt,verifier FROM inventory').first()
  if(typeof body.password!=='string'||body.password.length<14||body.password.length>128)return fail()
  if(activation){
   if(await digest(String(body.code||'').trim())!==activation)return fail()
   const s=rand()
   const r=await db.prepare('UPDATE inventory SET activation=NULL,salt=?,verifier=? WHERE activation=?').bind(s,await derive(body.password,s),activation).run()
   if(!r.meta.changes)return fail()
  }else if(!verifier||body.code||await derive(body.password,salt)!==verifier)return fail()
  const token=rand()
  await db.batch([db.prepare('DELETE FROM attempts WHERE ip=? OR until_ms<?').bind(ip,now),db.prepare('DELETE FROM sessions WHERE expires<?').bind(now),db.prepare('INSERT INTO sessions VALUES(?,?)').bind(await digest(token),now+43200000)])
  return reply({ok:true},200,cookie(token,43200))
 }
 const raw=req.headers.get('Cookie')?.match(/(?:^|; *)__Host-detodito=([a-f0-9]{64})(?:;|$)/)?.[1]
 if(!raw)return fail(401)
 const token=await digest(raw)
 if(!await db.prepare('SELECT 1 FROM sessions WHERE token=? AND expires>?').bind(token,now).first())return fail(401)
 if(path==='/inventario/logout'&&post){
  await db.prepare('DELETE FROM sessions WHERE token=?').bind(token).run()
  return reply({ok:true},200,cookie('',0))
 }
 if(path==='/inventario/catalogo'&&!post)return catalog(req,env,ctx,true)
 if(path!=='/inventario/seleccion')return fail(404)
 if(post){
  const {ids,rev,action}=body
  if(!['save','publish'].includes(action)||!Number.isSafeInteger(rev)||!Array.isArray(ids)||ids.length>5000||!ids.every(x=>Number.isSafeInteger(x)&&x>0))return fail(400)
  const val=JSON.stringify([...new Set(ids)])
  const r=await db.prepare("UPDATE inventory SET draft=?,published=CASE WHEN ?='publish' THEN ? ELSE published END,rev=rev+1,updated=? WHERE rev=?").bind(val,action,val,now,rev).run()
  if(!r.meta.changes)return fail(409)
  return reply({rev:rev+1})
 }
 const row=await db.prepare('SELECT rev,draft,published FROM inventory').first()
 return reply({rev:row.rev,draft:JSON.parse(row.draft),published:JSON.parse(row.published)})
}
export default {async fetch(req,env,ctx){
 const p=new URL(req.url).pathname
 if(p==='/inventario/'||p==='/inventario'||p.startsWith('/inventario/'))return manage(req,env,ctx,p==='/inventario/'?'/inventario':p)
 if(p==='/api/catalogo')return catalog(req,env,ctx)
 if(p.startsWith('/api/'))return new Response(null,{status:404})
 return env.ASSETS.fetch(req)
}}
