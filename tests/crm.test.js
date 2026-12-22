import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CRMStore } from '../server/crm/store.js';
import { createCRMApp, configFromEnv } from '../server/crm/index.js';
import { hashPassword, verifyPassword } from '../server/crm/auth.js';
import { filteredData, groupedMetrics, madridSVG } from '../src/crm/analytics.js';
import { STAGES } from '../server/crm/domain.js';
import { STAGE_NAMES } from '../src/crm/analytics.js';
const assign=(store,member,id)=>store.assign(store.get("SELECT * FROM users WHERE role='owner'"),id,{scoutId:member.id});
const unassign=(store,member,id)=>store.unassign(store.get("SELECT * FROM users WHERE role='owner'"),id,{scoutId:member.id,reason:'Rectificación de prueba'});
const clock=()=>new Date('2026-12-08T19:00:00Z');
function setup(filename=':memory:'){
  const s=new CRMStore(filename,{municipalities:['Madrid','Alcobendas'],now:clock});
  const owner=s.addUser(null,{username:'antonio',name:'Antonio'},'owner-test-hash',{bootstrap:true});
  const alice=s.addUser(owner,{username:'alicia',name:'Alicia'},'alice-test-hash'),bob=s.addUser(owner,{username:'bruno',name:'Bruno'},'bob-test-hash');return{s,owner,alice,bob};
}
function match(s,owner,input={}){return s.createMatch(owner,{brand:'scouting',date:'2026-12-06',home:'Local',away:`Visitante ${input.home || 'Local'}`,category:'Juvenil',municipality:'Madrid',...input});}
function report(s,actor,m,{contact='familia@example.test',summary='He observado buen control orientado.',reviewed=true}={}){
  assign(s,actor,m.id);const r=s.openReport(actor,m.id),d=r.draft,p=d.players[0];
  d.data.result='2-1';p.data={name:'Alex Prueba',number:'7',team:m.home,contact};d.report={general:'He observado un partido abierto.',players:[{id:p.id,summary}],conclusion:''};d.stale=false;d.reviewed=reviewed;
  return s.saveReport(actor,r.id,{draft:d,revision:r.revision});
}
test('CRM: límite real de 12 partidos por mes y base compartida entre marcas',()=>{
  const {s,owner,alice}=setup();try{
    for(let i=0;i<12;i++){const m=match(s,owner,{home:`Local ${i}`,brand:i%2?'united':'scouting'});assign(s,alice,m.id);assign(s,alice,m.id);}
    const extra=match(s,owner,{home:'Partido trece'});assert.throws(()=>assign(s,alice,extra.id),/12 partidos/);
    const january=match(s,owner,{home:'Enero',date:'2027-01-03'});assign(s,alice,january.id);
    assert.equal(s.commissions(alice,'2026-12').totalCents,0);
    const first=s.listMatches(alice).find(m=>m.date==='2026-12-06'),r=report(s,alice,first);s.publish(alice,r.id,{revision:r.revision});
    assert.equal(s.commissions(alice,'2026-12').baseCents,2500);
    assert.throws(()=>unassign(s,alice,first.id),/pendiente/);
  }finally{s.close();}
});
test('CRM: nueve etapas exactas y guardado de borradores manuales inicialmente vacíos',()=>{
  assert.deepEqual(Object.keys(STAGES),['pending_contact','contacted','replied','met','contract_sent','cold','warm','hot','signed']);assert.deepEqual(STAGES,STAGE_NAMES);
  const {s,owner,alice}=setup();try{
    const m=match(s,owner);assign(s,alice,m.id);let r=s.openReport(alice,m.id);
    const d=r.draft;d.report={general:'',conclusion:'',players:d.players.map(p=>({id:p.id,summary:''}))};
    r=s.saveReport(alice,r.id,{draft:d,revision:r.revision});assert.equal(r.draft.report.players[0].summary,'');
    r.draft.report.players[0].summary='Primera valoración manual.';r=s.saveReport(alice,r.id,{draft:r.draft,revision:r.revision});assert.equal(r.draft.report.players[0].summary,'Primera valoración manual.');
  }finally{s.close();}
});
test('CRM: mismo lead para Antonio y su ojeador, estado solo del propietario y aislamiento entre colaboradores',()=>{
  const {s,owner,alice,bob}=setup();try{
    const m=match(s,owner),r=report(s,alice,m);s.publish(alice,r.id,{revision:r.revision});
    const lead=s.leads(alice)[0];assert.equal(s.leads(owner)[0].id,lead.id);assert.equal(s.leads(bob).length,0);
    assert.throws(()=>s.lead(bob,lead.id),/no encontrado/);assert.throws(()=>s.report(bob,r.id),/no encontrado/);
    assert.throws(()=>s.updateLead(alice,lead.id,{revision:1,stage:'hot'}),/Solo Antonio/);
    s.updateLead(owner,lead.id,{revision:1,stage:'hot',ownerNotes:'Voy a contactar con la familia.'});
    assert.equal(s.lead(alice,lead.id).stage,'hot');assert.equal(s.lead(alice,lead.id).owner_notes,undefined);assert.equal(s.lead(owner,lead.id).owner_notes,'Voy a contactar con la familia.');
    assert.throws(()=>s.updateLead(owner,lead.id,{revision:1,stage:'cold'}),/ha cambiado/);
    assert.throws(()=>s.updateLead(owner,lead.id,{revision:2,scoutId:bob.id}),/conserva/);
    assert.equal(s.publish(alice,r.id,{revision:1}).alreadyPublished,true);assert.equal(s.leads(owner).length,1);assert.equal(s.commissions(alice,'2026-12').baseCents,2500);
    assert.throws(()=>s.saveReport(alice,r.id,{draft:r.draft,revision:1}),/evidencia/);
    assert.equal(s.commissions(bob,'2026-12',alice.id).totalCents,0);
  }finally{s.close();}
});
test('CRM: semáforo global, reserva entre ojeadores y una observación por equipo y categoría',()=>{
  const {s,owner,alice,bob}=setup();try{
    const first=match(s,owner),repeat=match(s,owner,{date:'2026-12-07'}),half=match(s,owner,{home:'Club Nuevo',away:first.home,date:'2026-12-07'});
    assert.equal(s.listMatches(owner).find(m=>m.id===first.id).availability,'green');
    assign(s,alice,first.id);assert.equal(s.listMatches(owner).find(m=>m.id===repeat.id).reserved,true);assert.throws(()=>assign(s,bob,repeat.id),/reservado/);
    unassign(s,alice,first.id);assign(s,bob,repeat.id);unassign(s,bob,repeat.id);
    const r=report(s,alice,first);s.publish(alice,r.id,{revision:r.revision});
    assert.equal(s.listMatches(owner).find(m=>m.id===repeat.id).availability,'red');assert.throws(()=>assign(s,bob,repeat.id),/dos equipos/);
    assert.equal(s.listMatches(owner).find(m=>m.id===half.id).availability,'orange');assign(s,bob,half.id);
    let b=report(s,bob,half);assert.deepEqual(b.targets,['Club Nuevo']);b.draft.players[0].data.team=first.home;b=s.saveReport(bob,b.id,{draft:b.draft,revision:b.revision});
    assert.throws(()=>s.publish(bob,b.id,{revision:b.revision}),/únicamente/);assert.equal(s.commissions(bob,'2026-12').totalCents,0);
    const otherCategory=match(s,owner,{date:'2026-12-07',category:'Sénior'});assign(s,bob,otherCategory.id);
    assert.equal(s.listMatches(bob).find(m=>m.id===otherCategory.id).availability,'green');
    assert.throws(()=>s.createMatch(owner,{brand:'united',date:'2026-12-07',home:'A',away:'B',category:''}),/obligatorios/);
  }finally{s.close();}
});
test('CRM: sin contacto se conserva pendiente y no entra en métricas activas; añadir contacto lo desbloquea',()=>{
  const {s,owner,alice}=setup();try{
    const m=match(s,owner),r=report(s,alice,m,{contact:''});s.publish(alice,r.id,{revision:r.revision});let lead=s.leads(owner)[0];
    assert.equal(lead.stage,'pending_contact');assert.equal(s.commissions(alice,'2026-12').totalCents,2500);
    assert.throws(()=>s.signLead(owner,lead.id,{revision:1,date:'2026-12-07'}),/contacto/);
    const metrics=groupedMetrics([lead],[],'municipality','owner');assert.equal(metrics[0].total,1);assert.equal(metrics[0].pending,1);assert.equal(metrics[0].leads,0);assert.equal(metrics[0].conversion,0);
    lead=s.updateLead(owner,lead.id,{revision:1,stage:'hot'});assert.equal(lead.stage,'pending_contact');
    lead=s.updateLead(owner,lead.id,{revision:2,contact:'familia@example.test'});assert.equal(lead.stage,'contacted');assert.equal(s.leads(alice)[0].contact,'familia@example.test');
  }finally{s.close();}
});
test('CRM: firmas por marca y fecha real, sin duplicados y rectificaciones trazables',()=>{
  const {s,owner,alice}=setup();try{
    for(const brand of ['scouting','united']){const m=match(s,owner,{brand,home:brand}),r=report(s,alice,m);s.publish(alice,r.id,{revision:r.revision});}
    const [a,b]=s.leads(owner);s.signLead(owner,a.id,{revision:1,date:'2026-11-30'});s.signLead(owner,b.id,{revision:1,date:'2026-12-07'});
    const c=s.commissions(alice,'2026-12');assert.equal(c.baseCents,5000);assert.equal(c.bonusCents,b.brand==='united'?15000:10000);
    assert.equal(s.commissions(alice,'2026-11').baseCents,0);assert.equal(s.commissions(alice,'2026-11').bonusCents,a.brand==='united'?15000:10000);
    assert.throws(()=>s.signLead(owner,a.id,{revision:2,date:'2026-12-07'}),/ya está/);
    assert.throws(()=>s.updateLead(owner,a.id,{revision:2,stage:'cold'}),/rectifica/);
    assert.throws(()=>s.voidSignature(owner,a.id,{revision:2,reason:''}),/obligatorios/);
    s.voidSignature(owner,a.id,{revision:2,reason:'La fecha de firma era incorrecta.'});assert.equal(s.commissions(alice,'2026-11').bonusCents,0);
    assert.equal(s.get("SELECT COUNT(*) n FROM audit WHERE action='lead.signature.rectify'").n,1);
    assert.throws(()=>s.signLead(owner,a.id,{revision:3,date:'2026-12-09'}),/futuras/);
  }finally{s.close();}
});
test('CRM: no se cobra al elegir, sin revisión o sin valoración, ni por un partido futuro',()=>{
  const {s,owner,alice}=setup();try{
    const m=match(s,owner),r=report(s,alice,m,{summary:''});assert.throws(()=>s.publish(alice,r.id,{revision:r.revision}),/valoración/);assert.equal(s.commissions(alice,'2026-12').totalCents,0);assert.equal(s.leads(owner).length,0);
    const future=match(s,owner,{home:'Futuro',date:'2026-12-12'}),f=report(s,alice,future);assert.throws(()=>s.publish(alice,f.id,{revision:f.revision}),/futuro/);
    const noReview=match(s,owner,{home:'Sin revisar'}),n=report(s,alice,noReview,{reviewed:false});assert.throws(()=>s.publish(alice,n.id,{revision:n.revision}),/revisión/);
  }finally{s.close();}
});
test('CRM: importación histórica idempotente por fila, sin suponer identidad, responsable ni fechas',()=>{
  const {s,owner,alice}=setup();try{
    const source={sourceId:'fixture/FEMENINO UNITED',values:[[],[],['MES','NIVEL','CONTESTA','NOMBRE','REUNIDA','ESTADO','FIRMADA','COMENTARIOS'],['','ALTO','SI','Jugadora de prueba','SI','TEMPLADA','SI','Comentario original','agosto 2027'],['','','','Jugadora de prueba','','FRIA','','Otro registro']]};
    assert.deepEqual(s.importUnited(owner,source),{added:2,existing:0});assert.deepEqual(s.importUnited(owner,source),{added:0,existing:2});
    const rows=s.leads(owner);assert.equal(rows.length,2);assert.equal(rows.find(l=>l.stage==='signed').signed_date,null);assert.equal(rows.find(l=>l.stage==='signed').source.cells[8],'agosto 2027');
    assert.equal(rows.every(l=>l.scout_id===null && l.observed_date==='' && l.team===''),true);assert.equal(s.leads(alice).length,0);assert.equal(s.commissions(owner,'2026-12',alice.id).totalCents,0);
    assert.ok(rows.every(l=>l.origin==='historical'));
    for(const lead of rows){
      assert.throws(()=>s.updateLead(owner,lead.id,{revision:lead.revision,stage:'hot',ownerNotes:'Cambio'}),/solo de consulta/);
      assert.throws(()=>s.signLead(owner,lead.id,{revision:lead.revision,date:'2026-12-07'}),/solo de consulta/);
      assert.throws(()=>s.voidSignature(owner,lead.id,{revision:lead.revision,reason:'Rectificación'}),/solo de consulta/);
    }
    assert.deepEqual(s.leads(owner),rows);
    const m=match(s,owner),r=report(s,alice,m);s.publish(alice,r.id,{revision:r.revision});
    const all={leads:s.leads(owner),matches:s.listMatches(owner)};
    assert.equal(filteredData(all,{origin:'new'}).leads.length,1);
    assert.equal(filteredData(all,{origin:'historical'}).leads.length,2);
    assert.equal(filteredData(all,{origin:'historical'}).matches.length,0);
    assert.equal(filteredData(all).leads.length,3);
    assert.equal(groupedMetrics(all.leads,[],'brand','owner').find(g=>g.name==='united').signed,1);
    assert.throws(()=>s.importUnited(alice,source),/Solo Antonio/);
  }finally{s.close();}
});
test('CRM: persistencia y copia SQLite consistente',()=>{
  const dir=mkdtempSync(join(tmpdir(),'scouty-crm-')),filename=join(dir,'private.sqlite');let s;
  try{
    const fixture=setup(filename);s=fixture.s;const m=match(s,fixture.owner),r=report(s,fixture.alice,m);s.publish(fixture.alice,r.id,{revision:r.revision});const backup=join(dir,'copy.sqlite');s.db.prepare('VACUUM INTO ?').run(backup);s.close();
    s=new CRMStore(filename);assert.equal(s.leads(fixture.alice).length,1);assert.equal(s.commissions(fixture.alice,'2026-12').baseCents,2500);s.close();s=new CRMStore(backup);assert.equal(s.get('PRAGMA integrity_check').integrity_check,'ok');assert.equal(s.leads(fixture.owner).length,1);
  }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});
test('CRM: métricas separan desconocidos, pendientes y periodos, mapa escapa etiquetas',()=>{
  const sample={leads:[{brand:'united',observed_date:'',stage:'signed',category:'',municipality:''},{brand:'scouting',observed_date:'2026-12-06',stage:'pending_contact',municipality:'Madrid'},{brand:'united',observed_date:'2026-12-06',stage:'selected',category:'Juvenil',municipality:'Madrid'}],matches:[]};
  assert.equal(filteredData(sample,{month:'2026-12'}).leads.length,2);assert.equal(filteredData(sample,{brand:'united'}).leads.length,2);
  const groups=groupedMetrics(sample.leads,[],'municipality','owner');assert.equal(groups.find(x=>x.name==='Madrid').leads,1);assert.equal(groups.find(x=>x.name==='Sin indicar').signed,1);
  const geo=JSON.parse(readFileSync(new URL('../public/madrid-municipios.json',import.meta.url)));assert.ok(geo.features.length>=179);const svg=madridSVG(geo,groups);assert.ok(svg.includes('data-municipality="Madrid"'));assert.ok(!svg.includes('NaN'));
});
test('CRM: Antonio supervisa las reservas de todos los ojeadores y conserva informes pendientes de semanas anteriores',()=>{
  const {s,owner,alice,bob}=setup();try{
    const oldPending=match(s,owner,{home:'Pendiente antiguo',date:'2026-11-29'});assign(s,alice,oldPending.id);s.openReport(alice,oldPending.id);
    const upcoming=match(s,owner,{home:'Próximo de Bruno',date:'2026-12-12'});assign(s,bob,upcoming.id);
    const released=match(s,owner,{home:'Reserva liberada',date:'2026-12-12'});assign(s,alice,released.id);unassign(s,alice,released.id);
    const cancelled=match(s,owner,{home:'Partido cancelado',date:'2026-12-12'});assign(s,bob,cancelled.id);s.cancelMatch(owner,cancelled.id,{reason:'Cancelado en la fuente'});
    const own=match(s,owner,{home:'Observación personal de Antonio',date:'2026-12-12'});assert.throws(()=>s.claim(owner,own.id),/Solo Antonio/);assert.throws(()=>s.openReport(owner,own.id),/Solo los ojeadores/);
    const recent=match(s,owner,{home:'Informe de esta semana',date:'2026-12-07'}),r=report(s,alice,recent);s.publish(alice,r.id,{revision:r.revision});
    const previous=match(s,owner,{home:'Informe de la semana pasada',date:'2026-12-06'}),p=report(s,bob,previous);s.publish(bob,p.id,{revision:p.revision});
    let rows=s.teamSelections(owner);
    assert.deepEqual(rows.map(x=>x.match_id),[oldPending.id,recent.id,upcoming.id]);
    assert.equal(rows[0].scout_name,'Alicia');assert.equal(rows[0].draft_started,1);assert.equal(rows[1].state,'watched');assert.equal(rows[2].scout_id,bob.id);
    assert.ok(rows.every(x=>!('password_hash' in x)&&!('draft' in x)&&!('contact' in x)));
    assert.throws(()=>s.teamSelections(alice),/Solo Antonio/);assert.throws(()=>s.teamSelections(bob),/Solo Antonio/);
    unassign(s,bob,upcoming.id);assert.ok(!s.teamSelections(owner).some(x=>x.match_id===upcoming.id));
    s.updateUser(owner,alice.id,{active:false});assert.equal(s.teamSelections(owner)[0].scout_active,0);
    assert.equal(s.commissions(alice,'2026-11').baseCents,0);
  }finally{s.close();}
});
test('CRM: scrypt, configuración cerrada en producción y API protegida por sesión, CSRF y permisos',async()=>{
  const password='Clave solo de pruebas 2026!',hash=await hashPassword(password);assert.equal(await verifyPassword(password,hash),true);assert.equal(await verifyPassword('incorrecta',hash),false);
  assert.throws(()=>configFromEnv({NODE_ENV:'production'}),/CRM_ORIGIN/);assert.throws(()=>configFromEnv({NODE_ENV:'production',CRM_ORIGIN:'https://example.test'}),/CRM_DATA_DIR/);
  const {s,owner,alice,bob}=setup();s.run('UPDATE users SET password_hash=?',hash);
  const m=match(s,owner),r=report(s,alice,m);s.publish(alice,r.id,{revision:r.revision});
  const planned=match(s,owner,{home:'Próximo de Bruno',date:'2026-12-12'});assign(s,bob,planned.id);
  const config={...configFromEnv({}),origin:'http://127.0.0.1:0'};const {server}=await createCRMApp({config,store:s});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));config.origin=`http://127.0.0.1:${server.address().port}`;
  const call=(path,{method='GET',body,cookie,csrf,origin=config.origin}={})=>fetch(`${config.origin}/api/${path}`,{method,headers:{...(method==='GET'?{}:{'Content-Type':'application/json',Origin:origin}),...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const login=async username=>{const response=await call('login',{method:'POST',body:{username,password}});assert.equal(response.status,200);return{cookie:response.headers.get('set-cookie').split(';')[0],...(await response.json())};};
  try{
    assert.equal((await call('data')).status,401);const a=await login('alicia'),b=await login('bruno'),o=await login('antonio');
    assert.ok(a.cookie.startsWith('scouty_crm_local='));assert.equal(s.get('SELECT COUNT(*) n FROM sessions').n,3);assert.ok(!JSON.stringify(s.all('SELECT * FROM sessions')).includes(a.cookie.split('=')[1]));
    const bobData=await call('data',b).then(x=>x.json()),aliceData=await call('data',a).then(x=>x.json()),ownerData=await call('data',o).then(x=>x.json());
    assert.equal(bobData.leads.length,0);assert.ok(!('teamSelections' in bobData));assert.ok(!('teamSelections' in aliceData));
    assert.equal(ownerData.teamSelections.length,1);assert.equal(ownerData.teamSelections[0].match_id,planned.id);assert.equal(ownerData.teamSelections[0].scout_name,'Bruno');
    assert.equal((await call(`leads/${s.leads(owner)[0].id}`,b)).status,404);
    assert.equal((await call(`matches/${planned.id}/claim`,{...o,method:'POST',body:{}})).status,403);
    assert.equal((await call(`matches/${planned.id}/report`,{...o,method:'POST',body:{}})).status,403);
    for(const action of ['assign','unassign','claim','leave'])assert.equal((await call(`matches/${planned.id}/${action}`,{...a,method:'POST',body:{scoutId:alice.id,reason:'No autorizado'}})).status,403);
    assert.equal((await call('teams/birth-years',{...a,method:'POST',body:{matchId:planned.id}})).status,403);
    const external=await call('leads/external',{...a,method:'POST',body:{requestId:'http-external-0001',brand:'united',name:'Perfil externo',date:'2026-12-07',contact:'family@example.test',summary:'Buen pase.',sourceDescription:'Referencia directa'}});assert.equal(external.status,201);const externalLead=await external.json();assert.equal(externalLead.scout_id,alice.id);assert.equal((await call(`leads/${externalLead.id}`,b)).status,404);
    assert.equal((await call('users',{...a,method:'POST',body:{}})).status,403);
    assert.equal((await call('agenda/sync',{...a,method:'POST',body:{}})).status,403);
    assert.equal((await call('agenda/unknown/accept',{...a,method:'POST',body:{}})).status,403);
    assert.equal((await call(`leads/${s.leads(owner)[0].id}`,{...a,method:'PATCH',body:{stage:'hot'}})).status,403);
    s.importUnited(owner,{sourceId:'http-history',values:[[],[],[],['','','','Histórica de prueba','','','SI']]});
    const historical=s.leads(owner).find(l=>l.origin==='historical');
    for(const [suffix,method,body] of [['','PATCH',{stage:'hot'}],['/sign','POST',{date:'2026-12-07'}],['/void-signature','POST',{reason:'Rectificación'}]]){
      assert.equal((await call(`leads/${historical.id}${suffix}`,{...o,method,body:{revision:historical.revision,...body}})).status,403);
    }
    assert.equal((await call(`matches/${m.id}/watched`,{...a,method:'POST',body:{}})).status,404);
    assert.equal((await call('logout',{cookie:a.cookie,method:'POST',body:{}})).status,403);
    assert.equal((await call('logout',{...a,method:'POST',body:{},origin:'https://evil.test'})).status,403);
    const commission=await call(`commissions?month=2026-12&userId=${alice.id}`,b).then(x=>x.json());assert.equal(commission.user.id,bob.id);assert.equal(commission.totalCents,0);
    await call(`users/${alice.id}`,{...o,method:'PATCH',body:{active:false}});assert.equal((await call('data',a)).status,401);
    for(let i=0;i<5;i++)assert.equal((await call('login',{method:'POST',body:{username:'not-existing',password}})).status,401);
    assert.equal((await call('login',{method:'POST',body:{username:'not-existing',password}})).status,429);
  }finally{await new Promise(resolve=>server.close(resolve));s.close();}
});
