import test from 'node:test';
import assert from 'node:assert/strict';
import {CRMStore} from '../server/crm/store.js';
import {TeamBirthYears,rosterMembers,confirmedBirthYear} from '../server/crm/team-birth-years.js';
import {agendaView,madridSVG} from '../src/crm/analytics.js';
import {sixHourEnd,selectedYears,mapProjection,municipalitiesInRect} from '../src/crm/planning.js';
const now=()=>new Date('2026-12-08T19:00:00Z');
function setup(){const s=new CRMStore(':memory:',{municipalities:['Madrid','Móstoles','Alcobendas'],now});const owner=s.addUser(null,{username:'antonio',name:'Antonio'},'x',{bootstrap:true}),alice=s.addUser(owner,{username:'alicia',name:'Alicia'},'x'),bob=s.addUser(owner,{username:'bruno',name:'Bruno'},'x');return{s,owner,alice,bob};}
const fixture=(s,owner,extra={})=>s.createMatch(owner,{brand:'united',date:'2026-12-06',home:'Local A',away:'Rival B',category:'Juvenil',...extra});
test('Asignaciones: solo Antonio decide; retirada revoca acceso al borrador conservando sus notas',()=>{
 const {s,owner,alice,bob}=setup();try{
  const m=fixture(s,owner);assert.throws(()=>s.claim(alice,m.id),e=>e.status===403);assert.throws(()=>s.leave(alice,m.id),e=>e.status===403);
  assert.throws(()=>s.assign(alice,m.id,{scoutId:bob.id}),e=>e.status===403);assert.throws(()=>s.assign(owner,m.id,{scoutId:owner.id}),e=>e.status===400);
  assert.equal(s.listMatches(alice).length,0);s.assign(owner,m.id,{scoutId:alice.id});s.assign(owner,m.id,{scoutId:alice.id});assert.equal(s.listMatches(alice).length,1);assert.equal(s.listMatches(bob).length,0);
  let r=s.openReport(alice,m.id);r.draft.notes.general='Conservar observaciones';r=s.saveReport(alice,r.id,{draft:r.draft,revision:r.revision});
  assert.throws(()=>s.assign(owner,m.id,{scoutId:bob.id}),e=>e.status===409);assert.throws(()=>s.unassign(alice,m.id,{scoutId:alice.id,reason:'x'}),e=>e.status===403);
  assert.throws(()=>s.unassign(owner,m.id,{scoutId:alice.id}),e=>e.status===400);
  s.unassign(owner,m.id,{scoutId:alice.id,reason:'Cambio de planificación'});assert.equal(s.listMatches(alice).length,0);
  for(const action of [()=>s.report(alice,r.id),()=>s.saveReport(alice,r.id,{draft:r.draft,revision:r.revision}),()=>s.publish(alice,r.id,{revision:r.revision})])assert.throws(action,e=>[403,404].includes(e.status));
  assert.equal(s.report(owner,r.id).draft.notes.general,'Conservar observaciones');s.assign(owner,m.id,{scoutId:bob.id});assert.equal(s.openReport(bob,m.id).draft.notes.general,'');
  assert.equal(s.commissions(bob,'2026-12').totalCents,0);
 }finally{s.close();}
});
test('Lead externo: compartido con Antonio, privado para su creador, idempotente y bonus sin partido',()=>{
 const {s,owner,alice,bob}=setup();try{
  const input={requestId:'external-test-0001',brand:'united',name:'Perfil de prueba',date:'2026-12-07',summary:'Buen pase interior.',sourceDescription:'Referencia de entrenador',scoutId:bob.id,stage:'signed'};
  let lead=s.createExternalLead(alice,input);assert.equal(lead.scout_id,alice.id);assert.equal(lead.stage,'pending_contact');assert.equal(lead.origin,'new');assert.equal(lead.match_id,null);assert.equal(lead.external_source,input.sourceDescription);
  assert.equal(s.createExternalLead(alice,input).id,lead.id);assert.equal(s.leads(owner).length,1);assert.equal(s.leads(bob).length,0);assert.throws(()=>s.createExternalLead(bob,input),e=>e.status===409);
  assert.throws(()=>s.updateLead(alice,lead.id,{revision:lead.revision,stage:'hot'}),e=>e.status===403);
  assert.throws(()=>s.updateLead(owner,lead.id,{revision:lead.revision,scoutId:bob.id}),e=>e.status===400);
  lead=s.updateLead(owner,lead.id,{revision:lead.revision,contact:'family@example.test'});lead=s.signLead(owner,lead.id,{revision:lead.revision,date:'2026-12-08'});
  assert.equal(s.lead(alice,lead.id).stage,'signed');assert.equal(s.commissions(alice,'2026-12').bonusCents,15000);assert.equal(s.commissions(alice,'2026-12').baseCents,0);assert.equal(s.all('SELECT * FROM attendance').length,0);
  const h=s.createExternalLead(alice,{...input,requestId:'external-test-0002',brand:'scouting',contact:'family@example.test'});s.signLead(owner,h.id,{revision:h.revision,date:'2026-12-08'});assert.equal(s.commissions(alice,'2026-12').totalCents,25000);
  for(const change of [{brand:'other'},{date:'2026-12-10'},{summary:''},{contact:'x'},{municipality:'No existe'}])assert.throws(()=>s.createExternalLead(alice,{...input,requestId:'external-test-0003',...change}),e=>e.status===400);
 }finally{s.close();}
});
test('Agenda: combina día, horas inclusivas y varios municipios; sin hora nunca equivale a medianoche',()=>{
 const game=(id,extra={})=>({id,brand:'united',date:'2026-12-12',time:'10:00',municipality:'Madrid',home:'A',away:'B',venue:'Campo',category:'Juvenil',league:'Primera',...extra});
 const data={leads:[],matches:[game('madrid'),game('mostoles',{time:'15:00',municipality:'Móstoles'}),game('late',{time:'15:01'}),game('unknown',{time:''}),game('sunday',{date:'2026-12-13'}),game('other-zone',{municipality:'Alcobendas'}),game('wrong-brand',{brand:'scouting'})]};
 const view=agendaView(data,{brand:'united',day:'2026-12-12',timeFrom:'09:00',timeTo:'15:00',municipalities:['Madrid','Móstoles']},{role:'owner',today:'2026-12-08',weekStart:'2026-12-07'});
 assert.deepEqual(view.matches.map(m=>m.id),['madrid','mostoles']);assert.equal(view.total,3);assert.equal(view.municipalities.find(x=>x.name==='Alcobendas').fixtures,1);
 assert.equal(agendaView(data,{timeFrom:'16:00',timeTo:'10:00'},{role:'owner',today:'2026-12-08'}).matches.length,0);
 assert.equal(agendaView(data,{}, {role:'collaborator',today:'2026-12-08'}).matches.length,0);
 data.matches[0].my_state='planned';assert.deepEqual(agendaView(data,{}, {role:'collaborator',today:'2026-12-08'}).matches.map(m=>m.id),['madrid']);
 assert.equal(sixHourEnd('09:00'),'15:00');assert.equal(sixHourEnd('20:00'),null);assert.equal(sixHourEnd('bad'),null);
});
test('Mapa: el recuadro selecciona geometrías que toca, y los municipios seleccionados mantienen aria-pressed',()=>{
 const polygon=(name,ring,selectable=true)=>({properties:{NAMEUNIT:name,selectable},geometry:{type:'Polygon',coordinates:[ring]}});
 const geo={features:[polygon('A',[[0,0],[1,0],[1,1],[0,1],[0,0]]),polygon('B',[[2,0],[3,0],[3,1],[2,1],[2,0]]),polygon('No seleccionable',[[0,0],[3,0],[3,1],[0,1],[0,0]],false)]};
 const project=mapProjection(geo);assert.deepEqual(municipalitiesInRect(geo,project([.1,.1]),project([2.5,.9])),['A','B']);assert.deepEqual(municipalitiesInRect(geo,project([1.2,.1]),project([1.8,.9])),[]);
 const html=madridSVG(geo,[],'fixtures',['A','B'],{context:'agenda'});assert.equal((html.match(/aria-pressed="true"/g)||[]).length,2);
});
test('Años: proceden de cada ficha individual y solo de la temporada y equipo confirmados',async()=>{
 const p={codigo_jugador:'51',codigo_equipo:'11',codigo_temporada:'22',anio_nacimiento:'2009',nombre_jugador:'NO PERSISTIR'};
 const context={playerId:'51',teamId:'11',seasonId:'22',currentYear:2026};assert.equal(confirmedBirthYear(p,context),'2009');
 for(const change of [{codigo_equipo:'12'},{codigo_temporada:'21'},{anio_nacimiento:''},{anio_nacimiento:'17'},{anio_nacimiento:'2030'}])assert.equal(confirmedBirthYear({...p,...change},context),null);
 assert.deepEqual(rosterMembers({codigo_equipo:'11',jugadores_equipo:[{cod_jugador:'51'},{cod_jugador:'51'}]},'11'),['51']);assert.throws(()=>rosterMembers({codigo_equipo:'12',jugadores_equipo:[]},'11'));
 const {s,owner,alice}=setup();try{
  const m=fixture(s,owner);s.run('INSERT INTO rffm_matches(match_id,source_key,source_url,season,competition_id,group_id,home_id,away_id,checked_at) VALUES(?,?,?,?,?,?,?,?,?)',m.id,'rffm:22:123','https://www.rffm.es/acta-partido/123','2026-2027','1','2','11','12',now().toISOString());
  const reads=[],agenda={running:false,status:()=>({}),async read(url){reads.push(url);if(url.includes('fichaequipo')){const id=url.split('/').at(-1);return{team:{codigo_equipo:id,jugadores_equipo:[{cod_jugador:id==='11'?'51':'52'}]}};}return{player:url.endsWith('51')?p:{...p,codigo_jugador:'52',codigo_equipo:'12',anio_nacimiento:''}};}};
  let date=now();const service=new TeamBirthYears(s,agenda,{now:()=>date});assert.throws(()=>service.start(alice,m.id),e=>e.status===403);service.start(owner,m.id);await service.task;
  const rows=service.summaries();assert.equal(rows.length,2);assert.deepEqual(rows[0].counts,{'2009':1});assert.equal(rows[1].unknown,1);assert.ok(!JSON.stringify(rows).includes('NO PERSISTIR'));assert.ok(!JSON.stringify(rows).includes('codigo_jugador'));assert.equal(reads.filter(u=>u.includes('fichajugador/')).length,2);
  date=new Date(date.getTime()+61000);service.start(owner,m.id);await service.task;assert.equal(reads.length,4);
  assert.deepEqual(selectedYears('2008, 2009; 2008'),['2008','2009']);
  const data={leads:[],matches:[{...s.match(m.id),target_teams:['Local A','Rival B']}],teamRosters:rows};
  const filters={birthYears:'2009',minYearPlayers:'2',includeUnchecked:false};assert.equal(agendaView(data,filters,{role:'owner',today:'2026-12-01'}).matches.length,0);assert.equal(agendaView(data,{...filters,includeUnchecked:true},{role:'owner',today:'2026-12-01'}).matches.length,1);
 }finally{s.close();}
});

test('Migración: conserva una copia SQLite consistente antes de añadir leads externos a un CRM existente',async()=>{
 const {mkdtempSync,readdirSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {DatabaseSync}=await import('node:sqlite');
 const directory=mkdtempSync(join(tmpdir(),'scouty-planning-')),filename=join(directory,'crm.sqlite');let s;
 try{
  s=new CRMStore(filename);const owner=s.addUser(null,{username:'test-owner',name:'Prueba'},'test',{bootstrap:true});s.db.exec('DROP TABLE external_leads');s.close();
  s=new CRMStore(filename);assert.equal(s.user(owner.id).name,'Prueba');const files=readdirSync(join(directory,'backups'));assert.equal(files.length,1);
  const snapshot=new DatabaseSync(join(directory,'backups',files[0]),{readOnly:true});assert.equal(snapshot.prepare('SELECT COUNT(*) AS n FROM users').get().n,1);assert.equal(snapshot.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='external_leads'").get().n,0);snapshot.close();
 }finally{s?.close();rmSync(directory,{recursive:true,force:true});}
});
