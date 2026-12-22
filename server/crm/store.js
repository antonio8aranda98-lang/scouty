import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname,join,basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BRANDS, STAGES, fail, text, owner, scout, publicUser, matchInput, validDate, todayMadrid, monthKey, commissionSummary, teamName, teamKey, teamKeys } from './domain.js';
import { emptyMatchDraft, restoreMatchDraft, validateMatch, validateMatchReport } from '../../src/match-model.js';
import {mondayOf} from '../../src/crm/calendar.js';
import {payPlan} from '../../src/crm/pay.js';

import { initAgenda, agendaColumns, agendaState, setAgendaState, replaceExclusions, excludedTeams, assertAgendaReady, importAgendaGroup, applyAgendaChange } from './agenda-store.js';

const schema = `
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL COLLATE NOCASE,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','collaborator')),password_hash TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON users(role) WHERE role='owner';
CREATE TABLE IF NOT EXISTS compensation_terms(user_id TEXT NOT NULL REFERENCES users(id),effective_month TEXT NOT NULL,employment_type TEXT NOT NULL CHECK(employment_type IN ('per_match','contracted')),monthly_fixed_cents INTEGER NOT NULL CHECK(monthly_fixed_cents>=0),created_at TEXT NOT NULL,PRIMARY KEY(user_id,effective_month));
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),csrf TEXT NOT NULL,expires_at INTEGER NOT NULL,last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts(key TEXT PRIMARY KEY,failures INTEGER NOT NULL,until_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY,brand TEXT NOT NULL CHECK(brand IN ('scouting','united')),date TEXT NOT NULL,time TEXT NOT NULL,home TEXT NOT NULL,away TEXT NOT NULL,league TEXT NOT NULL,category TEXT NOT NULL,venue TEXT NOT NULL,municipality TEXT NOT NULL,notes TEXT NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0,created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS attendance(match_id TEXT NOT NULL REFERENCES matches(id),user_id TEXT NOT NULL REFERENCES users(id),state TEXT NOT NULL CHECK(state IN ('planned','watched','cancelled')),updated_at TEXT NOT NULL,PRIMARY KEY(match_id,user_id));
CREATE TABLE IF NOT EXISTS team_visits(team_key TEXT PRIMARY KEY,team_name TEXT NOT NULL,match_id TEXT NOT NULL REFERENCES matches(id),user_id TEXT NOT NULL REFERENCES users(id),state TEXT NOT NULL CHECK(state IN ('planned','watched')));
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY,match_id TEXT NOT NULL REFERENCES matches(id),user_id TEXT NOT NULL REFERENCES users(id),draft TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,published_at TEXT,updated_at TEXT NOT NULL,UNIQUE(match_id,user_id));
CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,brand TEXT NOT NULL CHECK(brand IN ('scouting','united')),scout_id TEXT REFERENCES users(id),match_id TEXT REFERENCES matches(id),report_id TEXT REFERENCES reports(id),player_id TEXT,name TEXT NOT NULL,number TEXT NOT NULL DEFAULT '',team TEXT NOT NULL DEFAULT '',league TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',municipality TEXT NOT NULL DEFAULT '',observed_date TEXT NOT NULL DEFAULT '',summary TEXT NOT NULL DEFAULT '',stage TEXT NOT NULL DEFAULT 'pending_contact',level TEXT NOT NULL DEFAULT '',contact TEXT NOT NULL DEFAULT '',followup_date TEXT NOT NULL DEFAULT '',owner_notes TEXT NOT NULL DEFAULT '',source_key TEXT UNIQUE,source_json TEXT,revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(report_id,player_id));
CREATE INDEX IF NOT EXISTS leads_scout ON leads(scout_id);
CREATE TABLE IF NOT EXISTS external_leads(lead_id TEXT PRIMARY KEY REFERENCES leads(id),request_id TEXT UNIQUE NOT NULL,source_description TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS signatures(id TEXT PRIMARY KEY,lead_id TEXT NOT NULL REFERENCES leads(id),scout_id TEXT NOT NULL REFERENCES users(id),brand TEXT NOT NULL,signed_date TEXT NOT NULL,amount_cents INTEGER NOT NULL,voided_at TEXT,reason TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS active_signature ON signatures(lead_id) WHERE voided_at IS NULL;
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor_id TEXT REFERENCES users(id),action TEXT NOT NULL,entity_id TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports(source_key TEXT PRIMARY KEY,imported_at TEXT NOT NULL,row_count INTEGER NOT NULL);
PRAGMA user_version=5;
`;
const stamp = () => new Date().toISOString();
const parse = row => row ? { ...row, draft:JSON.parse(row.draft) } : null;
export class CRMStore {
  constructor(filename, { municipalities = [], now = () => new Date() } = {}) {
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive:true, mode:0o700 });
    this.db = new DatabaseSync(filename); this.now = now; this.municipalities = new Set(municipalities);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    if(filename!==':memory:'&&this.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='leads'")&&(!this.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='external_leads'")||!this.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='compensation_terms'"))){
      const directory=join(dirname(filename),'backups');mkdirSync(directory,{recursive:true,mode:0o700});
      const snapshot=join(directory,`${basename(filename)}.before-compensation-${Date.now()}.sqlite`);
      this.db.prepare('VACUUM INTO ?').run(snapshot);chmodSync(snapshot,0o600);
    }
    this.db.exec(schema);initAgenda(this);
    this.db.exec("UPDATE leads SET stage='contacted' WHERE stage='selected'; UPDATE leads SET stage='met' WHERE stage='meeting'; UPDATE leads SET stage='cold' WHERE stage IN ('next_year','discarded');");
    if (filename !== ':memory:') chmodSync(filename,0o600);
  }
  agendaState(key) { return agendaState(this,key); }
  setAgendaState(key,value) { return setAgendaState(this,key,value); }
  replaceAgendaExclusions(value,checkedAt) { return replaceExclusions(this,value,checkedAt); }
  importAgendaGroup(actor,value) { return importAgendaGroup(this,actor,value); }
  applyAgendaChange(actor,id,input) { return applyAgendaChange(this,actor,id,input); }
  close() { this.db.close(); }
  all(sql,...params) { return this.db.prepare(sql).all(...params).map(r=>({...r})); }
  get(sql,...params) { const r=this.db.prepare(sql).get(...params); return r ? {...r} : undefined; }
  run(sql,...params) { return this.db.prepare(sql).run(...params); }
  transaction(fn) { this.db.exec('BEGIN IMMEDIATE'); try { const result=fn(); this.db.exec('COMMIT'); return result; } catch(e) { this.db.exec('ROLLBACK'); throw e; } }
  audit(actor,action,id,details={}) { this.run('INSERT INTO audit(actor_id,action,entity_id,details,created_at) VALUES(?,?,?,?,?)',actor?.id || null,action,id,JSON.stringify(details),stamp()); }
  user(id) { return this.get('SELECT * FROM users WHERE id=?',id); }
  findUser(username) { return this.get('SELECT * FROM users WHERE username=? COLLATE NOCASE',username); }
  compensationFor(id,month=todayMadrid(this.now()).slice(0,7)) {
    monthKey(month);
    const row=this.get('SELECT * FROM compensation_terms WHERE user_id=? AND effective_month<=? ORDER BY effective_month DESC LIMIT 1',id,month);
    return {...payPlan(row?.employment_type),monthlyFixedCents:row?.monthly_fixed_cents||0,effectiveMonth:row?.effective_month||null};
  }
  profile(u,{history=false}={}) {
    const result=publicUser(u);if(u.role!=='collaborator')return result;
    result.compensation=this.compensationFor(u.id);
    if(history)result.compensationHistory=this.all('SELECT effective_month AS effectiveMonth,employment_type AS employmentType,monthly_fixed_cents AS monthlyFixedCents FROM compensation_terms WHERE user_id=? ORDER BY effective_month DESC',u.id);
    return result;
  }
  saveCompensation(actor,id,input) {
    if(input.employmentType===undefined)return;
    owner(actor);
    if(this.user(id)?.role!=='collaborator')fail(400,'Las condiciones corresponden a colaboradores.');
    const type=input.employmentType,month=input.effectiveMonth||todayMadrid(this.now()).slice(0,7);
    if(!['per_match','contracted'].includes(type))fail(400,'Selecciona el tipo de colaborador.');
    monthKey(month);
    if(month<todayMadrid(this.now()).slice(0,7))fail(400,'Los meses anteriores conservan sus condiciones. Selecciona este mes o uno posterior.');
    const value=String(input.monthlyFixed??'').trim().replace(',','.');
    if(type==='contracted'&&!/^\d{1,7}(\.\d{1,2})?$/.test(value))fail(400,'Indica un fijo mensual válido en euros, con un máximo de dos decimales.');
    const [whole,fraction='']=value.split('.');
    const cents=type==='contracted'?Number(whole)*100+Number(fraction.padEnd(2,'0')):0;
    this.run('INSERT INTO compensation_terms VALUES(?,?,?,?,?) ON CONFLICT(user_id,effective_month) DO UPDATE SET employment_type=excluded.employment_type,monthly_fixed_cents=excluded.monthly_fixed_cents,created_at=excluded.created_at',id,month,type,cents,stamp());
    this.audit(actor,'user.compensation',id,{effectiveMonth:month,employmentType:type,monthlyFixedCents:cents});
  }
  users(actor) { owner(actor); return this.all('SELECT * FROM users ORDER BY role DESC,name').map(u=>this.profile(u,{history:true})); }
  addUser(actor,input,passwordHash,{ bootstrap=false }={}) {
    if (!bootstrap) owner(actor);
    const username=text(input.username,60,true).toLowerCase(),name=text(input.name,120,true);
    if (!/^[a-z0-9._-]{3,60}$/.test(username)) fail(400,'El usuario debe tener 3–60 letras sin tildes, números, puntos o guiones.');
    const role=bootstrap?'owner':'collaborator',id=randomUUID();
    return this.transaction(()=>{
      if (this.findUser(username) || (bootstrap && this.get("SELECT id FROM users WHERE role='owner'"))) fail(409,'Ese usuario ya existe o el administrador ya está creado.');
      this.run('INSERT INTO users VALUES(?,?,?,?,?,1,?)',id,username,name,role,passwordHash,stamp());
      this.saveCompensation(actor,id,input);
      this.audit(actor,'user.create',id,{username,role}); return this.profile(this.user(id),{history:true});
    });
  }
  updateUser(actor,id,input,passwordHash) {
    owner(actor);const user=this.user(id);if(!user)fail(404,'Usuario no encontrado.');
    if(user.role==='owner' && input.active===false)fail(400,'No se puede desactivar a Antonio.');
    return this.transaction(()=>{
      this.run('UPDATE users SET name=?,active=?,password_hash=? WHERE id=?',text(input.name ?? user.name,120,true),input.active===undefined?user.active:Number(Boolean(input.active)),passwordHash || user.password_hash,id);
      this.saveCompensation(actor,id,input);
      this.run('DELETE FROM sessions WHERE user_id=?',id);this.audit(actor,'user.update',id,{passwordReset:Boolean(passwordHash),active:input.active}); return this.profile(this.user(id),{history:true});
    });
  }
  checkMunicipality(value) { if(value && !this.municipalities.has(value))fail(400,'Selecciona un municipio del listado de Madrid o déjalo sin indicar.'); }
  createMatch(actor,input) {
    owner(actor);const data=matchInput(input);this.checkMunicipality(data.municipality);
    if(teamName(data.home)===teamName(data.away))fail(400,'Los dos equipos deben ser distintos.');
    // Same physical fixture cannot earn two base payments because it was entered under both brands.
    if(this.all('SELECT * FROM matches WHERE date=? AND cancelled=0',data.date).some(m=>['time','home','away','league','category','venue'].every(k=>m[k].toLocaleLowerCase('es')===data[k].toLocaleLowerCase('es'))))fail(409,'Ese partido ya figura en la agenda.');
    const id=randomUUID();this.run('INSERT INTO matches(id,brand,date,time,home,away,league,category,venue,municipality,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',id,...Object.values(data),actor.id,stamp());this.audit(actor,'match.create',id);return this.match(id);
  }
  match(id) { const m=this.get(`SELECT m.*,${agendaColumns} FROM matches m LEFT JOIN rffm_matches x ON x.match_id=m.id WHERE m.id=?`,id);if(!m)fail(404,'Partido no encontrado.');return m; }
  listMatches(actor) {
    const visits=this.all('SELECT * FROM team_visits'),byKey=new Map(visits.map(v=>[v.team_key,v]));
    return this.all(`SELECT m.*,${agendaColumns},a.state AS my_state,r.id AS report_id,r.published_at AS report_published,
      ${actor.role==='owner'?"(SELECT COUNT(*) FROM attendance aw WHERE aw.match_id=m.id AND aw.state='watched')":"CASE WHEN a.state='watched' THEN 1 ELSE 0 END"} AS watched_count,
      (SELECT COUNT(*) FROM attendance aa WHERE aa.match_id=m.id AND aa.state!='cancelled') AS scouts
      FROM matches m LEFT JOIN rffm_matches x ON x.match_id=m.id LEFT JOIN attendance a ON a.match_id=m.id AND a.user_id=? LEFT JOIN reports r ON r.match_id=m.id AND r.user_id=? ORDER BY m.date DESC,m.time DESC`,actor.id,actor.id).map(m=>{
      const visit=name=>teamKeys(m,name).map(key=>byKey.get(key)).find(v=>v?.state==='watched')||teamKeys(m,name).map(key=>byKey.get(key)).find(Boolean);
      const home=visit(m.home),away=visit(m.away),excluded=excludedTeams(this,m);
      const seen=[home,away].filter(v=>v?.state==='watched').length;
      const reserved=[home,away].some(v=>v?.state==='planned' && (v.user_id!==actor.id || v.match_id!==m.id));
      const exclusionCheck=this.agendaState('exclusions')?.checkedAt;
      const stale=Boolean(m.source_key&&(!m.source_checked_at||this.now()-new Date(m.source_checked_at)>36*3600000||(m.brand==='scouting'&&(!exclusionCheck||this.now()-new Date(exclusionCheck)>36*3600000))));
      if(actor.role!=='owner')delete m.change_json;
      return{...m,source_stale:stale,excluded_teams:excluded,home_seen:home?.state==='watched',away_seen:away?.state==='watched',availability:seen===2?'red':seen===1?'orange':'green',reserved,target_teams:[m.home,m.away].filter(name=>visit(name)?.state!=='watched'&&!excluded.includes(name))};
    }).filter(m=>actor.role==='owner'||m.my_state==='planned'||m.my_state==='watched');
  }
  teamSelections(actor) {
    owner(actor);
    // Keep outstanding reports visible even after their weekend has passed.
    // Recent sent reports remain visible so supervision does not lose completed work.
    return this.all(`SELECT m.id AS match_id,m.brand,m.date,m.time,m.home,m.away,m.league,m.category,m.venue,m.municipality,
      a.user_id AS scout_id,u.name AS scout_name,u.active AS scout_active,a.state,a.updated_at AS selected_at,
      CASE WHEN r.id IS NULL THEN 0 ELSE 1 END AS draft_started
      FROM attendance a JOIN matches m ON m.id=a.match_id JOIN users u ON u.id=a.user_id
      LEFT JOIN reports r ON r.match_id=a.match_id AND r.user_id=a.user_id
      WHERE u.role='collaborator' AND a.state!='cancelled' AND m.cancelled=0
        AND (a.state='planned' OR m.date>=?)
      ORDER BY m.date,m.time,u.name,m.id`,mondayOf(todayMadrid(this.now())));
  }
  cancelMatch(actor,id,input) {
    owner(actor);const m=this.match(id);const reason=text(input.reason,1000,true);
    if(this.get("SELECT 1 FROM attendance WHERE match_id=? AND state='watched'",id))fail(409,'Ya tiene observaciones registradas. Rectifica primero las asistencias si son incorrectas.');
    this.transaction(()=>{this.run('UPDATE matches SET cancelled=1,revision=revision+1 WHERE id=?',id);this.run("UPDATE attendance SET state='cancelled',updated_at=? WHERE match_id=?",stamp(),id);this.run("DELETE FROM team_visits WHERE match_id=? AND state='planned'",id);this.audit(actor,'match.cancel',id,{reason});});return{...m,cancelled:1};
  }
  claim() { fail(403,'Solo Antonio puede asignar partidos a los ojeadores.'); }
  leave() { fail(403,'Solo Antonio puede retirar una asignación.'); }
  assign(actor,id,input) {
    owner(actor);const member=this.user(text(input.scoutId,80,true));
    if(!member || member.role!=='collaborator' || !member.active)fail(400,'Selecciona un ojeador activo.');
    return this.transaction(()=>{
      const m=this.match(id);assertAgendaReady(this,m);if(m.cancelled)fail(409,'El partido está cancelado.');
      const previous=this.get('SELECT * FROM attendance WHERE match_id=? AND user_id=?',id,member.id);
      if(previous?.state==='planned')return{state:'planned',scoutId:member.id};
      if(previous?.state==='watched')fail(409,'Ese informe ya está enviado.');
      if(this.get("SELECT 1 FROM attendance WHERE match_id=? AND state!='cancelled'",id))fail(409,'El partido ya está asignado. Retira primero su asignación si quieres cambiar el ojeador.');
      const excluded=excludedTeams(this,m);
      const teams=[m.home,m.away].filter(name=>!excluded.includes(name)).map(name=>({name,keys:teamKeys(m,name),visits:teamKeys(m,name).map(key=>this.get('SELECT * FROM team_visits WHERE team_key=?',key))}));
      const targets=teams.filter(t=>!t.visits.some(v=>v?.state==='watched'));
      if(!targets.length)fail(409,'Los dos equipos ya han sido vistos o pertenecen a la cartera HUNDRA.');
      if(targets.some(t=>t.visits.some(v=>v?.state==='planned')))fail(409,'Uno de los equipos pendientes ya está reservado para otra observación.');
      const count=this.get("SELECT COUNT(*) n FROM attendance a JOIN matches m ON m.id=a.match_id WHERE a.user_id=? AND a.state!='cancelled' AND m.cancelled=0 AND substr(m.date,1,7)=?",member.id,m.date.slice(0,7)).n;
      if(this.compensationFor(member.id,m.date.slice(0,7)).employmentType==='per_match'&&count>=12)fail(409,'Ese ojeador ya tiene 12 partidos asignados o vistos este mes entre HUNDRA y United.');
      for(const t of targets)for(const key of t.keys)this.run("INSERT INTO team_visits VALUES(?,?,?,?,'planned')",key,t.name,id,member.id);
      this.run("INSERT INTO attendance VALUES(?,?,'planned',?) ON CONFLICT(match_id,user_id) DO UPDATE SET state='planned',updated_at=excluded.updated_at",id,member.id,stamp());this.audit(actor,'attendance.assign',id,{scoutId:member.id});return{state:'planned'};
    });
  }
  unassign(actor,id,input) {
    owner(actor);const scoutId=text(input.scoutId,80,true),reason=text(input.reason,1000,true);
    const a=this.get('SELECT * FROM attendance WHERE match_id=? AND user_id=?',id,scoutId);
    if(a?.state!=='planned')fail(409,'Solo puedes retirar una asignación pendiente.');
    this.transaction(()=>{this.run("UPDATE attendance SET state='cancelled',updated_at=? WHERE match_id=? AND user_id=?",stamp(),id,scoutId);this.run("DELETE FROM team_visits WHERE match_id=? AND user_id=? AND state='planned'",id,scoutId);this.audit(actor,'attendance.unassign',id,{scoutId,reason});});return{ok:true};
  }
  markWatched(actor,id) {
    const m=this.match(id);assertAgendaReady(this,m);const excluded=excludedTeams(this,m);if(this.all('SELECT team_name FROM team_visits WHERE match_id=? AND user_id=?',id,actor.id).some(t=>excluded.includes(t.team_name)))fail(409,'Un equipo seleccionado ahora pertenece a HUNDRA. Pide a Antonio que revise la asignación del rival disponible.');
    const a=this.get('SELECT * FROM attendance WHERE match_id=? AND user_id=?',id,actor.id);
    if(!a || a.state==='cancelled' || m.cancelled)fail(409,'Antonio debe asignarte primero este partido.');
    if(m.date>todayMadrid(this.now()))fail(400,'No se puede registrar como visto un partido futuro.');
    if(!this.get('SELECT 1 FROM team_visits WHERE match_id=? AND user_id=?',id,actor.id))fail(409,'El partido no tiene equipos pendientes asignados.');
    this.run("UPDATE team_visits SET state='watched' WHERE match_id=? AND user_id=?",id,actor.id);
    this.run("UPDATE attendance SET state='watched',updated_at=? WHERE match_id=? AND user_id=?",stamp(),id,actor.id);this.audit(actor,'attendance.watched',id);return{ok:true};
  }
  rectifyAttendance(actor,input) {
    owner(actor);const reason=text(input.reason,1000,true),id=text(input.matchId,80,true),userId=text(input.userId,80,true);
    if(!this.get('SELECT 1 FROM attendance WHERE match_id=? AND user_id=?',id,userId))fail(404,'Asistencia no encontrada.');
    this.transaction(()=>{this.run("UPDATE attendance SET state='cancelled',updated_at=? WHERE match_id=? AND user_id=?",stamp(),id,userId);this.run('DELETE FROM team_visits WHERE match_id=? AND user_id=?',id,userId);this.audit(actor,'attendance.rectify',id,{userId,reason});});return{ok:true};
  }
  openReport(actor,matchId) {
    scout(actor);
    const m=this.match(matchId),a=this.get("SELECT * FROM attendance WHERE match_id=? AND user_id=? AND state!='cancelled'",matchId,actor.id);
    if(!a || m.cancelled)fail(403,'Antonio debe asignarte este partido antes de abrir el informe.');
    let report=this.get('SELECT * FROM reports WHERE match_id=? AND user_id=?',matchId,actor.id);
    if(!report){const id=randomUUID(),draft=emptyMatchDraft();draft.data={match:`${m.home} vs. ${m.away}`,result:'',league:m.league,category:m.category,date:m.date,venue:m.venue};
      this.run('INSERT INTO reports(id,match_id,user_id,draft,updated_at) VALUES(?,?,?,?,?)',id,matchId,actor.id,JSON.stringify(draft),stamp());report=this.get('SELECT * FROM reports WHERE id=?',id);}
    return this.report(actor,report.id);
  }
  report(actor,id) {
    const r=this.get('SELECT r.*,m.brand AS type FROM reports r JOIN matches m ON m.id=r.match_id WHERE r.id=?',id);
    if(!r || (actor.role!=='owner' && (r.user_id!==actor.id || !this.get("SELECT 1 FROM attendance WHERE match_id=? AND user_id=? AND state!='cancelled'",r.match_id,actor.id))))fail(404,'Informe no encontrado.');return{...parse(r),targets:this.all('SELECT team_name FROM team_visits WHERE match_id=? AND user_id=?',r.match_id,r.user_id).map(t=>t.team_name).filter((name,i,all)=>all.indexOf(name)===i)};
  }
  saveReport(actor,id,input) {
    scout(actor);
    const r=this.report(actor,id);if(r.user_id!==actor.id)fail(403,'El informe pertenece a otro colaborador.');
    if(r.published_at)fail(409,'El informe está incorporado al CRM y se conserva como evidencia.');
    if(input.revision!==r.revision)fail(409,'Hay una versión más reciente. Recarga antes de guardar.');
    if(!input.draft || JSON.stringify(input.draft).length>180000)fail(400,'Borrador no válido o demasiado largo.');
    if(!Array.isArray(input.draft.players) || !input.draft.players.length || input.draft.players.length>20)fail(400,'Añade entre 1 y 20 seleccionados.');
    const draft=restoreMatchDraft(r.type,input.draft);
    // A manual draft can legitimately have empty summaries while the scout is still typing.
    const raw=input.draft.report;
    if(raw && !draft.report){
      const ids=draft.players.map(p=>p.id);
      if(typeof raw.general!=='string' || typeof raw.conclusion!=='string' || raw.general || raw.conclusion || !Array.isArray(raw.players) || raw.players.length!==ids.length || raw.players.some((p,i)=>p.id!==ids[i] || p.summary!==''))fail(400,'El texto del borrador no tiene un formato válido.');
      draft.report={general:'',conclusion:'',players:raw.players.map(p=>({id:p.id,summary:''}))};draft.stale=Boolean(input.draft.stale);
    }
    draft.reviewed=input.draft.reviewed===true && !draft.stale && Boolean(draft.report);
    // Fixture context is canonical; a collaborator edits result and observations, not the commission month.
    const m=this.match(r.match_id);draft.data={...draft.data,match:`${m.home} vs. ${m.away}`,league:m.league,category:m.category,date:m.date,venue:m.venue};
    const changed=this.run('UPDATE reports SET draft=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?',JSON.stringify(draft),stamp(),id,r.revision);
    if(!changed.changes)fail(409,'Versión desactualizada.');return this.report(actor,id);
  }
  publish(actor,id,input) {
    scout(actor);
    return this.transaction(()=>{
      const r=this.report(actor,id);if(r.user_id!==actor.id)fail(403,'El informe pertenece a otro colaborador.');
      if(r.published_at)return{ok:true,alreadyPublished:true};
      if(input.revision!==r.revision)fail(409,'Recarga el informe antes de incorporarlo.');
      const d=r.draft;if(validateMatch(r.type,d).length || d.stale || d.reviewed!==true)fail(400,'Completa el partido, genera el informe y confirma tu revisión.');
      const report=validateMatchReport(d.report,d.players),m=this.match(r.match_id);this.markWatched(actor,m.id);
      const targetNames=new Set(r.targets.map(teamName));if(d.players.some(p=>!targetNames.has(teamName(p.data.team))))fail(400,'Selecciona jugadores únicamente de los equipos pendientes asignados a esta observación.');
      for(const p of d.players){const data=p.data,profile=report.players.find(x=>x.id===p.id),leadId=randomUUID();
        const contact=text(data.contact,500);if((contact && contact.length<6) || !profile.summary.trim())fail(400,'Revisa el contacto y añade una valoración breve de cada seleccionado.');
        this.run('INSERT INTO leads(id,brand,scout_id,match_id,report_id,player_id,name,number,team,league,category,municipality,observed_date,summary,level,contact,stage,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',leadId,m.brand,actor.id,m.id,id,p.id,data.name||'',data.number||'',data.team,m.league,m.category,m.municipality,m.date,profile.summary,data.level||'',contact,contact?'contacted':'pending_contact',stamp(),stamp());
      }
      this.run('UPDATE reports SET published_at=?,revision=revision+1 WHERE id=?',stamp(),id);this.audit(actor,'report.publish',id,{players:d.players.length});return{ok:true};
    });
  }
  createExternalLead(actor,input) {
    scout(actor);const requestId=text(input.requestId,80,true);
    if(!/^[a-zA-Z0-9-]{16,80}$/.test(requestId))fail(400,'Recarga el formulario para crear el lead.');
    if(!['scouting','united'].includes(input.brand))fail(400,'Selecciona la marca.');
    const name=text(input.name,120,true),summary=text(input.summary,4000,true),contact=text(input.contact,500),source=text(input.sourceDescription,500,true);
    const team=text(input.team,120),league=text(input.league,120),category=text(input.category,120),municipality=text(input.municipality,120),observedDate=text(input.date,10,true);
    if(contact&&contact.length<6)fail(400,'Introduce un teléfono o correo de contacto válido.');
    if(!validDate(observedDate)||observedDate>todayMadrid(this.now()))fail(400,'Indica cuándo has conseguido el lead, sin fechas futuras.');
    this.checkMunicipality(municipality);
    return this.transaction(()=>{
      const previous=this.get('SELECT l.id,l.scout_id FROM external_leads e JOIN leads l ON l.id=e.lead_id WHERE e.request_id=?',requestId);
      if(previous){if(previous.scout_id!==actor.id)fail(409,'Recarga el formulario.');return this.lead(actor,previous.id);}
      const id=randomUUID();
      this.run('INSERT INTO leads(id,brand,scout_id,name,team,league,category,municipality,observed_date,summary,contact,stage,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,input.brand,actor.id,name,team,league,category,municipality,observedDate,summary,contact,contact?'contacted':'pending_contact',stamp(),stamp());
      this.run('INSERT INTO external_leads VALUES(?,?,?)',id,requestId,source);this.audit(actor,'lead.external.create',id,{brand:input.brand});return this.lead(actor,id);
    });
  }
  leads(actor) {
    return this.all(`SELECT l.*,u.name AS scout_name,s.signed_date,s.amount_cents,e.source_description AS external_source FROM leads l LEFT JOIN external_leads e ON e.lead_id=l.id LEFT JOIN users u ON u.id=l.scout_id LEFT JOIN signatures s ON s.lead_id=l.id AND s.voided_at IS NULL ${actor.role==='owner'?'':'WHERE l.scout_id=?'} ORDER BY l.updated_at DESC,l.id`,...(actor.role==='owner'?[]:[actor.id])).map(l=>{
      const raw=l.source_json?JSON.parse(l.source_json):null;delete l.source_json;
      l.origin=l.source_key?'historical':'new';
      if(actor.role==='owner')l.source=raw;else delete l.owner_notes;
      return l;
    });
  }
  lead(actor,id) { const l=this.leads(actor).find(l=>l.id===id);if(!l)fail(404,'Lead no encontrado.');return l; }
  updateLead(actor,id,input) {
    owner(actor);const previous=this.lead(actor,id);if(input.revision!==previous.revision)fail(409,'Este lead ha cambiado. Recarga su ficha.');
    if(previous.origin==='historical')fail(403,'El histórico es solo de consulta.');
    let stage=input.stage ?? previous.stage;if(!Object.hasOwn(STAGES,stage))fail(400,'Estado no válido.');
    if((stage==='signed')!==(previous.stage==='signed'))fail(400,'Registra o rectifica la firma desde su apartado.');
    const scoutId=input.scoutId===undefined?previous.scout_id:input.scoutId||null;
    if((previous.report_id || previous.external_source) && scoutId!==previous.scout_id)fail(400,'La selección conserva al colaborador que la realizó.');
    if(previous.signed_date && scoutId!==previous.scout_id)fail(400,'Rectifica la firma antes de cambiar el colaborador.');
    if(scoutId && !this.user(scoutId))fail(400,'Colaborador no válido.');
    const municipality=text(input.municipality ?? previous.municipality,120);this.checkMunicipality(municipality);
    const followup=text(input.followupDate ?? previous.followup_date,10);if(followup && !validDate(followup))fail(400,'Fecha de seguimiento no válida.');
    const level=text(input.level ?? previous.level,60),contact=text(input.contact ?? previous.contact,500),notes=text(input.ownerNotes ?? previous.owner_notes,10000);
    if(contact && contact.length<6)fail(400,'Introduce un teléfono o correo de contacto válido.');
    if((previous.report_id || previous.external_source) && !contact){if(stage==='signed')fail(400,'Conserva el contacto de los jugadores firmados.');stage='pending_contact';}
    if(contact && stage==='pending_contact')stage='contacted';
    const team=text(input.team ?? previous.team,120),league=text(input.league ?? previous.league,120),category=text(input.category ?? previous.category,120);
    return this.transaction(()=>{this.run('UPDATE leads SET stage=?,scout_id=?,municipality=?,followup_date=?,level=?,contact=?,owner_notes=?,team=?,league=?,category=?,revision=revision+1,updated_at=? WHERE id=?',stage,scoutId,municipality,followup,level,contact,notes,team,league,category,stamp(),id);this.audit(actor,'lead.update',id,{before:previous.stage,after:stage,scoutId});return this.lead(actor,id);});
  }
  signLead(actor,id,input) {
    owner(actor);const lead=this.lead(actor,id);if(input.revision!==lead.revision)fail(409,'Recarga la ficha antes de registrar la firma.');
    if(lead.origin==='historical')fail(403,'El histórico es solo de consulta.');
    if(!validDate(input.date) || input.date>todayMadrid(this.now()))fail(400,'Indica la fecha real de firma, sin fechas futuras.');
    if(!lead.scout_id)fail(400,'Asigna primero el colaborador responsable para calcular la comisión.');
    if(!lead.contact)fail(400,'Completa primero el contacto del jugador o familia.');
    return this.transaction(()=>{
      if(this.get('SELECT id FROM signatures WHERE lead_id=? AND voided_at IS NULL',id))fail(409,'La firma ya está registrada.');
      const amount=this.compensationFor(lead.scout_id,input.date.slice(0,7)).bonusRates[lead.brand];
      this.run('INSERT INTO signatures(id,lead_id,scout_id,brand,signed_date,amount_cents,created_at) VALUES(?,?,?,?,?,?,?)',randomUUID(),id,lead.scout_id,lead.brand,input.date,amount,stamp());
      this.run("UPDATE leads SET stage='signed',revision=revision+1,updated_at=? WHERE id=?",stamp(),id);this.audit(actor,'lead.sign',id,{date:input.date,amountCents:amount,scoutId:lead.scout_id});return this.lead(actor,id);
    });
  }
  voidSignature(actor,id,input) {
    owner(actor);const reason=text(input.reason,1000,true),lead=this.lead(actor,id);if(input.revision!==lead.revision)fail(409,'Recarga la ficha antes de rectificar.');
    if(lead.origin==='historical')fail(403,'El histórico es solo de consulta.');
    if(lead.stage!=='signed')fail(409,'No hay firma que rectificar.');
    return this.transaction(()=>{
      this.run('UPDATE signatures SET voided_at=?,reason=? WHERE lead_id=? AND voided_at IS NULL',stamp(),reason,id);
      this.run("UPDATE leads SET stage=?,revision=revision+1,updated_at=? WHERE id=?",lead.contact?'contacted':'pending_contact',stamp(),id);this.audit(actor,'lead.signature.rectify',id,{reason,historicalWithoutDate:!lead.signed_date});return this.lead(actor,id);
    });
  }
  commissions(actor,month,userId) {
    monthKey(month);const id=actor.role==='owner'?(userId || actor.id):actor.id;
    if(!this.user(id))fail(404,'Usuario no encontrado.');
    const matches=this.all("SELECT m.id,m.home,m.away,m.date,m.brand FROM attendance a JOIN matches m ON m.id=a.match_id WHERE a.user_id=? AND a.state='watched' AND m.cancelled=0 AND substr(m.date,1,7)=? ORDER BY m.date",id,month);
    const signatures=this.all("SELECT s.*,l.name,l.number,l.team FROM signatures s JOIN leads l ON l.id=s.lead_id WHERE s.scout_id=? AND s.voided_at IS NULL AND substr(s.signed_date,1,7)=? ORDER BY s.signed_date",id,month);
    const compensation=this.compensationFor(id,month);
    return{user:this.profile(this.user(id)),month,compensation,...commissionSummary({matches,signatures,compensation})};
  }
  importUnited(actor,source) {
    owner(actor);if(!Array.isArray(source?.values) || !source.sourceId || source.values.length>5000 || source.values.some(r=>!Array.isArray(r)))fail(400,'Fuente histórica no válida.');
    const sourceId=text(source.sourceId,180,true);
    return this.transaction(()=>{
      let added=0,existing=0;
      source.values.slice(3).forEach((row,index)=>{
        if(!row[3]?.trim())return;
        const key=`${sourceId}:${index+4}`,previous=this.get('SELECT source_json FROM leads WHERE source_key=?',key);
        if(previous){if(JSON.stringify(JSON.parse(previous.source_json).cells)!==JSON.stringify(row))fail(409,`La fila ${index+4} del histórico ha cambiado. Revisa el origen antes de repetir la importación.`);existing++;return;}
        const norm=v=>String(v||'').trim().toUpperCase(),signed=norm(row[6])==='SI';
        const map={'FRIA':'cold','TEMPLADA':'warm','CALIENTE':'hot','AÑO QUE VIENE':'cold'};
        const stage=signed?'signed':map[norm(row[5])] || (norm(row[4])==='SI'?'met':norm(row[2])==='SI'?'replied':'pending_contact');
        const id=randomUUID();
        this.run('INSERT INTO leads(id,brand,name,stage,level,owner_notes,source_key,source_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',id,'united',text(row[3],500,true),stage,text(row[1],60),text(row[7],10000),key,JSON.stringify({sourceId,row:index+4,headers:source.values[2],cells:row}),stamp(),stamp());added++;
      });
      this.run('INSERT INTO imports VALUES(?,?,?) ON CONFLICT(source_key) DO NOTHING',sourceId,stamp(),added);this.audit(actor,'history.import',sourceId,{added,existing});return{added,existing};
    });
  }
}
