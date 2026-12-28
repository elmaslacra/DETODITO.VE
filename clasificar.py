"""python clasificar.py catalogo.csv > seleccion.csv
CSV UTF-8 con cabecera sku,nombre,categoria,stock,pedidos,entregados,beneficio_neto
Beneficio total del periodo tras todos los gastos, incluidos anuncios y fallidos.
"""
import csv,sys,re,unicodedata
rules=['Tecnología|audifono|camara|usb|bluetooth|cargador|tecnologia','Cocina|batidor|licuadora|cocina|sarten|olla|picador','Fitness|deporte|mancuerna|fitness|pesas|entrenamiento','Hogar|lampara|hogar|limpieza|mueble|organizador','Belleza|belleza|secador|maquillaje|cabello','Carro y moto|carro|moto|vehiculo|automotriz','Mascotas|perro|mascota|gato','Herramientas|herramienta|taladro|destornillador']
rows=[]
with open(sys.argv[1],encoding='utf-8-sig') as f:
 for r in csv.DictReader(f):
  s=unicodedata.normalize('NFKD',r['nombre']+' '+r.get('categoria','')).encode('ascii','ignore').decode().lower()
  matches=[a.split('|')[0] for a in rules if re.search(r'\b('+a.split('|',1)[1]+r')s?\b',s)]
  niche=matches[0] if len(matches)==1 else 'Revisar'
  try:
   n=int(r['pedidos']); d=int(r['entregados']); profit=float(r['beneficio_neto'])
   if not 0<=d<=n or n<30: raise ValueError
   score=round(profit/n,3);rate=round(d/n,3)
   group=0 if score>0 and rate>=.8 else 2
  except (ValueError,TypeError,KeyError):group,score,rate=1,0,0
  if not (r.get('stock') or '').isdigit() or int(r['stock'])<=0:group=3
  rows.append((niche,group,-score,r['sku'],r['nombre'],rate))
w=csv.writer(sys.stdout);w.writerow(['nicho','sku','nombre','estado','neto_por_pedido','tasa_entrega'])
for niche,g,s,k,name,t in sorted(rows):w.writerow([niche,k,name,['Destacar','Probar','Revisar rendimiento','Verificar stock'][g],-s if g in (0,2) else '',t if g in (0,2) else ''])
