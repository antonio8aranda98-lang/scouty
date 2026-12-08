export const BRAND_NAMES={scouting:'HUNDRA captación',united:'United femenino'};
export const STAGE_NAMES={pending_contact:'Pendiente de conseguir contacto',contacted:'Contactado',replied:'Contesta',met:'Reunido',contract_sent:'Contrato enviado',cold:'Frío',warm:'Templado',hot:'Caliente',signed:'Firmado'};
export const isHistorical=lead=>lead.origin==='historical' || Boolean(lead.source_key);
export function filteredData(data,filters={}){
  const accepts=(item,date)=>!['brand','league','category','municipality'].some(k=>filters[k] && item[k]!==filters[k]) && (!filters.month || date?.slice(0,7)===filters.month);
  return{leads:data.leads.filter(l=>accepts(l,l.observed_date) && (!filters.origin || (filters.origin==='historical')===isHistorical(l))),matches:filters.origin==='historical'?[]:data.matches.filter(m=>accepts(m,m.date))};
}
export function groupedMetrics(leads,matches,key,role){
  const groups=new Map();const get=name=>{name ||= 'Sin indicar';if(!groups.has(name))groups.set(name,{name,leads:0,signed:0,watched:0});return groups.get(name);};
  for(const l of leads){if(l.stage==='pending_contact')continue;const g=get(l[key]);g.leads++;if(l.stage==='signed')g.signed++;}
  for(const m of matches){if(role==='owner'?m.watched_count>0:m.my_state==='watched')get(m[key]).watched++;}
  return[...groups.values()].map(g=>({...g,conversion:g.leads?g.signed/g.leads*100:0})).sort((a,b)=>b.signed-a.signed || b.leads-a.leads || a.name.localeCompare(b.name,'es'));
}
export function madridSVG(geo,metrics,metric='leads',selected=''){
  const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const coordinate=(point)=>[point[0]*Math.cos(40.4*Math.PI/180),-point[1]];
  const polygons=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
  const points=geo.features.flatMap(f=>polygons(f.geometry).flat(2)).map(coordinate);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),scale=Math.min(580/(Math.max(...xs)-minX),500/(Math.max(...ys)-minY));
  const counts=new Map(metrics.map(g=>[g.name,g])),maximum=Math.max(1,...metrics.filter(g=>g.name!=='Sin indicar').map(g=>g[metric]));
  return `<svg viewBox="0 0 620 540" class="madrid-map" role="group" aria-label="Mapa de municipios de Madrid. Selecciona un municipio para filtrar los leads.">${geo.features.map(f=>{
    const name=f.properties.NAMEUNIT,g=counts.get(name),value=g?.[metric] || 0;
    const path=polygons(f.geometry).flatMap(poly=>poly.map(ring=>ring.map((point,i)=>{const [x,y]=coordinate(point);return`${i?'L':'M'}${((x-minX)*scale+20).toFixed(1)},${((y-minY)*scale+20).toFixed(1)}`;}).join(' ')+'Z')).join(' ');
    return `<path d="${path}" fill="${value?`hsl(165 52% ${82-48*value/maximum}%)`:'#e8edf0'}" class="${selected===name?'map-selected':''}" stroke="#fff" stroke-width=".7" tabindex="0" role="button" data-municipality="${escape(name)}" aria-label="${escape(name)}: ${g?.leads||0} leads, ${g?.signed||0} firmas"><title>${escape(name)} · ${g?.leads||0} leads · ${g?.signed||0} firmas · ${g?.watched||0} partidos vistos</title></path>`;
  }).join('')}</svg>`;
}
