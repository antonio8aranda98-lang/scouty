import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {CRMStore} from '../server/crm/store.js';
import {createCRMApp,configFromEnv} from '../server/crm/index.js';
import {hashPassword} from '../server/crm/auth.js';
const now=()=>new Date('2026-12-22T17:00:00Z');
function setup(filename=':memory:'){
 const s=new CRMStore(filename,{now}),owner=s.addUser(null,{username:'owner-test',name:'Dirección'},'test',{bootstrap:true}),alice=s.addUser(owner,{username:'alice-test',name:'Alicia'},'test'),bob=s.addUser(owner,{username:'bob-test',name:'Bruno'},'test');return{s,owner,alice,bob};
}
const terms=(s,owner,u,extra={})=>s.updateUser(owner,u.id,{employmentType:'contracted',monthlyFixed:'1200,35',effectiveMonth:'2026-12',...extra});
function match(s,owner,i,date='2026-12-20'){return s.createMatch(owner,{brand:i%2?'united':'scouting',home:`Local ${i}`,away:`Visitante ${i}`,category:'Juvenil',date});}
function signed(s,owner,u,brand,date,requestId){const l=s.createExternalLead(u,{brand,date,name:'Perfil de prueba',contact:'familia@example.test',summary:'Buen pase interior.',sourceDescription:'Referencia directa',requestId});return s.signLead(owner,l.id,{revision:l.revision,date});}
function send(s,u,m){let r=s.openReport(u,m.id),d=r.draft,p=d.players[0];d.data.result='2-1';p.data={name:'Perfil de prueba',number:'7',team:m.home,contact:'family@example.test'};d.report={general:'He observado un partido abierto.',players:[{id:p.id,summary:'Buen pase interior.'}],conclusion:''};d.stale=false;d.reviewed=true;r=s.saveReport(u,r.id,{draft:d,revision:r.revision});s.publish(u,r.id,{revision:r.revision});}
test('Condiciones mensuales: fijo completo, sin pago por partido ni límite; conserva meses anteriores y planes futuros',()=>{
 const {s,owner,alice,bob}=setup();try{
  assert.equal(s.profile(alice).compensation.employmentType,'per_match');terms(s,owner,alice);
  assert.equal(s.commissions(alice,'2026-12').baseCents,120035);assert.equal(s.commissions(alice,'2026-11').baseCents,0);
  for(let i=0;i<14;i++){const m=match(s,owner,i);s.assign(owner,m.id,{scoutId:alice.id});send(s,alice,m);}
  const c=s.commissions(alice,'2026-12');assert.equal(c.maximum,null);assert.equal(c.watched,14);assert.equal(c.baseCents,120035);
  for(let i=20;i<32;i++)s.assign(owner,match(s,owner,i).id,{scoutId:bob.id});assert.throws(()=>s.assign(owner,match(s,owner,32).id,{scoutId:bob.id}),/12 partidos/);
  terms(s,owner,alice,{effectiveMonth:'2027-01',monthlyFixed:'1500'});assert.equal(s.profile(alice).compensation.monthlyFixedCents,120035);assert.equal(s.commissions(alice,'2027-01').baseCents,150000);
  terms(s,owner,alice,{effectiveMonth:'2027-02',employmentType:'per_match'});assert.equal(s.commissions(alice,'2027-02').maximum,12);assert.equal(s.commissions(alice,'2027-02').baseCents,0);
  // If a member changes type after 14 reports in the current month, the per-match base stays capped.
  terms(s,owner,alice,{employmentType:'per_match'});assert.equal(s.commissions(alice,'2026-12').baseCents,30000);
 }finally{s.close();}
});
test('Firmas: tarifas por tipo, marca y mes real; las firmas existentes mantienen su importe',()=>{
 const {s,owner,alice,bob}=setup();try{
  const old=signed(s,owner,alice,'united','2026-12-10','compensation-old-1');assert.equal(old.amount_cents,15000);
  terms(s,owner,alice);
  assert.equal(signed(s,owner,alice,'united','2026-12-22','compensation-new-1').amount_cents,10000);
  assert.equal(signed(s,owner,alice,'scouting','2026-12-22','compensation-new-2').amount_cents,5000);
  assert.equal(signed(s,owner,alice,'united','2026-11-20','compensation-prior-1').amount_cents,15000);
  assert.equal(signed(s,owner,bob,'scouting','2026-12-22','compensation-bob-1').amount_cents,10000);
  assert.equal(signed(s,owner,bob,'united','2026-12-22','compensation-bob-2').amount_cents,15000);
  assert.equal(s.commissions(alice,'2026-12').bonusCents,30000);assert.equal(s.commissions(alice,'2026-12').totalCents,150035);
  terms(s,owner,alice,{employmentType:'per_match'});assert.equal(s.lead(owner,old.id).amount_cents,15000);assert.equal(s.commissions(alice,'2026-12').bonusCents,30000);
 }finally{s.close();}
});
test('Condiciones: solo dirección; validación monetaria, transacción y bloqueo de cambios retroactivos',()=>{
 const {s,owner,alice}=setup();try{
  for(const extra of [{employmentType:'invalid'},{monthlyFixed:'-1'},{monthlyFixed:'1.234'},{monthlyFixed:''},{monthlyFixed:'Infinity'},{monthlyFixed:'1e3'},{effectiveMonth:'2026-13'},{effectiveMonth:'2026-11'}])assert.throws(()=>terms(s,owner,alice,extra),e=>e.status===400);
  assert.equal(s.all('SELECT * FROM compensation_terms').length,0);
  assert.throws(()=>terms(s,alice,alice),e=>e.status===403);assert.throws(()=>s.saveCompensation(alice,alice.id,{employmentType:'contracted'}),e=>e.status===403);
  assert.throws(()=>terms(s,owner,owner),e=>e.status===400);
  terms(s,owner,alice,{monthlyFixed:'0'});assert.equal(s.commissions(alice,'2026-12').baseCents,0);
  s.updateUser(owner,alice.id,{name:'Nuevo nombre'});assert.equal(s.profile(s.user(alice.id)).compensation.employmentType,'contracted');
  assert.throws(()=>s.addUser(owner,{username:'invalid-new',name:'Prueba',employmentType:'contracted',monthlyFixed:'bad'},'test'),e=>e.status===400);assert.equal(s.findUser('invalid-new'),undefined);
 }finally{s.close();}
});
test('Reprogramación oficial: el mes destino usa las condiciones del colaborador, sin tope si es contratado',()=>{
 const {s,owner,alice}=setup();try{
  for(let i=0;i<12;i++)s.assign(owner,match(s,owner,i,'2027-01-03').id,{scoutId:alice.id});
  const m=match(s,owner,40);s.assign(owner,m.id,{scoutId:alice.id});
  const next={...m,date:'2027-01-04',homeId:'101',awayId:'102'};
  s.run('INSERT INTO rffm_matches(match_id,source_key,source_url,season,competition_id,group_id,home_id,away_id,checked_at,needs_review,change_json) VALUES(?,?,?,?,?,?,?,?,?,1,?)',m.id,'rffm:22:999','https://www.rffm.es/acta-partido/999','2026-2027','1','2','101','102',now().toISOString(),JSON.stringify(next));
  const input={revision:m.revision,checkedAt:now().toISOString()};assert.throws(()=>s.applyAgendaChange(owner,m.id,input),/12 partidos/);
  terms(s,owner,alice,{effectiveMonth:'2027-01'});s.applyAgendaChange(owner,m.id,input);assert.equal(s.match(m.id).date,'2027-01-04');
 }finally{s.close();}
});
test('Migración: copia consistente de la base anterior; usuarios, firmas y condiciones sobreviven al reinicio',()=>{
 const dir=mkdtempSync(join(tmpdir(),'scouty-pay-')),filename=join(dir,'private.sqlite');let s;
 try{
  const f=setup(filename);s=f.s;const l=signed(s,f.owner,f.alice,'united','2026-12-10','compensation-backup-1');s.db.exec('DROP TABLE compensation_terms');s.close();
  s=new CRMStore(filename,{now});const files=readdirSync(join(dir,'backups'));assert.equal(files.length,1);
  const copy=new DatabaseSync(join(dir,'backups',files[0]),{readOnly:true});assert.equal(copy.prepare('SELECT amount_cents FROM signatures').get().amount_cents,15000);assert.equal(copy.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='compensation_terms'").get().n,0);copy.close();
  terms(s,f.owner,f.alice);s.close();s=new CRMStore(filename,{now});assert.equal(s.commissions(f.alice,'2026-12').baseCents,120035);assert.equal(s.lead(f.owner,l.id).amount_cents,15000);assert.equal(readdirSync(join(dir,'backups')).length,1);
 }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});
test('API: el sueldo y condiciones solo se muestran a su titular y dirección; otros usuarios no pueden editarlos',async()=>{
 const {s,owner,alice,bob}=setup();const password='Prueba-compensacion-2026!';s.run('UPDATE users SET password_hash=?',await hashPassword(password));terms(s,owner,alice);
 const config={...configFromEnv({}),origin:'http://127.0.0.1:0'},{server}=await createCRMApp({config,store:s});await new Promise(r=>server.listen(0,'127.0.0.1',r));config.origin=`http://127.0.0.1:${server.address().port}`;
 const call=(path,session={},method='GET',body)=>fetch(`${config.origin}/api/${path}`,{method,headers:{Cookie:session.cookie||'',Origin:config.origin,'Content-Type':'application/json','X-CSRF-Token':session.csrf||''},...(body?{body:JSON.stringify(body)}:{})});
 const login=async u=>{const r=await call('login',{},'POST',{username:u.username,password}),j=await r.json();assert.equal(r.status,200);return{...j,cookie:r.headers.get('set-cookie').split(';')[0]};};
 try{
  const a=await login(alice),b=await login(bob),o=await login(owner);assert.equal(a.user.compensation.monthlyFixedCents,120035);
  const data=await call('data',b).then(r=>r.json());assert.deepEqual(data.users,[]);assert.ok(!JSON.stringify(data).includes('120035'));
  const other=await call(`commissions?month=2026-12&userId=${alice.id}`,b).then(r=>r.json());assert.equal(other.user.id,bob.id);assert.equal(other.baseCents,0);
  assert.equal((await call(`users/${alice.id}`,b,'PATCH',{employmentType:'per_match'})).status,403);
  const all=await call('data',o).then(r=>r.json());assert.equal(all.users.find(u=>u.id===alice.id).compensation.monthlyFixedCents,120035);assert.ok(!JSON.stringify(all.users).includes('password_hash'));
 }finally{await new Promise(r=>server.close(r));s.close();}
});
