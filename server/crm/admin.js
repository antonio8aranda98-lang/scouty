import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { readFileSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CRMStore } from './store.js';
import { hashPassword } from './auth.js';

const directory=resolve(process.env.CRM_DATA_DIR || 'data/crm');
const geometry=JSON.parse(readFileSync(new URL('../../public/madrid-municipios.json',import.meta.url),'utf8'));
const store=new CRMStore(resolve(directory,'scouty.sqlite'),{municipalities:geometry.features.filter(f=>f.properties.selectable!==false).map(f=>f.properties.NAMEUNIT)});
let muted=false;
const output=new Writable({write(chunk,encoding,callback){if(!muted)process.stdout.write(chunk,encoding);callback();}});
const terminal=createInterface({input:process.stdin,output,terminal:Boolean(process.stdin.isTTY)});
async function password(label){process.stdout.write(label);muted=true;try{return await terminal.question('');}finally{muted=false;process.stdout.write('\n');}}
try{
  const command=process.argv[2];
  if(command==='owner'){
    if(!process.stdin.isTTY)throw new Error('Crea el administrador en una terminal interactiva. No pases contraseñas como argumentos.');
    if(store.get("SELECT id FROM users WHERE role='owner'"))throw new Error('Antonio ya tiene una cuenta. No se creará otra ni se cambiará su contraseña.');
    const username=await terminal.question('Usuario de Antonio: '),name=await terminal.question('Nombre visible: ');
    const first=await password('Contraseña (mínimo 12 caracteres, entrada oculta): '),second=await password('Repite la contraseña: ');
    if(first!==second)throw new Error('Las contraseñas no coinciden.');
    store.addUser(null,{username,name},await hashPassword(first),{bootstrap:true});console.log('Administrador creado. Ya puedes iniciar sesión.');
  }else if(command==='import'){
    const filename=process.argv[3];if(!filename)throw new Error('Indica la ruta privada del JSON de importación.');
    const actor=store.get("SELECT * FROM users WHERE role='owner' AND active=1");if(!actor)throw new Error('Crea primero la cuenta de Antonio.');
    const result=store.importUnited(actor,JSON.parse(readFileSync(resolve(filename),'utf8')));
    console.log(JSON.stringify(result));console.log('Sin colaboradores ni fechas inventadas. Las firmas históricas sin fecha no generan comisión.');
  }else if(command==='backup'){
    const directoryBackup=resolve(directory,'backups');mkdirSync(directoryBackup,{recursive:true,mode:0o700});
    const file=resolve(directoryBackup,`scouty-${new Date().toISOString().replace(/[:.]/g,'-')}.sqlite`);
    store.db.prepare('VACUUM INTO ?').run(file);chmodSync(file,0o600);
    const copy=new DatabaseSync(file,{readOnly:true});try{if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw new Error('La copia no supera la comprobación de integridad.');}finally{copy.close();}
    console.log(`Copia verificada: ${file}`);
  }else throw new Error('Usa owner, import <archivo> o backup.');
}catch(error){console.error(error.message);process.exitCode=1;}
finally{terminal.close();store.close();}
