import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, extname, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CRMStore } from './store.js';
import { RFFMSync } from './rffm.js';
import {TeamBirthYears} from './team-birth-years.js';
import { CRMError, fail, owner, todayMadrid, STAGES } from './domain.js';
import { hashPassword, verifyPassword, digest, token, cookie } from './auth.js';
import { validateMatchPayload } from '../match-ai.js';

export function configFromEnv(env=process.env) {
  const production=env.NODE_ENV==='production';
  const origin=env.CRM_ORIGIN || (production?'':'http://127.0.0.1:5175');
  let url;try{url=new URL(origin);}catch{throw new Error('Configura CRM_ORIGIN con el origen completo del CRM.');}
  if(url.origin!==origin || (production && url.protocol!=='https:') || (!production && !['127.0.0.1','localhost'].includes(url.hostname)))throw new Error('CRM_ORIGIN no válido.');
  if(production && (!env.CRM_DATA_DIR || !isAbsolute(env.CRM_DATA_DIR)))throw new Error('CRM_DATA_DIR debe ser una ruta absoluta en el disco persistente.');
  return{production,origin,dataDir:env.CRM_DATA_DIR || resolve('data/crm'),dist:resolve('dist'),aiEndpoint:'https://scouty-ai.onrender.com/reports',aiToken:(env.CRM_AI_TOKEN || '').trim()};
}
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json; charset=utf-8'};
function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
async function body(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')fail(415,'Envía JSON.');
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>220000)fail(413,'El contenido es demasiado largo.');chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail(400,'JSON no válido.');}
}
export async function createCRMApp({ config=configFromEnv(), store, fetchImpl=fetch }={}) {
  const geometry=JSON.parse(readFileSync(new URL('../../public/madrid-municipios.json',import.meta.url),'utf8'));
  store ||= new CRMStore(resolve(config.dataDir,'scouty.sqlite'),{municipalities:geometry.features.filter(f=>f.properties.selectable!==false).map(f=>f.properties.NAMEUNIT)});
  const dummy=await hashPassword(token()),cookieName=config.production?'__Host-scouty_crm':'scouty_crm_local';
  const agenda=new RFFMSync(store),birthYears=new TeamBirthYears(store,agenda);
  let passwordWork=0,aiWork=0;
  const limiterKey=req=>digest((config.production?String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').at(-1).trim():req.socket.remoteAddress)||'unknown');
  const setCookie=(res,value,age=43200)=>res.setHeader('Set-Cookie',`${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${config.production?'; Secure':''}`);
  const limited=keys=>keys.some(key=>{const a=store.get('SELECT * FROM login_attempts WHERE key=?',key);return a && a.failures>=5 && a.until_at>Date.now();});
  function failedLogin(keys){for(const key of keys)store.run('INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET failures=CASE WHEN until_at<? THEN 1 ELSE failures+1 END,until_at=excluded.until_at',key,Date.now()+900000,Date.now());}
  function session(req){
    const value=cookie(req,cookieName);if(!/^[A-Za-z0-9_-]{43}$/.test(value))fail(401,'Inicia sesión para abrir el CRM.');
    const hash=digest(value),s=store.get('SELECT s.*,u.username,u.name,u.role,u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=?',hash);
    if(!s || !s.active || s.expires_at<Date.now() || s.last_seen<Date.now()-1800000){store.run('DELETE FROM sessions WHERE hash=?',hash);fail(401,'La sesión ha caducado. Vuelve a entrar.');}
    store.run('UPDATE sessions SET last_seen=? WHERE hash=?',Date.now(),hash);return{s,actor:{id:s.user_id,username:s.username,name:s.name,role:s.role,active:s.active}};
  }
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
    if(config.production)res.setHeader('Strict-Transport-Security','max-age=31536000');
    try{
      const url=new URL(req.url,config.origin),path=url.pathname,method=req.method;
      if(path==='/health' && method==='GET'){send(res,200,{ok:true});return;}
      if(!path.startsWith('/api/')){
        if(method!=='GET' && method!=='HEAD')fail(405,'Método no permitido.');
        const relative=path==='/' || path==='/crm' || path==='/crm.html'?'crm.html':decodeURIComponent(path).replace(/^\//,'');
        if(!['crm.html','favicon.svg','madrid-municipios.json'].includes(relative) && !relative.startsWith('assets/'))fail(404,'Página no encontrada.');
        const file=resolve(config.dist,relative);if(!file.startsWith(config.dist+sep) || !existsSync(file))fail(404,'Página no encontrada. Ejecuta npm run build.');
        // The shared report stylesheet uses Google Fonts on the public editor. The private CRM uses system fonts.
        const content=extname(file)==='.css'?readFileSync(file,'utf8').replace(/@import\s+url\([^;]+fonts\.googleapis\.com[^;]+\);?/g,''):readFileSync(file);
        res.writeHead(200,{'Content-Type':contentTypes[extname(file)] || 'application/octet-stream'});res.end(method==='HEAD'?undefined:content);return;
      }
      if(req.headers.origin && req.headers.origin!==config.origin)fail(403,'Origen no permitido.');
      const mutation=!['GET','HEAD'].includes(method);
      if(mutation && req.headers.origin!==config.origin)fail(403,'Abre el CRM desde su dirección oficial.');
      if(path==='/api/login' && method==='POST'){
        if(passwordWork>=3)fail(429,'Hay varios accesos en curso. Espera unos segundos.');
        const input=await body(req),username=typeof input.username==='string'?input.username.trim().toLowerCase().slice(0,60):'';
        const keys=[`ip:${limiterKey(req)}`,`user:${digest(username)}`];
        if(limited(keys)){res.setHeader('Retry-After','900');fail(429,'Demasiados intentos. Espera 15 minutos.');}
        if(typeof input.password!=='string' || input.password.length>256)fail(400,'Revisa el usuario y la contraseña.');
        if(passwordWork>=3)fail(429,'Hay varios accesos en curso. Espera unos segundos.');
        passwordWork++;let valid=false,user=store.findUser(username);
        try{valid=await verifyPassword(input.password,user?.password_hash || dummy);}finally{passwordWork--;}
        if(!valid || !user?.active){failedLogin(keys);fail(401,'Usuario o contraseña incorrectos.');}
        for(const key of keys)store.run('DELETE FROM login_attempts WHERE key=?',key);
        store.run('DELETE FROM sessions WHERE expires_at<? OR last_seen<?',Date.now(),Date.now()-1800000);
        const value=token(),csrf=token();store.run('INSERT INTO sessions VALUES(?,?,?,?,?)',digest(value),user.id,csrf,Date.now()+43200000,Date.now());
        setCookie(res,value);store.audit(user,'session.login',user.id);send(res,200,{user:store.profile(user),csrf});return;
      }
      const {s,actor}=session(req);
      if(mutation && req.headers['x-csrf-token']!==s.csrf)fail(403,'Recarga el CRM para continuar con una sesión válida.');
      if(path==='/api/session' && method==='GET'){send(res,200,{user:store.profile(actor),csrf:s.csrf,today:todayMadrid(),stages:STAGES});return;}
      if(path==='/api/logout' && method==='POST'){store.run('DELETE FROM sessions WHERE hash=?',s.hash);setCookie(res,'',0);send(res,200,{ok:true});return;}
      if(path==='/api/data' && method==='GET'){send(res,200,{user:store.profile(actor),matches:store.listMatches(actor),leads:store.leads(actor),users:actor.role==='owner'?store.users(actor):[],...(actor.role==='owner'?{teamSelections:store.teamSelections(actor)}:{}),agenda:agenda.status(),teamRosters:birthYears.summaries(),birthYears:birthYears.status(),today:todayMadrid()});return;}
      if(path==='/api/teams/birth-years' && method==='POST'){const input=await body(req);send(res,202,birthYears.start(actor,input.matchId));return;}
      if(path==='/api/agenda/sync' && method==='POST'){owner(actor);await body(req);void agenda.run(actor,{manual:true});send(res,202,agenda.status());return;}
      const agendaMatch=path.match(/^\/api\/agenda\/([^/]+)\/accept$/);
      if(agendaMatch&&method==='POST'){send(res,200,store.applyAgendaChange(actor,agendaMatch[1],await body(req)));return;}
      if(path==='/api/import/united' && method==='POST'){owner(actor);send(res,200,store.importUnited(actor,await body(req)));return;}
      if(path==='/api/commissions' && method==='GET'){send(res,200,store.commissions(actor,url.searchParams.get('month'),url.searchParams.get('userId')));return;}
      if(path==='/api/users' && method==='POST'){
        owner(actor);const input=await body(req);if(passwordWork>=3)fail(429,'Espera unos segundos.');passwordWork++;
        try{send(res,201,store.addUser(actor,input,await hashPassword(input.password)));}finally{passwordWork--;}return;
      }
      let match=path.match(/^\/api\/users\/([^/]+)$/);
      if(match && method==='PATCH'){
        owner(actor);const input=await body(req);if(passwordWork>=3)fail(429,'Espera unos segundos.');passwordWork++;
        try{send(res,200,store.updateUser(actor,match[1],input,input.password?await hashPassword(input.password):undefined));}finally{passwordWork--;}return;
      }
      if(path==='/api/matches' && method==='POST'){send(res,201,store.createMatch(actor,await body(req)));return;}
      match=path.match(/^\/api\/matches\/([^/]+)\/(claim|leave|assign|unassign|report|cancel)$/);
      if(match && method==='POST'){
        const [,id,action]=match,input=await body(req);
        const result=action==='assign'?store.assign(actor,id,input):action==='unassign'?store.unassign(actor,id,input):action==='claim'?store.claim(actor,id):action==='leave'?store.leave(actor,id):action==='report'?store.openReport(actor,id):store.cancelMatch(actor,id,input);
        send(res,200,result);return;
      }
      if(path==='/api/attendance/rectify' && method==='POST'){send(res,200,store.rectifyAttendance(actor,await body(req)));return;}
      match=path.match(/^\/api\/reports\/([^/]+)(?:\/(publish|ai))?$/);
      if(match){const [,id,action]=match;
        if(method==='GET' && !action){send(res,200,store.report(actor,id));return;}
        if(method==='PUT' && !action){send(res,200,store.saveReport(actor,id,await body(req)));return;}
        if(method==='POST' && action==='publish'){send(res,200,store.publish(actor,id,await body(req)));return;}
        if(method==='POST' && action==='ai'){
          if(!config.aiToken)fail(503,'La redacción con IA del CRM aún no está activada. Puedes completar la valoración a mano.');
          const r=store.report(actor,id),input=await body(req);if(r.user_id!==actor.id || r.published_at)fail(403,'Ese informe no se puede editar.');
          if(aiWork>=2)fail(429,'Ya hay dos informes en curso. Espera unos segundos.');
          if(input.revision!==r.revision)fail(409,'Guarda el borrador actual antes de usar la IA.');
          const d=r.draft,payload=validateMatchPayload({version:2,profileFormat:'summary',type:r.type,...(input.operation==='proofread'?{operation:'proofread',report:d.report}:{data:d.data,notes:d.notes,players:d.players})});
          aiWork++;
          try{const response=await fetchImpl(config.aiEndpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.aiToken}`},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(240000)});
            const result=await response.json();if(!response.ok)fail(response.status===429?429:502,typeof result.error==='string' && result.error.length<300?result.error:'La IA no ha podido generar el informe.');send(res,200,result);
          }finally{aiWork--;}return;
        }
      }
      if(path==='/api/leads/external' && method==='POST'){send(res,201,store.createExternalLead(actor,await body(req)));return;}
      match=path.match(/^\/api\/leads\/([^/]+)(?:\/(sign|void-signature))?$/);
      if(match){const [,id,action]=match;
        if(method==='GET' && !action){send(res,200,store.lead(actor,id));return;}
        if(method==='PATCH' && !action){send(res,200,store.updateLead(actor,id,await body(req)));return;}
        if(method==='POST' && action==='sign'){send(res,200,store.signLead(actor,id,await body(req)));return;}
        if(method==='POST' && action==='void-signature'){send(res,200,store.voidSignature(actor,id,await body(req)));return;}
      }
      fail(404,'Ruta no encontrada.');
    }catch(error){
      if(res.destroyed || res.writableEnded)return;
      // Avoid recording notes, names, credentials or provider bodies in service logs.
      if(!(error instanceof CRMError))console.error(JSON.stringify({event:'crm_request_error',type:error.name}));
      send(res,error instanceof CRMError?error.status:400,{error:error instanceof CRMError?error.message:'No se pudo completar la operación. Revisa los datos o vuelve a intentarlo.'});
    }
  });
  server.requestTimeout=260000;server.headersTimeout=10000;server.keepAliveTimeout=5000;server.maxHeadersCount=40;
  return{server,store,agenda,birthYears};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const config=configFromEnv(),{server,store,agenda}=await createCRMApp({config});
  if(config.production)agenda.start();
  server.listen(Number(process.env.PORT || 5175),config.production?'0.0.0.0':'127.0.0.1',()=>console.log('Scouty CRM listo. Datos protegidos por sesión.'));
  const stop=()=>{agenda.stop();server.close(()=>{const finish=()=>{if(agenda.running||agenda.birthYearsRunning){setTimeout(finish,100).unref();return;}store.close();process.exit(0);};finish();});setTimeout(()=>process.exit(1),20000).unref();};process.on('SIGTERM',stop);process.on('SIGINT',stop);
}
