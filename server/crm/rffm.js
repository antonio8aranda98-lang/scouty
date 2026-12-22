import { todayMadrid, validDate } from './domain.js';
import {upcomingWeekends} from '../../src/crm/calendar.js';
const LOCATION_VERSION=2;

export const RFFM='https://www.rffm.es';
export const RFHF_VERIFIED='https://raw.githubusercontent.com/antonio8aranda98-lang/rfhf-agenda/main/data/roster.json';
export const RFHF='https://rfhf-control-antonio.opalescentpaper1.chatgpt.site/api/registry';
export const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/gi,' ').trim().toUpperCase();
const id=value=>/^\d+$/.test(String(value??''))&&Number(value)>0?String(value):null;
const label=value=>typeof value==='string'?value.trim():'';
export const addDays=(date,days)=>new Date(Date.parse(`${date}T12:00:00Z`)+days*86400000).toISOString().slice(0,10);
export function nextProps(html){
  const match=html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if(!match)throw new Error('La RFFM ha cambiado el formato de su página. Se conserva la última agenda.');
  return JSON.parse(match[1]).props?.pageProps??{};
}
export function competitionScope(c){
  if(String(c.codigo_tipo_juego)!=='1'||String(c.tipo_competicion)!=='2')return null;
  const n=normalize(c.nombre);
  if(n.includes('FEMENIN')){
    const allowed=['PRIMERA DIVISION AUTONOMICA FEMENINO','PREFERENTE FUTBOL FEMENINO','PRIMERA FUTBOL FEMENINO','PRIMERA DIVISION AUTONOMICA FEMENINO JUVENIL','PREFERENTE FEMENINO JUVENIL','PRIMERA FEMENINO JUVENIL'];
    return allowed.includes(n)?{brand:'united',category:n.includes('JUVENIL')?'Juvenil':'Sénior'}:null;
  }
  if(n.includes('COPA')||n.includes('TORNEO'))return null;
  if(n.includes('JUVENIL')&&!n.includes('NACIONAL')&&!n.includes('HONOR'))return{brand:'scouting',category:'Juvenil'};
  if(n.includes('CADETE'))return{brand:'scouting',category:'Cadete'};
  return null;
}
export function catalogFromProps(props){
  const season=props.season;
  if(!id(season?.cod_temporada)||!/^20\d\d-20\d\d$/.test(season.nombre??'')||!Array.isArray(props.competitions))throw new Error('No se puede confirmar la temporada y competiciones RFFM.');
  const competitions=props.competitions.flatMap(c=>{const scope=competitionScope(c);return scope&&id(c.codigo)?[{...scope,id:id(c.codigo),name:label(c.nombre)}]:[];});
  if(!competitions.some(c=>c.brand==='united'&&c.category==='Juvenil')||!competitions.some(c=>c.brand==='united'&&c.category==='Sénior')||!competitions.some(c=>c.category==='Cadete')||!competitions.some(c=>c.brand==='scouting'&&c.category==='Juvenil'))throw new Error('El catálogo no contiene todas las categorías solicitadas.');
  return{seasonId:String(season.cod_temporada),season:season.nombre,competitions};
}
export function registryExclusions(registry,season,seasonId,feed){
  if(registry?.initialized!==true||registry.schema_version!==1||registry.season!==season||!Number.isInteger(registry.revision)||!Array.isArray(registry.players)||registry.players.length>2000)throw new Error('RFHF no confirma una cartera válida de esta temporada.');
  if(feed&&((feed.schema_version!==1&&!feed.verified_on)||feed.season!==season||feed.registry_revision!==registry.revision||!Array.isArray(feed.players)))throw new Error('RFHF tiene cambios de cartera pendientes de publicar; se conserva la última agenda.');
  const verified=new Map((feed?.players??[]).map(p=>[p.id,p]));
  const officialTeam=source=>{try{const u=new URL(source);return u.protocol==='https:'&&['www.rffm.es','rffm.es'].includes(u.hostname)?u.pathname.match(/^\/fichaequipo\/(\d+)\/?$/)?.[1]:null;}catch{return null;}};
  const teams=new Set();let unresolved=0;
  for(const p of registry.players){
    if(p.active===false||p.federation!=='madrid')continue;
    if(p.awaiting_team_source){if(['cadete','juvenil'].includes(p.age_category))unresolved++;continue;}
    for(const source of p.additional_team_sources??[]){try{const u=new URL(source);const m=u.pathname.match(/^\/fichaequipo\/(\d+)$/);if(u.origin===RFFM&&m)teams.add(m[1]);}catch{}}
    const v=verified.get(p.id),primary=officialTeam(p.source);
    if(v?.active!==false&&(v?.provider==='federation'||v?.federation==='madrid')&&Number(p._identity_revision??0)===Number(v.identity_revision??0)&&((primary&&primary===(officialTeam(v.team_source)||String(v.team_id)))||(!primary&&p.source===v.source&&String(p.team_id)===String(v.team_id)))){
      for(const extra of v.additional_teams??[])if(String(extra.season_id)===String(seasonId)&&officialTeam(extra.team_source)===String(extra.team_id))teams.add(String(extra.team_id));
    }
    let url;try{url=new URL(p.source);}catch{}
    if(url&&url.protocol==='https:'&&['www.rffm.es','rffm.es'].includes(url.hostname)){
      const direct=url.pathname.match(/^\/fichaequipo\/(\d+)\/?$/);
      if(direct){teams.add(direct[1]);continue;}
      if(/^\/fichajugador\/\d+$/.test(url.pathname)&&id(p.team_id)&&id(p.season_id)&&String(p.season_id)===String(seasonId)){
        // Explicit team IDs in RFHF are verified assignments; never infer a club or a squad from a player name.
        teams.add(String(p.team_id));continue;
      }
      if(['cadete','juvenil'].includes(p.age_category))unresolved++;
    }else if(!url&&['cadete','juvenil'].includes(p.age_category)&&!normalize(p.reported_team).includes('DIVISION DE HONOR')&&!normalize(p.reported_team).includes('NACIONAL'))unresolved++;
    // Other federations and national competitions are outside this RFFM catalogue.

  }
  return{season,revision:registry.revision,teams:[...teams].sort(),unresolved};
}
function isoDate(raw){const m=String(raw??'').match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);const result=m?`${m[3]}-${m[2]}-${m[1]}`:raw;return validDate(result)?result:null;}
export function fixturesFromCalendar(calendar,scope,{season,seasonId,groupId,groupName,from,to,trackedKeys=[]}){
  if(!calendar||calendar.temporada!==season||!Array.isArray(calendar.rounds)||!calendar.rounds.length||normalize(calendar.competicion)!==normalize(scope.name))throw new Error('La RFFM no confirma el calendario solicitado.');
  if(groupName&&normalize(calendar.grupo).replace(/^GRUPO /,'')!==normalize(groupName).replace(/^GRUPO /,''))throw new Error('La RFFM ha devuelto otro grupo.');
  const fixtures=[],allKeys=new Set(),unavailableKeys=[];const tracked=new Set(trackedKeys);let undated=0;
  for(const round of calendar.rounds){
    if(!Array.isArray(round.equipos))throw new Error('Jornada RFFM incompleta.');
    for(const m of round.equipos){
      const code=id(m.codacta),homeId=id(m.codigo_equipo_local),awayId=id(m.codigo_equipo_visitante);
      if(!code||!homeId||!awayId||homeId===awayId||!label(m.equipo_local)||!label(m.equipo_visitante))continue; // Descansos no son partidos.
      const sourceKey=`rffm:${seasonId}:${code}`;allKeys.add(sourceKey);const date=isoDate(m.fecha);
      if(!date){undated++;unavailableKeys.push(sourceKey);continue;}
      if((date<from||date>to)&&!tracked.has(sourceKey))continue;
      const time=String(m.hora??'').match(/^([01]?\d|2[0-3]):([0-5]\d)(?::\d\d)?$/);
      fixtures.push({sourceKey,sourceUrl:`${RFFM}/acta-partido/${code}?temporada=${seasonId}&competicion=${scope.id}&grupo=${groupId}`,season,competitionId:scope.id,groupId,brand:scope.brand,category:scope.category,league:`${scope.name} · ${label(calendar.grupo)}`,date,time:time?`${time[1].padStart(2,'0')}:${time[2]}`:'',home:label(m.equipo_local),away:label(m.equipo_visitante),homeId,awayId,venue:label(m.campo),fieldId:id(m.codigo_campo),municipality:'',notes:''});
    }
  }
  if(!allKeys.size)throw new Error('El calendario oficial está vacío; se conserva el último dato válido.');
  if(new Set(fixtures.map(m=>m.sourceKey)).size!==fixtures.length)throw new Error('La fuente repite un identificador de partido.');
  return{fixtures,allKeys:[...allKeys],unavailableKeys,undated};
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export class RFFMSync {
  constructor(store,{fetchImpl=fetch,now=()=>new Date(),pause=delay,requestGap=800}={}){this.store=store;this.fetch=fetchImpl;this.now=now;this.pause=pause;this.gap=requestGap;this.running=false;this.stopping=false;this.lastRequest=0;}
  status(){const saved=this.store.agendaState('status')??{};return{...saved,manualRetryAt:new Date(Math.max(saved.startedAt?Date.parse(saved.startedAt)+900000:0,saved.sourceRetryAt?Date.parse(saved.sourceRetryAt):0)).toISOString(),running:this.running,stale:!saved.completedAt||this.now()-new Date(saved.completedAt)>36*3600000};}
  setStatus(patch){this.store.setAgendaState('status',{...(this.store.agendaState('status')??{}),...patch});}
  async read(url,json=false){
    if(this.stopping)throw new Error('Sincronización detenida.');
    const remaining=this.gap-(Date.now()-this.lastRequest);if(remaining>0)await this.pause(remaining);this.lastRequest=Date.now();
    const response=await this.fetch(url,{headers:{'User-Agent':'Scouty/1.0 (public football fixtures; github.com/antonio8aranda98-lang/scouty)',Accept:json?'application/json':'text/html'},redirect:'error',signal:AbortSignal.timeout(30000)});
    if(!response.ok){
      if([403,429].includes(response.status)){
        const raw=response.headers.get('retry-after'),seconds=raw&&/^\d+$/.test(raw)?Number(raw):0,until=seconds?this.now().getTime()+seconds*1000:Date.parse(raw??'');
        const retryAt=new Date(Math.max(this.now().getTime()+3600000,Number.isFinite(until)?until:0)).toISOString();this.setStatus({retryAt,sourceRetryAt:retryAt});
        const e=new Error('La fuente ha solicitado una pausa. Se conserva la última agenda y se respetará el plazo de reintento.');e.stopSource=true;throw e;
      }
      throw new Error('No se ha podido consultar una página de la fuente.');
    }
    if(Number(response.headers.get('content-length'))>5000000)throw new Error('Respuesta de la fuente demasiado grande.');
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5000000){await reader.cancel();throw new Error('Respuesta de la fuente demasiado grande.');}chunks.push(value);}}finally{reader.releaseLock();}
    const body=Buffer.concat(chunks).toString('utf8');return json?JSON.parse(body):nextProps(body);
  }
  async run(actor,{manual=false,repairLocations=false}={}){
    if(this.running||this.birthYearsRunning)return this.status();
    const status=this.status();if((status.sourceRetryAt&&new Date(status.sourceRetryAt)>this.now())||(manual&&new Date(status.manualRetryAt)>this.now())||(!manual&&!repairLocations&&status.retryAt&&new Date(status.retryAt)>this.now()))return status;
    this.running=true;const startedAt=this.now().toISOString();this.setStatus({startedAt,phase:'Consultando categorías y cartera',locationVersion:LOCATION_VERSION,error:'',errors:0,processed:0,totalGroups:0,added:0,updated:0,review:0,undated:0});
    try{
      const catalog=catalogFromProps(await this.read(`${RFFM}/competicion/resultados-y-jornadas`));
      const registry=await this.read(RFHF,true),feed=await this.read(RFHF_VERIFIED,true);
      const exclusions=registryExclusions(registry,catalog.season,catalog.seasonId,feed);
      this.store.replaceAgendaExclusions(exclusions,this.now().toISOString());
      this.setStatus({season:catalog.season,exclusionTeams:exclusions.teams.length,unresolvedTeams:exclusions.unresolved});
      let venueRequests=0,venueErrors=0;
      const from=todayMadrid(this.now()),to=upcomingWeekends(from)[1].end,counts={added:0,updated:0,review:0,errors:0,processed:0,totalGroups:0,undated:0};
      let complete=true;
      const competitions=catalog.competitions.slice().sort((a,b)=>(a.brand==='united'?0:1)-(b.brand==='united'?0:1));
      for(const competition of competitions){
        const groups=await this.read(`${RFFM}/api/groups?competicion=${competition.id}`,true);
        if(!Array.isArray(groups)||!groups.length||groups.some(g=>!id(g.codigo))||new Set(groups.map(g=>String(g.codigo))).size!==groups.length)throw new Error('No se pueden confirmar todos los grupos oficiales.');
        counts.totalGroups+=groups.length;
        for(const group of groups){
          this.setStatus({...counts,phase:`${competition.name} · ${group.nombre}`});
          try{
            const url=`${RFFM}/competicion/calendario?competicion=${competition.id}&grupo=${group.codigo}&temporada=${catalog.seasonId}&tipojuego=1`;
            const page=await this.read(url),parsed=fixturesFromCalendar(page.calendar,competition,{...catalog,groupId:String(group.codigo),groupName:group.nombre,from,to,trackedKeys:this.store.all('SELECT source_key FROM rffm_matches WHERE season=? AND group_id=?',catalog.season,String(group.codigo)).map(m=>m.source_key)});
            // Venue locality comes from the official ground record; an unknown municipality stays unknown.
            for(const fixture of parsed.fixtures){
              if(!fixture.fieldId)continue;
              let field=this.store.agendaState(`field:${fixture.fieldId}`);
              if((!field||this.now()-new Date(field.checkedAt)>(field.failed?3600000:7*86400000))){
                venueRequests++;
                try{const p=await this.read(`${RFFM}/campo/${fixture.fieldId}`);field={locality:p.field?.localidad??'',checkedAt:this.now().toISOString()};this.store.setAgendaState(`field:${fixture.fieldId}`,field);}catch(e){if(e.stopSource)throw e;venueErrors++;field={locality:field?.locality??'',failed:true,checkedAt:this.now().toISOString()};this.store.setAgendaState(`field:${fixture.fieldId}`,field);}
              }
              fixture.municipality=[...this.store.municipalities].find(name=>normalize(name)===normalize(field?.locality))??'';
              if(!fixture.municipality){const old=this.store.get('SELECT m.venue,m.municipality FROM matches m JOIN rffm_matches x ON x.match_id=m.id WHERE x.source_key=?',fixture.sourceKey);if(old?.venue===fixture.venue)fixture.municipality=old.municipality;}
            }
            if(this.stopping)throw new Error('Sincronización detenida.');
            const result=this.store.importAgendaGroup(actor,{...parsed,season:catalog.season,groupId:String(group.codigo),checkedAt:this.now().toISOString()});
            for(const key of ['added','updated','review'])counts[key]+=result[key];counts.undated+=parsed.undated;counts.processed++;
          }catch(e){if(e.stopSource||this.stopping)throw e;counts.errors++;complete=false;}
        }
      }
      const locations=this.store.get("SELECT COUNT(*) total,SUM(CASE WHEN municipality='' THEN 1 ELSE 0 END) unlocated FROM matches WHERE cancelled=0 AND date>=? AND date<=?",from,to);
      this.setStatus({...counts,locationsTotal:locations.total,locationsUnconfirmed:locations.unlocated||0,venueErrors,phase:complete?'Agenda actualizada':'Actualización parcial · conservamos los últimos datos válidos',season:catalog.season,from,to,exclusionTeams:exclusions.teams.length,unresolvedTeams:exclusions.unresolved,attemptedAt:this.now().toISOString(),venueRequests,...(complete?{completedAt:this.now().toISOString()}:{}),error:complete?'':'Algunos grupos no se han podido actualizar.',retryAt:new Date(this.now().getTime()+(complete&&!venueErrors?6:1)*3600000).toISOString()});
      this.store.audit(actor,'agenda.sync','rffm',{processed:counts.processed,errors:counts.errors,added:counts.added,updated:counts.updated,review:counts.review});
    }catch(error){const retry=this.status().sourceRetryAt;this.setStatus({retryAt:retry&&new Date(retry)>this.now()?retry:new Date(this.now().getTime()+3600000).toISOString(),phase:'Conservamos la última agenda',attemptedAt:this.now().toISOString(),error:error.message?.slice(0,240)||'No se ha podido actualizar la agenda.'});}
    finally{this.running=false;}
    return this.status();
  }
  start(){const tick=()=>{if(this.stopping||this.running||this.birthYearsRunning)return;const actor=this.store.get("SELECT id,role FROM users WHERE role='owner' AND active=1");if(!actor)return;const status=this.status();const repairLocations=status.locationVersion!==LOCATION_VERSION;if(repairLocations||!status.retryAt||new Date(status.retryAt)<=this.now())void this.run(actor,{repairLocations});};this.timer=setInterval(tick,60000);this.timer.unref();tick();}
  stop(){this.stopping=true;clearInterval(this.timer);}
}
