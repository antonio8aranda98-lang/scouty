import test from 'node:test';
import assert from 'node:assert/strict';
import { CRMStore } from '../server/crm/store.js';
import { competitionScope,catalogFromProps,registryExclusions,fixturesFromCalendar,nextProps,RFFMSync } from '../server/crm/rffm.js';

const assign=(store,member,id)=>store.assign(store.get("SELECT * FROM users WHERE role='owner'"),id,{scoutId:member.id});
const unassign=(store,member,id)=>store.unassign(store.get("SELECT * FROM users WHERE role='owner'"),id,{scoutId:member.id,reason:'Rectificación de prueba'});
const now=()=>new Date('2026-12-08T19:00:00Z');
function setup(){const s=new CRMStore(':memory:',{municipalities:['Madrid'],now});const owner=s.addUser(null,{username:'antonio',name:'Antonio'},'test-hash',{bootstrap:true});const scout=s.addUser(owner,{username:'scout',name:'Ojeador'},'test-hash');s.replaceAgendaExclusions({season:'2026-2027',teams:[],revision:1,unresolved:0},now().toISOString());return{s,owner,scout};}
const fixture=(extra={})=>({sourceKey:'rffm:22:111',sourceUrl:'https://www.rffm.es/acta-partido/111',season:'2026-2027',competitionId:'100',groupId:'200',brand:'scouting',category:'Juvenil',league:'Primera Juvenil · Grupo 1',date:'2026-12-06',time:'12:00',home:'Local A',away:'Visitante B',homeId:'1',awayId:'2',venue:'Campo',municipality:'Madrid',notes:'',...extra});
function imported(s,owner,f=fixture()){s.importAgendaGroup(owner,{fixtures:[f],allKeys:[f.sourceKey],season:f.season,groupId:f.groupId,checkedAt:now().toISOString()});return s.get('SELECT match_id FROM rffm_matches WHERE source_key=?',f.sourceKey).match_id;}
function completed(s,scout,id){assign(s,scout,id);let r=s.openReport(scout,id);const p=r.draft.players[0];p.data={name:'Perfil de prueba',number:'7',team:'Local A',contact:'family@example.test'};r.draft.data.result='2-1';r.draft.report={general:'',players:[{id:p.id,summary:'He observado buena lectura del espacio.'}],conclusion:''};r.draft.stale=false;r.draft.reviewed=true;r=s.saveReport(scout,r.id,{draft:r.draft,revision:r.revision});s.publish(scout,r.id,{revision:r.revision});return r;}

test('RFFM: catálogo explícito por fútbol, sexo y edad; todas las ligas solicitadas y ninguna división juvenil excluida',()=>{
  const c=n=>({codigo:'123',nombre:n,codigo_tipo_juego:'1',tipo_competicion:'2'});
  for(const name of ['PRIMERA DIVISIÓN AUTONÓMICA JUVENIL','PREFERENTE JUVENIL','PRIMERA JUVENIL','SEGUNDA JUVENIL','SUPERLIGA CADETE','DIVISIÓN DE HONOR CADETE','SEGUNDA CADETE'])assert.equal(competitionScope(c(name)).brand,'scouting');
  for(const name of ['PRIMERA DIVISIÓN AUTONÓMICA FEMENINO','PREFERENTE FÚTBOL FEMENINO','PRIMERA FÚTBOL FEMENINO','PRIMERA DIVISIÓN AUTONÓMICA FEMENINO JUVENIL','PREFERENTE FEMENINO JUVENIL','PRIMERA FEMENINO JUVENIL'])assert.equal(competitionScope(c(name)).brand,'united');
  for(const name of ['NACIONAL JUVENIL','DIVISIÓN DE HONOR JUVENIL','PRIMERA FEMENINO CADETE','COPA JUVENIL','PRIMERA AFICIONADO','INFANTIL FEMENINO F11'])assert.equal(competitionScope(c(name)),null);
  assert.equal(competitionScope({...c('PRIMERA JUVENIL'),codigo_tipo_juego:'3'}),null);
  assert.throws(()=>catalogFromProps({}),/temporada/);
  assert.equal(nextProps('<script id="__NEXT_DATA__">{"props":{"pageProps":{"ok":true}}}</script>').ok,true);
});
test('RFHF: exclusiones mínimas por ID exacto, temporada, altas pendientes y bajas, sin copiar datos de jugadores',()=>{
  const reg={schema_version:1,initialized:true,revision:7,season:'2026-2027',players:[
    {federation:'madrid',name:'Nombre privado',source:'https://www.rffm.es/fichaequipo/123',age_category:'juvenil'},
    {federation:'madrid',source:'https://www.rffm.es/fichaequipo/124',active:false},
    {federation:'madrid',source:'https://www.rffm.es/fichaequipo/125',awaiting_team_source:true,age_category:'juvenil'},
    {federation:'madrid',source:'https://www.rffm.es/fichajugador/999',team_id:'126',season_id:'22'},
    {federation:'madrid',source:'https://www.rffm.es/fichajugador/998',team_id:'127',season_id:'21',age_category:'juvenil'},
    {federation:'catalunya',source:'https://www.rffm.es/fichaequipo/128'},
    {federation:'madrid',source:'https://evil.example/fichaequipo/129'},
  ]};
  reg.players[0].id='portfolio-1';
  const x=registryExclusions(reg,'2026-2027','22');assert.deepEqual(x.teams,['123','126']);assert.equal(x.unresolved,2);assert.ok(!JSON.stringify(x).includes('Nombre privado'));
  assert.throws(()=>registryExclusions(reg,'2025-2026','21'),/temporada/);
  const feed={schema_version:1,season:'2026-2027',registry_revision:7,players:[{id:'portfolio-1',provider:'federation',team_id:'123',additional_teams:[{team_id:'130',team_source:'https://www.rffm.es/fichaequipo/130',season_id:'22'}]}]};
  assert.deepEqual(registryExclusions(reg,'2026-2027','22',feed).teams,['123','126','130']);
  assert.throws(()=>registryExclusions(reg,'2026-2027','22',{...feed,registry_revision:6}),/pendientes/);
  feed.players[0].team_id='999';assert.ok(!registryExclusions(reg,'2026-2027','22',feed).teams.includes('130')); 
});
test('RFFM: normaliza fechas y mantiene encuentros sin fecha o desplazados fuera de ventana bajo revisión',()=>{
  const scope={id:'100',name:'PRIMERA JUVENIL',brand:'scouting',category:'Juvenil'},game={codacta:'111',codigo_equipo_local:'1',codigo_equipo_visitante:'2',equipo_local:'Local A',equipo_visitante:'Visitante B',fecha:'12-12-2026',hora:'9:30',campo:'Campo'};
  const calendar={temporada:'2026-2027',competicion:'PRIMERA JUVENIL',grupo:'Grupo 1',rounds:[{equipos:[game,{...game,codacta:'112',fecha:'29-02-2027'},{...game,codacta:'113',fecha:'23-01-2027'},{...game,codacta:'0'}]}]};
  const x=fixturesFromCalendar(calendar,scope,{season:'2026-2027',seasonId:'22',groupId:'200',from:'2026-12-08',to:'2026-12-21',trackedKeys:['rffm:22:113']});
  assert.throws(()=>fixturesFromCalendar(calendar,scope,{season:'2026-2027',groupName:'Grupo 9'}),/otro grupo/);
  assert.equal(x.fixtures.length,2);assert.equal(x.fixtures[0].time,'09:30');assert.ok(x.unavailableKeys.includes('rffm:22:112'));assert.ok(!JSON.stringify(x).includes('escudo'));
  assert.throws(()=>fixturesFromCalendar({...calendar,rounds:[{equipos:[]}]},scope,{season:'2026-2027'}),/vacío/);
  assert.throws(()=>fixturesFromCalendar({...calendar,temporada:'2025-2026'},scope,{season:'2026-2027'}),/confirma/);
});
test('Agenda: importación idempotente, equipos HUNDRA excluidos y reserva global incluso con cambio de nombre',()=>{
  const {s,owner,scout}=setup();try{
    const id=imported(s,owner);imported(s,owner);assert.equal(s.get('SELECT COUNT(*) n FROM matches').n,1);
    s.replaceAgendaExclusions({season:'2026-2027',teams:['1'],revision:2,unresolved:0},now().toISOString());
    let card=s.listMatches(owner)[0];assert.deepEqual(card.excluded_teams,['Local A']);assert.deepEqual(card.target_teams,['Visitante B']);assign(s,scout,id);
    assert.deepEqual(s.openReport(scout,id).targets,['Visitante B']);
    unassign(s,scout,id);s.replaceAgendaExclusions({season:'2026-2027',teams:[],revision:3,unresolved:0},now().toISOString());
    completed(s,scout,id);
    const next=imported(s,owner,fixture({sourceKey:'rffm:22:114',home:'Local A renombrado',away:'Otro rival',homeId:'1',awayId:'3',date:'2026-12-13'}));
    card=s.listMatches(owner).find(m=>m.id===next);assert.equal(card.home_seen,true);assert.equal(card.availability,'orange');assert.deepEqual(card.target_teams,['Otro rival']);
    const cadete=imported(s,owner,fixture({sourceKey:'rffm:22:115',home:'Local A renombrado',away:'Otro cadete',homeId:'1',awayId:'4',category:'Cadete',groupId:'201'}));assert.equal(s.listMatches(owner).find(m=>m.id===cadete).home_seen,false);
    assert.equal(s.commissions(scout,'2026-12').totalCents,2500);
  }finally{s.close();}
});
test('Agenda: reprogramación reservada necesita confirmación, invalida revisión y protege el máximo mensual',()=>{
  const {s,owner,scout}=setup();try{
    const id=imported(s,owner);assign(s,scout,id);const r=s.openReport(scout,id);r.draft.reviewed=true;r.draft.notes.general='Conservar estas notas';s.run('UPDATE reports SET draft=? WHERE id=?',JSON.stringify(r.draft),r.id);
    imported(s,owner,fixture({date:'2027-01-03',time:'17:00'}));let m=s.match(id);
    assert.equal(m.date,'2026-12-06');assert.equal(m.needs_review,1);assert.throws(()=>assign(s,scout,id),/revisar/);
    assert.throws(()=>s.applyAgendaChange(scout,id,{revision:m.revision,checkedAt:m.source_checked_at}),/Solo Antonio/);
    s.applyAgendaChange(owner,id,{revision:m.revision,checkedAt:m.source_checked_at});assert.equal(s.match(id).date,'2027-01-03');assert.equal(s.report(scout,r.id).draft.notes.general,'Conservar estas notas');assert.equal(s.report(scout,r.id).draft.reviewed,false);assert.equal(s.report(scout,r.id).draft.data.date,'2027-01-03');
    for(let i=0;i<12;i++){const f=s.createMatch(owner,{brand:'united',date:'2027-02-07',category:'Juvenil',home:`Otro ${i}`,away:`Rival ${i}`});assign(s,scout,f.id);}
    imported(s,owner,fixture({date:'2027-02-06'}));m=s.match(id);assert.throws(()=>s.applyAgendaChange(owner,id,{revision:m.revision,checkedAt:m.source_checked_at}),/12 partidos/);assert.equal(s.match(id).date,'2027-01-03');
    assert.equal(s.commissions(scout,'2026-12').totalCents,0);
  }finally{s.close();}
});
test('Agenda: cambios tras un informe enviado no reescriben evidencias ni comisiones; fuente fallida no vacía la agenda',()=>{
  const {s,owner,scout}=setup();try{
    const id=imported(s,owner),r=completed(s,scout,id),draft=s.report(scout,r.id).draft;
    imported(s,owner,fixture({date:'2027-01-03'}));const m=s.match(id);assert.throws(()=>s.applyAgendaChange(owner,id,{revision:m.revision,checkedAt:m.source_checked_at}),/conserva/);
    assert.equal(s.match(id).date,'2026-12-06');assert.deepEqual(s.report(scout,r.id).draft,draft);assert.equal(s.commissions(scout,'2026-12').baseCents,2500);assert.equal(s.commissions(scout,'2027-01').baseCents,0);
    s.importAgendaGroup(owner,{fixtures:[],allKeys:[],season:'2026-2027',groupId:'200',checkedAt:now().toISOString()});assert.equal(s.match(id).source_available,0);assert.equal(s.get('SELECT COUNT(*) n FROM matches').n,1);assert.equal(s.commissions(scout,'2026-12').baseCents,2500);
  }finally{s.close();}
});
test('Agenda: antigüedad y errores 429 bloquean nuevas reservas, respetan Retry-After y conservan últimos datos',async()=>{
  const {s,owner,scout}=setup();try{
    const id=imported(s,owner);s.run("UPDATE rffm_matches SET checked_at='2026-12-01T10:00:00Z'");assert.throws(()=>assign(s,scout,id),/actualizarse/);
    let calls=0;const sync=new RFFMSync(s,{now,requestGap:0,pause:async()=>{},fetchImpl:async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'7200'}});}});
    await sync.run(owner);assert.equal(sync.status().retryAt,'2026-12-08T21:00:00.000Z');assert.equal(sync.status().running,false);await sync.run(owner);await sync.run(owner,{repairLocations:true});assert.equal(calls,1);assert.equal(s.get('SELECT COUNT(*) n FROM matches').n,1);
  }finally{s.close();}
});

test('Agenda: pasada completa enumera cada grupo, conserva fallos parciales y solo consulta fuentes previstas',async()=>{
  const {s,owner}=setup();
  const competitions=['PRIMERA JUVENIL','PRIMERA CADETE','PRIMERA FEMENINO JUVENIL','PRIMERA FÚTBOL FEMENINO'].map((nombre,i)=>({codigo:String(100+i),nombre,codigo_tipo_juego:'1',tipo_competicion:'2'}));
  const catalog={season:{cod_temporada:'22',nombre:'2026-2027'},competitions};
  const props=p=>new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:p}})}</script>`);
  let failGroup=false;const urls=[];
  const fake=async url=>{
    urls.push(url);const u=new URL(url);
    if(u.hostname==='rfhf-control-antonio.opalescentpaper1.chatgpt.site')return Response.json({schema_version:1,initialized:true,revision:1,season:'2026-2027',players:[]});
    if(u.hostname==='raw.githubusercontent.com')return Response.json({verified_on:'2026-12-08',registry_revision:1,season:'2026-2027',players:[]});
    assert.equal(u.hostname,'www.rffm.es');
    if(u.pathname.endsWith('resultados-y-jornadas'))return props(catalog);
    if(u.pathname==='/api/groups')return Response.json([{codigo:String(Number(u.searchParams.get('competicion'))+100),nombre:'Grupo 1'}]);
    if(u.pathname.endsWith('/calendario')){
      const comp=competitions.find(c=>c.codigo===u.searchParams.get('competicion'));
      if(failGroup&&comp.codigo==='100')return new Response('',{status:503});
      const game={codacta:String(Number(comp.codigo)+1000),codigo_equipo_local:comp.codigo,codigo_equipo_visitante:String(Number(comp.codigo)+10),equipo_local:`Local ${comp.codigo}`,equipo_visitante:`Rival ${comp.codigo}`,fecha:'12-12-2026',hora:'18:00',campo:'Campo de prueba'};
      return props({calendar:{temporada:'2026-2027',competicion:comp.nombre,grupo:'Grupo 1',rounds:[{equipos:[game]}]}});
    }
    throw new Error('URL inesperada');
  };
  try{
    const sync=new RFFMSync(s,{now,requestGap:0,pause:async()=>{},fetchImpl:fake});await sync.run(owner);
    assert.equal(sync.status().processed,4);assert.equal(sync.status().errors,0);assert.ok(sync.status().completedAt);assert.equal(s.get('SELECT COUNT(*) n FROM matches').n,4);
    assert.equal(urls.filter(u=>u.includes('/api/groups')).length,4);
    const before=s.all('SELECT id,date FROM matches ORDER BY id');failGroup=true;s.setAgendaState('status',{...sync.status(),retryAt:null});await sync.run(owner);
    assert.equal(sync.status().errors,1);assert.equal(sync.status().processed,3);assert.deepEqual(s.all('SELECT id,date FROM matches ORDER BY id'),before);assert.equal(s.get('SELECT COUNT(*) n FROM rffm_matches WHERE available=1').n,4);
  }finally{s.close();}
});

test('Agenda: enriquecer municipio no bloquea reservas ni altera un partido ya visto',()=>{
 const {s,owner,scout}=setup();try{
  const id=imported(s,owner,fixture({municipality:''}));assign(s,scout,id);s.openReport(scout,id);
  imported(s,owner,fixture({municipality:'Madrid'}));assert.equal(s.match(id).needs_review,0);assert.equal(s.match(id).municipality,'Madrid');
  completed(s,scout,id);imported(s,owner,fixture({municipality:''}));assert.equal(s.match(id).municipality,'Madrid');assert.equal(s.match(id).needs_review,0);assert.equal(s.commissions(scout,'2026-12').baseCents,2500);
 }finally{s.close();}
});

test('Agenda: localiza todos los campos, también los que superaban el antiguo límite de 60 consultas',async()=>{
 const {s,owner}=setup();s.municipalities.add('Móstoles');
 const competitions=['PRIMERA JUVENIL','PRIMERA CADETE','PRIMERA FEMENINO JUVENIL','PRIMERA FÚTBOL FEMENINO'].map((nombre,i)=>({codigo:String(100+i),nombre,codigo_tipo_juego:'1',tipo_competicion:'2'}));
 const props=p=>new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:p}})}</script>`);let fieldCalls=0;
 const fake=async url=>{
  const u=new URL(url);
  if(u.hostname==='rfhf-control-antonio.opalescentpaper1.chatgpt.site')return Response.json({schema_version:1,initialized:true,revision:1,season:'2026-2027',players:[]});
  if(u.hostname==='raw.githubusercontent.com')return Response.json({verified_on:'2026-12-08',registry_revision:1,season:'2026-2027',players:[]});
  if(u.pathname.endsWith('resultados-y-jornadas'))return props({season:{cod_temporada:'22',nombre:'2026-2027'},competitions});
  if(u.pathname==='/api/groups')return Response.json([{codigo:String(Number(u.searchParams.get('competicion'))+100),nombre:'Grupo 1'}]);
  if(u.pathname.startsWith('/campo/')){fieldCalls++;return props({field:{localidad:'Móstoles'}});}
  if(u.pathname.endsWith('/calendario')){
   const comp=competitions.find(c=>c.codigo===u.searchParams.get('competicion'));
   return props({calendar:{temporada:'2026-2027',competicion:comp.nombre,grupo:'Grupo 1',rounds:[{equipos:Array.from({length:16},(_,i)=>({codacta:String(Number(comp.codigo)*1000+i),codigo_equipo_local:String(Number(comp.codigo)*1000+i+1),codigo_equipo_visitante:String(Number(comp.codigo)*1000+i+101),equipo_local:`Local ${i}`,equipo_visitante:`Rival ${i}`,fecha:'12-12-2026',hora:'18:00',campo:`Campo ${comp.codigo}-${i}`,codigo_campo:String(Number(comp.codigo)*100+i)}))}]}});
  }
  throw new Error('URL inesperada');
 };
 try{
  const sync=new RFFMSync(s,{now,requestGap:0,pause:async()=>{},fetchImpl:fake});await sync.run(owner);
  assert.equal(fieldCalls,64);assert.equal(s.get("SELECT COUNT(*) n FROM matches WHERE municipality='Móstoles'").n,64);assert.equal(sync.status().locationsUnconfirmed,0);assert.equal(sync.status().locationsTotal,64);assert.equal(sync.status().to,'2026-12-20');
  s.setAgendaState('status',{...sync.status(),retryAt:null});await sync.run(owner);assert.equal(fieldCalls,64,'La segunda pasada reutiliza las localidades verificadas');
 }finally{s.close();}
});
