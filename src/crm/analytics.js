import {shiftDate} from './calendar.js';
import {parseTime,selectedMunicipalities,mapProjection,matchesYearFilter} from './planning.js';
export const BRAND_NAMES={scouting:'HUNDRA captación',united:'United femenino'};
export const STAGE_NAMES={pending_contact:'Pendiente de conseguir contacto',contacted:'Contactado',replied:'Contesta',met:'Reunido',contract_sent:'Contrato enviado',cold:'Frío',warm:'Templado',hot:'Caliente',signed:'Firmado'};
export const isHistorical=lead=>lead.origin==='historical' || Boolean(lead.source_key);
export const UNKNOWN_MUNICIPALITY='__unknown';
export function filteredData(data,filters={}){
  const accepts=(item,date)=>!['brand','league','category'].some(k=>filters[k] && item[k]!==filters[k]) && (!filters.municipality || (filters.municipality===UNKNOWN_MUNICIPALITY?!item.municipality:item.municipality===filters.municipality)) && (!filters.month || date?.slice(0,7)===filters.month);
  return{leads:data.leads.filter(l=>accepts(l,l.observed_date) && (!filters.origin || (filters.origin==='historical')===isHistorical(l))),matches:filters.origin==='historical'?[]:data.matches.filter(m=>accepts(m,m.date))};
}
export function metricsView(data,filters={}){
  // Metrics always belong to exactly one brand, including after clearing filters.
  const brand=['scouting','united'].includes(filters.brand)?filters.brand:'scouting';
  return filteredData(data,{...filters,brand});
}
export function crmView(data,filters={}, {historical=false}={}){
  const brand=historical?'united':['scouting','united'].includes(filters.brand)?filters.brand:'scouting';
  return filteredData(data,{...filters,brand,origin:historical?'historical':'new'});
}
export function agendaView(data,filters,{mode='upcoming',role='collaborator',today,from='',to='',weekStart='',query=''}={}){
  const selected=selectedMunicipalities(filters),start=parseTime(filters.timeFrom),end=parseTime(filters.timeTo);
  const contextual=filteredData(data,{...filters,municipality:'',origin:'new'}).matches.filter(m=>{
    const visible=mode==='mine'?m.my_state==='planned'&&!m.cancelled:mode==='seen'?(role==='owner'?m.watched_count>0:m.my_state==='watched'):!m.cancelled&&m.date>=today&&(role==='owner'||m.my_state==='planned');
    const time=parseTime(m.time);
    return visible&&matchesYearFilter(m,filters,data.teamRosters||[])&&(!filters.day||m.date===filters.day)&&(start===null||(time!==null&&time>=start))&&(end===null||(time!==null&&time<=end))&&(start===null||end===null||start<=end)&&(mode!=='upcoming'||!weekStart||(m.date>=weekStart&&m.date<=shiftDate(weekStart,6)))&&(!from||m.date>=from)&&(!to||m.date<=to)&&(!query||`${m.home} ${m.away} ${m.venue} ${m.municipality}`.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es')));
  }).sort((a,b)=>mode==='seen'?b.date.localeCompare(a.date):a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
  const groups=new Map();for(const m of contextual)if(m.municipality)groups.set(m.municipality,(groups.get(m.municipality)||0)+1);
  return{matches:contextual.filter(m=>!selected.length||selected.includes(m.municipality||UNKNOWN_MUNICIPALITY)),municipalities:[...groups].map(([name,fixtures])=>({name,fixtures})).sort((a,b)=>b.fixtures-a.fixtures||a.name.localeCompare(b.name,'es')),unknown:contextual.filter(m=>!m.municipality).length,total:contextual.length};
}
// Every historical record belongs to its original conversion sample, even when
// its imported stage is pending contact. New leads enter once contact is obtained.
const countsForConversion=lead=>isHistorical(lead)||lead.stage!=='pending_contact';
const conversionRate=(signed,base)=>base?signed/base*100:0;
export function leadTotals(leads){
  const pending=leads.filter(l=>l.stage==='pending_contact').length,signed=leads.filter(l=>l.stage==='signed').length,conversionBase=leads.filter(countsForConversion).length;
  return{total:leads.length,pending,active:leads.length-pending,signed,conversionBase,conversion:conversionRate(signed,conversionBase)};
}
export function groupedMetrics(leads,matches,key,role){
  const groups=new Map();const get=name=>{name ||= 'Sin indicar';if(!groups.has(name))groups.set(name,{name,total:0,pending:0,leads:0,signed:0,watched:0,conversionBase:0});return groups.get(name);};
  for(const l of leads){const g=get(l[key]);g.total++;if(countsForConversion(l))g.conversionBase++;if(l.stage==='pending_contact'){g.pending++;continue;}g.leads++;if(l.stage==='signed')g.signed++;}
  for(const m of matches){if(role==='owner'?m.watched_count>0:m.my_state==='watched')get(m[key]).watched++;}
  return[...groups.values()].map(g=>({...g,conversion:conversionRate(g.signed,g.conversionBase)})).sort((a,b)=>b.signed-a.signed || b.leads-a.leads || a.name.localeCompare(b.name,'es'));
}
export function madridSVG(geo,metrics,metric='leads',selected='',{context='metrics'}={}){
  const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const project=mapProjection(geo);
  const polygons=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
  const selectedNames=new Set(Array.isArray(selected)?selected:selected?[selected]:[]);
  const counts=new Map(metrics.map(g=>[g.name,g])),maximum=Math.max(1,...metrics.filter(g=>g.name!=='Sin indicar').map(g=>g[metric]));
  const agenda=context==='agenda';
  return `<svg viewBox="0 0 620 540" class="madrid-map" role="group" aria-label="Mapa de municipios de Madrid. Selecciona un municipio para filtrar ${agenda?'los partidos':'los leads'}." data-map-context="${agenda?'agenda':'metrics'}">${geo.features.map(f=>{
    const name=f.properties.NAMEUNIT,g=counts.get(name),value=g?.[metric] || 0;
    const path=polygons(f.geometry).flatMap(poly=>poly.map(ring=>ring.map((point,i)=>{const [x,y]=project(point);return`${i?'L':'M'}${x.toFixed(1)},${y.toFixed(1)}`;}).join(' ')+'Z')).join(' ');
    if(f.properties.selectable===false)return `<path d="${path}" fill="#e8edf0" stroke="#fff" stroke-width=".7"><title>${escape(name)}</title></path>`;
    const description=agenda?`${g?.fixtures||0} partidos`:`${g?.total||0} leads en total, ${g?.leads||0} en seguimiento, ${g?.signed||0} firmas`;
    return `<path d="${path}" fill="${value?`hsl(165 52% ${82-48*value/maximum}%)`:'#e8edf0'}" class="${selectedNames.has(name)?'map-selected':''}" stroke="#fff" stroke-width=".7" tabindex="0" role="button" data-map-context="${agenda?'agenda':'metrics'}" data-municipality="${escape(name)}" aria-pressed="${selectedNames.has(name)}" aria-label="${escape(name)}: ${escape(description)}"><title>${escape(name)} · ${escape(description)}</title></path>`;
  }).join('')}</svg>`;
}
