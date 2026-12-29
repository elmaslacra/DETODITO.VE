// Node 22+. DROPANAS_API_KEY debe ser una llave de pruebas en el entorno.
// node scripts/catalogo.mjs guarda un inventario privado fuera del sitio.
// node scripts/catalogo.mjs --test usa respuestas ficticias sin conexión.
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'

async function catalogo(key, request = fetch, delay = 750) {
  if (!key?.startsWith('test_sk_')) throw Error('Se requiere una llave sandbox')
  const rows = new Map()
  for (let page = 1; page <= 10000; page++) {
    const url = new URL('https://app.dropanas.com/api/v1/productos')
    url.search = new URLSearchParams({page, per_page:100})
    const res = await request(url, {
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      redirect:'error', signal: AbortSignal.timeout(30000)
    })
    if (!res.ok) throw Error('Consulta interrumpida en página ' + page + ' HTTP ' + res.status)
    const {data,meta,links} = await res.json()
    if (!Array.isArray(data) || Number(meta?.current_page) !== page ||
        !Number.isInteger(meta.last_page) || meta.last_page < page) throw Error('Paginación inválida')
    for (const item of data) {
      if (item.id == null || !item.nombre || rows.has(String(item.id))) throw Error('Producto incompleto o repetido. Repetir la sincronización')
      rows.set(String(item.id), item)
    }
    if (page === meta.last_page) {
      if (links?.next || rows.size !== Number(meta.total)) throw Error('Catálogo incompleto')
      return [...rows.values()]
    }
    await pause(delay)
  }
  throw Error('Demasiadas páginas')
}

if (process.argv.includes('--test')) {
  const mock = async url => {
    const id = Number(url.searchParams.get('page'))
    return Response.json({data:[{id,nombre:'Prueba'}],meta:{current_page:id,last_page:2,total:2}})
  }
  assert.equal((await catalogo('test_sk_demo', mock, 0)).length, 2)
  await assert.rejects(catalogo('live_sk_demo', mock), /sandbox/)
  await assert.rejects(catalogo('test_sk_demo', async()=>new Response(null,{status:429})), /429/)
  await assert.rejects(catalogo('test_sk_demo', async()=>Response.json({data:[],meta:{current_page:1,last_page:1,total:8}})), /incompleto/)
  console.log('4 pruebas superadas')
} else {
  const rows = await catalogo(process.env.DROPANAS_API_KEY)
  const dir = await mkdtemp(join(tmpdir(),'detodito-'))
  await writeFile(join(dir,'catalogo.json'), JSON.stringify(rows), {mode:0o600,flag:'wx'})
  console.log(rows.length, 'productos visibles. Copia privada en',dir)
}
