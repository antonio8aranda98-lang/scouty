import { randomUUID } from 'node:crypto';
import { fail, owner, teamKey, teamName, validDate } from './domain.js';

export const agendaColumns=`x.source_key,x.source_url,x.season,x.home_id,x.away_id,x.checked_at AS source_checked_at,x.available AS source_available,x.needs_review,x.change_json`;
export function initAgenda(store){store.db.exec(`
  CREATE TABLE IF NOT EXISTS agenda_state(key TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS agenda_exclusions(season TEXT NOT NULL,team_id TEXT NOT NULL,PRIMARY KEY(season,team_id));
  CREATE TABLE IF NOT EXISTS rffm_matches(match_id TEXT PRIMARY KEY REFERENCES matches(id),source_key TEXT UNIQUE NOT NULL,source_url TEXT NOT NULL,season TEXT NOT NULL,competition_id TEXT NOT NULL,group_id TEXT NOT NULL,home_id TEXT NOT NULL,away_id TEXT NOT NULL,checked_at TEXT NOT NULL,available INTEGER NOT NULL DEFAULT 1,needs_review INTEGER NOT NULL DEFAULT 0,change_json TEXT);
  PRAGMA user_version=5;
`);}
export function agendaState(store,key){const row=store.get('SELECT value FROM agenda_state WHERE key=?',key);return row?JSON.parse(row.value):null;}
export function setAgendaState(store,key,value){store.run('INSERT INTO agenda_state VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,JSON.stringify(value));}
export function replaceExclusions(store,exclusions,checkedAt){
  store.transaction(()=>{
    // Retain prior seasons for frozen reports, replace the current one only after a fully validated RFHF response.
    store.run('DELETE FROM agenda_exclusions WHERE season=?',exclusions.season);
    for(const id of exclusions.teams)store.run('INSERT INTO agenda_exclusions VALUES(?,?)',exclusions.season,id);
    setAgendaState(store,'exclusions',{...exclusions,teams:undefined,checkedAt});
  });
}
export function excludedTeams(store,m){if(m.brand!=='scouting'||!m.source_key)return[];return[m.home,m.away].filter(name=>store.get('SELECT 1 FROM agenda_exclusions WHERE season=? AND team_id=?',m.season,name===m.home?m.home_id:m.away_id));}
export function assertAgendaReady(store,m){
  if(!m.source_key)return;
  if(!m.source_available||m.needs_review)fail(409,'La RFFM ha cambiado este encuentro. Antonio debe revisar la actualización antes de continuar.');
  const stale=!m.source_checked_at||store.now()-new Date(m.source_checked_at)>36*3600000;
  const exclusions=agendaState(store,'exclusions');
  if(stale||(m.brand==='scouting'&&(!exclusions?.checkedAt||store.now()-new Date(exclusions.checkedAt)>36*3600000)))fail(409,'La agenda necesita actualizarse desde RFFM y RFHF antes de elegir o enviar este partido.');
}
const fixtureFields=['brand','date','time','home','away','league','category','venue','municipality'];
function values(f){return fixtureFields.map(k=>f[k]??'');}
function updateFixture(store,id,f){store.run(`UPDATE matches SET ${fixtureFields.map(k=>`${k}=?`).join(',')},revision=revision+1 WHERE id=?`,...values(f),id);}
export function importAgendaGroup(store,actor,{fixtures,allKeys,unavailableKeys=[],season,groupId,checkedAt}){
  owner(actor);const result={added:0,updated:0,review:0};
  return store.transaction(()=>{
    for(const f of fixtures){
      if(!validDate(f.date)||!f.sourceKey?.startsWith('rffm:')||f.season!==season||f.groupId!==groupId)throw new Error('Partido oficial no válido.');
      let previous=store.get('SELECT m.*,x.home_id,x.away_id FROM rffm_matches x JOIN matches m ON m.id=x.match_id WHERE x.source_key=?',f.sourceKey);
      if(!previous){
        // Exact manual entries can be adopted; ambiguous entries require review, never a fuzzy merge.
        const candidates=store.all('SELECT * FROM matches WHERE brand=? AND date=? AND category=? AND NOT EXISTS(SELECT 1 FROM rffm_matches x WHERE x.match_id=matches.id)',f.brand,f.date,f.category).filter(m=>teamName(m.home)===teamName(f.home)&&teamName(m.away)===teamName(f.away));
        if(candidates.length>1){result.review++;continue;}
        if(candidates.length===1)previous=candidates[0];
        const matchId=previous?.id??randomUUID();
        if(!previous){store.run('INSERT INTO matches(id,brand,date,time,home,away,league,category,venue,municipality,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',matchId,...values(f),'',actor.id,checkedAt);result.added++;}
        store.run('INSERT INTO rffm_matches(match_id,source_key,source_url,season,competition_id,group_id,home_id,away_id,checked_at) VALUES(?,?,?,?,?,?,?,?,?)',matchId,f.sourceKey,f.sourceUrl,season,f.competitionId,groupId,f.homeId,f.awayId,checkedAt);
        if(!previous)continue;
        previous={...previous,home_id:f.homeId,away_id:f.awayId};
      }
      const changed=fixtureFields.filter(k=>k!=='municipality').some(k=>previous[k]!==f[k])||previous.home_id!==f.homeId||previous.away_id!==f.awayId;
      const protectedRecord=store.get("SELECT 1 FROM attendance WHERE match_id=? AND state!='cancelled'",previous.id)||store.get('SELECT 1 FROM reports WHERE match_id=?',previous.id);
      store.run('UPDATE rffm_matches SET checked_at=?,available=1,source_url=? WHERE match_id=?',checkedAt,f.sourceUrl,previous.id);
      if(!changed){if(previous.municipality!==f.municipality&&!store.get("SELECT 1 FROM attendance WHERE match_id=? AND state='watched'",previous.id))store.run('UPDATE matches SET municipality=?,revision=revision+1 WHERE id=?',f.municipality,previous.id);store.run('UPDATE rffm_matches SET needs_review=0,change_json=NULL WHERE match_id=?',previous.id);continue;}
      if(protectedRecord){
        store.run('UPDATE rffm_matches SET needs_review=1,change_json=? WHERE match_id=?',JSON.stringify(f),previous.id);result.review++;
      }else if(!previous.cancelled){
        updateFixture(store,previous.id,f);
        store.run('UPDATE rffm_matches SET home_id=?,away_id=?,needs_review=0,change_json=NULL WHERE match_id=?',f.homeId,f.awayId,previous.id);result.updated++;
      }
    }
    // Only a successful complete group calendar may mark an existing source record as absent.
    const present=new Set(allKeys);
    for(const row of store.all('SELECT match_id,source_key FROM rffm_matches WHERE season=? AND group_id=?',season,groupId))if(!present.has(row.source_key)||unavailableKeys.includes(row.source_key))store.run('UPDATE rffm_matches SET available=0,checked_at=?,needs_review=1,change_json=NULL WHERE match_id=?',checkedAt,row.match_id);
    return result;
  });
}
export function applyAgendaChange(store,actor,id,input){
  owner(actor);return store.transaction(()=>{
    const m=store.match(id);if(input.revision!==m.revision||input.checkedAt!==m.source_checked_at)fail(409,'La fuente ha cambiado. Recarga antes de confirmar.');
    if(!m.needs_review||!m.change_json||!m.source_available)fail(409,'No hay un horario oficial disponible para aplicar.');
    if(store.get("SELECT 1 FROM attendance WHERE match_id=? AND state='watched'",id)||store.get('SELECT 1 FROM reports WHERE match_id=? AND published_at IS NOT NULL',id))fail(409,'Un informe ya enviado conserva el partido observado y sus comisiones.');
    const f=JSON.parse(m.change_json);
    if(m.home_id!==f.homeId||m.away_id!==f.awayId||m.category!==f.category||m.brand!==f.brand)fail(409,'Ha cambiado la identidad de los equipos. Cancela este encuentro y revisa la fuente; no se trasladarán selecciones a otros equipos.');
    for(const a of store.all("SELECT user_id FROM attendance WHERE match_id=? AND state='planned'",id)){
      const n=store.get("SELECT COUNT(*) n FROM attendance a JOIN matches m ON m.id=a.match_id WHERE a.user_id=? AND a.state!='cancelled' AND m.cancelled=0 AND m.id!=? AND substr(m.date,1,7)=?",a.user_id,id,f.date.slice(0,7)).n;
      if(store.compensationFor(a.user_id,f.date.slice(0,7)).employmentType==='per_match'&&n>=12)fail(409,'El nuevo mes supera el máximo de 12 partidos de un colaborador. Libera primero su reserva.');
    }
    updateFixture(store,id,f);
    // A rename keeps the official team identity, while also reserving the new exact-name alias.
    for(const a of store.all("SELECT user_id FROM attendance WHERE match_id=? AND state='planned'",id))for(const [oldName,newName] of [[m.home,f.home],[m.away,f.away]]){
      if(oldName===newName)continue;const key=teamKey({...m,...f},newName),v=store.get('SELECT * FROM team_visits WHERE team_key=?',key);
      if(v&&v.match_id!==id)fail(409,'El nuevo nombre del equipo ya tiene otra reserva.');
      store.run("INSERT INTO team_visits VALUES(?,?,?,?,'planned') ON CONFLICT(team_key) DO NOTHING",key,newName,id,a.user_id);
      store.run('UPDATE team_visits SET team_name=? WHERE match_id=? AND user_id=? AND team_name=?',newName,id,a.user_id,oldName);
    }
    for(const r of store.all('SELECT id,draft FROM reports WHERE match_id=? AND published_at IS NULL',id)){
      const draft=JSON.parse(r.draft);draft.data={...draft.data,match:`${f.home} vs. ${f.away}`,date:f.date,league:f.league,category:f.category,venue:f.venue};
      for(const p of draft.players??[]){if(p.data?.team===m.home)p.data.team=f.home;else if(p.data?.team===m.away)p.data.team=f.away;}
      draft.reviewed=false;store.run('UPDATE reports SET draft=?,revision=revision+1,updated_at=? WHERE id=?',JSON.stringify(draft),new Date().toISOString(),r.id);
    }
    store.run('UPDATE rffm_matches SET needs_review=0,change_json=NULL WHERE match_id=?',id);store.audit(actor,'agenda.change.accept',id,{oldDate:m.date,newDate:f.date});return store.match(id);
  });
}
