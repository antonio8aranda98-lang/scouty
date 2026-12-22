import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {agendaView,filteredData,metricsView,crmView,leadTotals,groupedMetrics,madridSVG,UNKNOWN_MUNICIPALITY} from '../src/crm/analytics.js';
const game=(id,extra={})=>({id,brand:'scouting',category:'Juvenil',league:'Primera · Grupo 1',municipality:'Madrid',home:'Local A',away:'Rival B',venue:'Campo',date:'2026-12-12',time:'12:00',cancelled:0,my_state:null,watched_count:0,...extra});
const options={today:'2026-12-09',role:'owner'};
test('CRM: cada Kanban contiene una sola marca y conserva el histórico de United separado del CRM nuevo',()=>{
  const base={municipality:'Madrid',category:'Juvenil',league:'Liga compartida',observed_date:'2026-12-12',stage:'hot'};
  const data={leads:[{...base,id:'hundra',brand:'scouting'},{...base,id:'united',brand:'united'},{...base,id:'history-united',brand:'united',origin:'historical'},{...base,id:'history-hundra',brand:'scouting',origin:'historical'},{...base,id:'unknown',brand:''}],matches:[]};
  assert.deepEqual(crmView(data,{brand:'scouting'}).leads.map(l=>l.id),['hundra']);
  assert.deepEqual(crmView(data,{brand:'united'}).leads.map(l=>l.id),['united']);
  for(const brand of ['scouting','united']){
    assert.deepEqual(crmView(data,{brand,category:'Juvenil',municipality:'Madrid',month:'2026-12',origin:'historical'}).leads.map(l=>l.id),[brand==='scouting'?'hundra':'united']);
    assert.deepEqual(crmView(data,{brand},{historical:true}).leads.map(l=>l.id),['history-united']);
  }
  for(const brand of ['',undefined,'unknown'])assert.deepEqual(crmView(data,{brand}).leads.map(l=>l.id),['hundra']);
  assert.equal(crmView(data,{brand:'united',category:'Cadete'}).leads.length,0);
});
test('Métricas: nunca combinan marcas, aunque compartan municipio, categoría y liga o se limpien filtros',()=>{
  const base={municipality:'Madrid',category:'Juvenil',league:'Liga compartida',observed_date:'2026-12-12',origin:'new'};
  const data={leads:[{...base,id:'hundra',brand:'scouting',stage:'signed'},{...base,id:'united',brand:'united',stage:'contacted'},{...base,id:'united-historical',brand:'united',origin:'historical',stage:'pending_contact'},{...base,id:'unknown',brand:'',stage:'signed'}],matches:[game('hundra-game',{watched_count:1}),game('united-game',{brand:'united',watched_count:1})]};
  const h=metricsView(data,{brand:'scouting'}),u=metricsView(data,{brand:'united'});
  assert.deepEqual(h.leads.map(l=>l.id),['hundra']);assert.deepEqual(u.leads.map(l=>l.id),['united','united-historical']);
  assert.deepEqual(h.matches.map(m=>m.id),['hundra-game']);assert.deepEqual(u.matches.map(m=>m.id),['united-game']);
  assert.equal(groupedMetrics(h.leads,h.matches,'municipality','owner')[0].conversion,100);
  assert.equal(groupedMetrics(u.leads,u.matches,'municipality','owner')[0].conversion,0);
  assert.deepEqual(leadTotals(u.leads),{total:2,pending:1,active:1,signed:0,conversionBase:2,conversion:0});
  for(const brand of ['scouting','united']){
    const filtered=metricsView(data,{brand,municipality:'Madrid',category:'Juvenil',league:'Liga compartida',month:'2026-12',origin:'new'});
    assert.ok(filtered.leads.every(l=>l.brand===brand));assert.equal(filtered.leads.length,1);
    assert.ok(metricsView(data,{brand}).leads.every(l=>l.brand===brand));
  }
  assert.deepEqual(metricsView(data,{brand:'united',origin:'historical'}).leads.map(l=>l.id),['united-historical']);
  assert.equal(metricsView(data,{brand:'scouting',origin:'historical'}).leads.length,0);
  for(const brand of ['',undefined,'unknown'])assert.deepEqual(metricsView(data,{brand}).leads.map(l=>l.id),['hundra']);
});
test('Agenda: municipio se combina con marca, categoría, liga, fechas y búsqueda sin ocultar otros municipios en el mapa',()=>{
  const data={leads:[],matches:[game('madrid'),game('alcobendas',{municipality:'Alcobendas'}),game('cadete',{category:'Cadete'}),game('otra-liga',{league:'Preferente · Grupo 2'}),game('united',{brand:'united'}),game('tarde',{date:'2026-12-20'}),game('cancelado',{cancelled:1}),game('pasado',{date:'2026-12-06'})]};
  const view=agendaView(data,{brand:'scouting',category:'Juvenil',league:'Primera · Grupo 1',municipality:'Madrid'},{...options,from:'2026-12-11',to:'2026-12-13',query:'Local'});
  assert.deepEqual(view.matches.map(m=>m.id),['madrid']);assert.equal(view.total,2);assert.equal(view.municipalities.find(g=>g.name==='Alcobendas').fixtures,1);assert.equal(view.unknown,0);
  const other=agendaView(data,{brand:'united',municipality:'Madrid'},options);assert.deepEqual(other.matches.map(m=>m.id),['united']);
});
test('Agenda: los partidos sin municipio permanecen accesibles y las vistas de reservas/vistos respetan al colaborador',()=>{
  const data={leads:[],matches:[game('unknown',{municipality:''}),game('madrid'),game('mine',{my_state:'planned'}),game('watched',{my_state:'watched',date:'2026-12-06',watched_count:1}),game('other-watched',{date:'2026-12-07',watched_count:1})]};
  const all=agendaView(data,{},options);assert.equal(all.unknown,1);assert.equal(all.matches.length,3);
  assert.deepEqual(agendaView(data,{municipality:UNKNOWN_MUNICIPALITY},options).matches.map(m=>m.id),['unknown']);
  assert.equal(agendaView(data,{municipality:UNKNOWN_MUNICIPALITY},options).total,3);
  assert.deepEqual(agendaView(data,{}, {...options,mode:'mine'}).matches.map(m=>m.id),['mine']);
  assert.deepEqual(agendaView(data,{}, {...options,mode:'seen',role:'collaborator'}).matches.map(m=>m.id),['watched']);
  assert.deepEqual(agendaView(data,{}, {...options,mode:'seen',role:'owner'}).matches.map(m=>m.id),['other-watched','watched']);
});
test('Histórico: 27 firmas de 338 fichas usan el total y conservan el desglose de seguimiento y pendientes',()=>{
  const leads=Array.from({length:338},(_,i)=>({origin:'historical',brand:'united',stage:i<111?'pending_contact':i<138?'signed':'replied',municipality:'',observed_date:''}));
  assert.deepEqual(leadTotals(leads),{total:338,pending:111,active:227,signed:27,conversionBase:338,conversion:27/338*100});
  for(const key of ['municipality','category','league']){const rows=groupedMetrics(leads,[],key,'owner');assert.equal(rows.length,1);assert.equal(rows[0].total,338);assert.equal(rows[0].leads,227);assert.equal(rows[0].pending,111);assert.equal(rows[0].conversionBase,338);assert.equal(rows[0].conversion,27/338*100);assert.equal(rows[0].conversion.toFixed(1),'8.0');}
  const filtered=filteredData({leads:[...leads,{origin:'new',brand:'scouting',stage:'pending_contact',municipality:'Madrid',observed_date:'2026-12-12'}],matches:[]},{origin:'historical'});
  assert.equal(leadTotals(filtered.leads).total,338);assert.equal(filteredData({leads,matches:[]},{month:'2026-12'}).leads.length,0);
});
test('Mapa: la agenda anuncia partidos y selección, conserva el contexto de métricas y no muestra valores inexistentes',()=>{
  const geo=JSON.parse(readFileSync(new URL('../public/madrid-municipios.json',import.meta.url)));
  const html=madridSVG(geo,[{name:'Madrid',fixtures:3}],'fixtures','Madrid',{context:'agenda'});
  assert.ok(html.includes('filtrar los partidos'));assert.ok(html.includes('data-map-context="agenda"'));assert.ok(html.includes('data-municipality="Madrid" aria-pressed="true"'));assert.ok(html.includes('Madrid: 3 partidos'));assert.ok(!html.includes('NaN'));
  const metrics=madridSVG(geo,[{name:'Madrid',total:3,leads:2,signed:1}]);assert.ok(metrics.includes('filtrar los leads'));assert.ok(metrics.includes('3 leads en total, 2 en seguimiento, 1 firmas'));
});

test('Agenda: cada fin de semana mantiene su mapa y lista dentro de una única jornada semanal',()=>{
  const data={leads:[],matches:[game('adelantado',{date:'2026-12-10'}),game('primero',{date:'2026-12-12'}),game('segundo',{date:'2026-12-19',municipality:'Alcobendas'}),game('fuera',{date:'2026-12-22'})]};
  const first=agendaView(data,{}, {...options,weekStart:'2026-12-07'});assert.deepEqual(first.matches.map(m=>m.id),['adelantado','primero']);assert.equal(first.total,2);assert.equal(first.municipalities.length,1);
  const second=agendaView(data,{}, {...options,weekStart:'2026-12-14'});assert.deepEqual(second.matches.map(m=>m.id),['segundo']);assert.equal(second.municipalities[0].name,'Alcobendas');
});

test('Conversión: histórico completo y nuevos en seguimiento comparten criterio al filtrar y agrupar',()=>{
  const leads=[
    {brand:'united',origin:'historical',stage:'signed',category:'Juvenil',municipality:'Madrid',league:'Primera'},
    {brand:'united',source_key:'historic-row',stage:'pending_contact',category:'Juvenil',municipality:'Madrid',league:'Primera'},
    {brand:'united',origin:'new',stage:'signed',category:'Juvenil',municipality:'Madrid',league:'Primera'},
    {brand:'united',origin:'new',stage:'pending_contact',category:'Juvenil',municipality:'Madrid',league:'Primera'},
    {brand:'scouting',origin:'new',stage:'signed',category:'Juvenil',municipality:'Madrid',league:'Primera'},
  ];
  for(const [origin,base,signed] of [['historical',2,1],['new',1,1],['',3,2]]){
    const view=metricsView({leads,matches:[]},{brand:'united',origin,category:'Juvenil',municipality:'Madrid',league:'Primera'});
    const totals=leadTotals(view.leads);assert.equal(totals.conversionBase,base);assert.equal(totals.signed,signed);assert.equal(totals.conversion,signed/base*100);
    for(const key of ['category','municipality','league']){const [row]=groupedMetrics(view.leads,[],key,'owner');assert.equal(row.conversionBase,base);assert.equal(row.conversion,totals.conversion);}
  }
  assert.equal(leadTotals(leads.slice(0,2).map(l=>({...l,stage:l.stage==='pending_contact'?'contacted':l.stage}))).conversion,50);
  for(const sample of [[],[leads[3]]]){assert.equal(leadTotals(sample).conversionBase,0);assert.equal(leadTotals(sample).conversion,0);}
  assert.equal(groupedMetrics([], [{category:'Sin leads',watched_count:1}], 'category','owner')[0].conversion,0);
});
