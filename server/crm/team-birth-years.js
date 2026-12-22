import {owner,fail} from './domain.js';
import {RFFM} from './rffm.js';
const identifier=value=>/^\d+$/.test(String(value??''))&&Number(value)>0?String(value):null;
export function rosterMembers(team,teamId){
  if(String(team?.codigo_equipo)!==String(teamId)||!Array.isArray(team.jugadores_equipo)||!team.jugadores_equipo.length||team.jugadores_equipo.length>80)throw new Error('La RFFM no confirma la plantilla de este equipo.');
  const ids=team.jugadores_equipo.map(p=>identifier(p.cod_jugador));
  if(ids.some(id=>!id))throw new Error('La plantilla contiene identificadores no válidos.');
  return [...new Set(ids)];
}
export function confirmedBirthYear(player,{playerId,teamId,seasonId,currentYear}){
  if(String(player?.codigo_jugador)!==String(playerId)||String(player.codigo_equipo)!==String(teamId)||String(player.codigo_temporada)!==String(seasonId))return null;
  const value=String(player.anio_nacimiento??'');
  return /^\d{4}$/.test(value)&&Number(value)>=1940&&Number(value)<=currentYear?value:null;
}
export class TeamBirthYears{
  constructor(store,agenda,{now=()=>new Date()}={}){this.store=store;this.agenda=agenda;this.now=now;}
  status(){return{...(this.store.agendaState('birth-years-status')??{}),running:Boolean(this.agenda.birthYearsRunning)};}
  summaries(){return this.store.all("SELECT value FROM agenda_state WHERE key LIKE 'team-birth-years:%'").map(r=>JSON.parse(r.value));}
  start(actor,matchId){
    owner(actor);const match=this.store.match(matchId);
    if(match.brand!=='united'||!match.source_key||!identifier(match.home_id)||!identifier(match.away_id)||!match.season)fail(400,'Esta consulta requiere un partido femenino con equipos oficiales de la RFFM.');
    if(this.agenda.running||this.agenda.birthYearsRunning)fail(409,'Hay una consulta RFFM en curso. Espera a que termine.');
    const retry=this.agenda.status().sourceRetryAt;if(retry&&new Date(retry)>this.now())fail(409,'La RFFM ha pedido una pausa. Volveremos a consultar cuando termine.');
    const last=this.status().startedAt;if(last&&this.now()-new Date(last)<60000)fail(429,'Espera un minuto antes de consultar otra plantilla.');
    this.agenda.birthYearsRunning=true;
    this.store.setAgendaState('birth-years-status',{startedAt:this.now().toISOString(),matchId,phase:'Consultando plantillas y años de nacimiento',error:''});
    this.task=this.run(actor,match).finally(()=>{this.agenda.birthYearsRunning=false;});return this.status();
  }
  async run(actor,match){
    let checked=0,cached=0;
    try{
      const seasonId=String(match.source_key).split(':')[1];if(!identifier(seasonId))throw new Error('Temporada oficial no confirmada.');
      for(const [teamId,teamName] of [[match.home_id,match.home],[match.away_id,match.away]]){
        const key=`team-birth-years:${match.season}:${teamId}`,previous=this.store.agendaState(key);
        if(previous?.checkedAt&&this.now()-new Date(previous.checkedAt)<(previous.unknown?3600000:7*86400000)){cached++;continue;}
        const sourceUrl=`${RFFM}/fichaequipo/${teamId}`,team=(await this.agenda.read(sourceUrl)).team,ids=rosterMembers(team,teamId),counts={};let known=0;
        for(const playerId of ids){
          if(this.agenda.stopping)throw new Error('Consulta detenida.');
          try{
            const player=(await this.agenda.read(`${RFFM}/fichajugador/${playerId}`)).player;
            const year=confirmedBirthYear(player,{playerId,teamId,seasonId,currentYear:this.now().getUTCFullYear()});
            if(year){counts[year]=(counts[year]||0)+1;known++;}
          }catch(error){if(error.stopSource||this.agenda.stopping)throw error;}
        }
        // Persist aggregate counts only, without names, dates of birth or player IDs.
        this.store.setAgendaState(key,{season:match.season,teamId:String(teamId),teamName,counts,total:ids.length,known,unknown:ids.length-known,checkedAt:this.now().toISOString(),sourceUrl});checked++;
      }
      this.store.setAgendaState('birth-years-status',{...this.status(),completedAt:this.now().toISOString(),phase:'Recuentos de plantilla disponibles',checked,cached,error:''});
      this.store.audit(actor,'team.birth-years.check',match.id,{checked,cached});
    }catch(error){this.store.setAgendaState('birth-years-status',{...this.status(),phase:'Consulta incompleta · conservamos los recuentos anteriores',error:error.message?.slice(0,200)||'No se pudo consultar la plantilla.'});}
  }
}
