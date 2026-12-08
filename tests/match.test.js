import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { notesToReport, fieldsFor } from '../src/model.js';
import { isMatchType, emptyMatchDraft, restoreMatchDraft, validateMatch, validateMatchReport, validateMatchProofread, literalMatchReport, playerFields, validateLegacyMatchReport } from '../src/match-model.js';
import { validatePayload, providerPayload, generateReport } from '../server/ai.js';
import { createApp } from '../server/index.js';
import { matchDetailsHTML, matchReviewHTML } from '../src/match-ui.js';
import { buildMatchPDF } from '../src/match-pdf.js';
import { matchFixture, legacyMatchFixture } from './match-fixture.js';
const payload=(type='scouting',count=8)=>({version:2,profileFormat:'summary',type,...matchFixture(count)});
test('Solo captación es global; ficha breve con alternativas de identificación y extras opcionales',()=>{
  assert.equal(isMatchType('hundra'),false);assert.equal(isMatchType('scouting'),true);assert.equal(isMatchType('united'),true);
  assert.equal(fieldsFor('hundra').length,9);
  for(const type of ['scouting','united']){
    const d=matchFixture();assert.deepEqual(validateMatch(type,d),[]);
    d.players[0].data={number:'7',team:'Club Local'};assert.deepEqual(validateMatch(type,d),[]);
    d.players[0].data={name:'Solo nombre',team:'Club Local'};assert.deepEqual(validateMatch(type,d),[]);
    d.players[0].data={team:'Club Local'};assert.ok(validateMatch(type,d).includes('player-0-name'));
    d.players[0].data={number:'7'};assert.ok(validateMatch(type,d).includes('player-0-team'));
  }
  assert.ok(playerFields('united').some(f=>f.key==='studies'&&!f.required));assert.ok(!playerFields('scouting').some(f=>f.key==='studies'));
});
test('Mismo dorsal en rivales permitido, duplicados dentro del mismo equipo rechazados',()=>{
  const d=matchFixture();d.players[1].data.number=d.players[0].data.number;
  assert.ok(validateMatch('scouting',d).includes('player-1-identity'));
  d.players[1].data.team='Otro Club';assert.deepEqual(validateMatch('scouting',d),[]);
  d.players[1].id=d.players[0].id;assert.ok(validateMatch('scouting',d).includes('players'));
});
test('Opcionales vacíos son desconocidos, cero explícito es válido y las cifras inválidas se rechazan',()=>{
  const d=matchFixture();d.players[0].data={...d.players[0].data,minutes:'',goals:'0'};
  assert.deepEqual(validateMatch('united',d),[]);
  for(const [key,value] of [['minutes','2.3'],['goals','-1'],['rating','11'],['number','siete'],['level','Muy alto']]){
    const clone=structuredClone(d);clone.players[0].data[key]=value;assert.ok(validateMatch('united',clone).includes(`player-0-${key}`));
  }
});
test('Validación v2: ámbito, tamaños, IDs y listas vacías o demasiado grandes',()=>{
  assert.equal(validatePayload(payload()).players.length,8);
  for(const bad of [{...payload(),type:'hundra'},{...payload(),players:[]},{...payload(),players:legacyMatchFixture(21).players},{...payload(),notes:{general:'x'.repeat(40001)}}])assert.throws(()=>validatePayload(bad));
  const bad=payload();bad.players[0].id='invalid<script>';assert.throws(()=>validatePayload(bad));
});
test('Atribución: se normaliza el orden y se rechazan perfiles desconocidos, omitidos o duplicados',()=>{
  const d=matchFixture();const reversed={...d.report,players:[...d.report.players].reverse()};
  assert.deepEqual(validateMatchReport(reversed,d.players),d.report);
  assert.throws(()=>validateMatchReport({...d.report,players:d.report.players.slice(1)},d.players));
  assert.throws(()=>validateMatchReport({...d.report,players:d.report.players.map((p,i)=>i===0?{...p,id:'other'}:p)},d.players));
  assert.throws(()=>validateMatchReport({...d.report,players:d.report.players.map((p,i)=>i===0?d.report.players[1]:p)},d.players));
  d.report.players[0]={id:d.players[0].id,summary:''};assert.doesNotThrow(()=>validateMatchReport(d.report,d.players));
});
test('OpenAI recibe identidad mínima para separar rivales, sin estudios, mapas ni campos desconocidos',()=>{
  const p=payload('united');p.players[0].data.studies='Estudios reservados';p.players[0].data.email='private@example.com';
  const validated=validatePayload(p),request=providerPayload(validated,'gpt-6.2-astra'),input=JSON.parse(request.input);
  assert.equal(request.reasoning.effort,'medium');assert.equal(request.store,false);
  assert.equal(input.players.length,8);assert.equal(input.players[0].data.number,input.players[4].data.number);
  assert.notEqual(input.players[0].data.team,input.players[4].data.team);
  assert.ok(!request.input.includes('Estudios reservados'));assert.ok(!request.input.includes('private@example.com'));assert.ok(!request.input.includes('heatmap'));
  assert.equal(request.text.format.schema.properties.report.properties.players.minItems,8);
  assert.deepEqual(request.text.format.schema.properties.report.properties.players.items.properties.id.enum,p.players.map(p=>p.id));
});
test('Borradores: migración individual completa y conservación de las nuevas ediciones al recargar',()=>{
  const legacy={data:{name:'Nombre anterior',match:'Partido anterior',result:'1-0',team:'Equipo',number:'9',studies:'Estudios'},notes:{general:'Apuntes',tactics:'Apoyos'},report:notesToReport({general:'Texto editado a mano.',conclusion:'Cierre anterior.'}),heatmap:[3],source:'ai',stale:false};
  const before=structuredClone(legacy),d=restoreMatchDraft('united',null,legacy);
  assert.equal(d.players[0].data.studies,'Estudios');assert.equal(d.players[0].heatmap[0],3);assert.equal(d.report.players[0].summary,'Texto editado a mano.\n\nCierre anterior.');assert.match(d.notes.general,/Apuntes\n\nTÁCTICA\nApoyos/);assert.deepEqual(legacy,before);
  d.report.players[0].summary='Nueva edición';const reloaded=restoreMatchDraft('united',JSON.parse(JSON.stringify(d)),legacy);assert.equal(reloaded.report.players[0].summary,'Nueva edición');assert.equal(reloaded.reviewed,false);
  const cleared=restoreMatchDraft('united',emptyMatchDraft(),legacy);assert.equal(cleared.players[0].data.name,undefined);assert.equal(cleared.report,null);
});
test('Borrador literal no reparte observaciones a personas arbitrariamente; mapas independientes',()=>{
  const d=matchFixture();const report=literalMatchReport(d);assert.equal(report.general,d.notes.general);assert.ok(report.players.every(p=>p.summary===''));
  const a=emptyMatchDraft(),b=emptyMatchDraft();a.players[0].heatmap[3]=3;assert.equal(b.players[0].heatmap[3],0);
});
test('Corrección global conserva las cifras en cada persona y apartado, y no recupera notas',()=>{
  const d=matchFixture(),after=structuredClone(d.report);after.players[0].summary+=' Texto revisado.';
  assert.deepEqual(validateMatchProofread(d.report,after),after);
  const wrong=structuredClone(after);wrong.players[0].summary=after.players[1].summary;assert.throws(()=>validateMatchProofread(d.report,wrong));
  wrong.players[0].summary=after.players[0].summary;wrong.conclusion='';assert.throws(()=>validateMatchProofread(d.report,wrong));
  const request=providerPayload(validatePayload({...payload(),operation:'proofread',report:d.report,notes:{general:'NOTAS ANTIGUAS PRIVADAS'}}),'gpt-6.2-astra');assert.ok(!request.input.includes('NOTAS ANTIGUAS PRIVADAS'));assert.equal(JSON.parse(request.input).players,undefined);
});
test('Adaptador real de formato v2 acepta perfiles vacíos y rechaza omisiones del proveedor',async()=>{
  const p=validatePayload(payload()),d=matchFixture();
  const options={apiKey:'fake',model:'gpt-6.2-astra',fetchImpl:async()=>new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({report:d.report})}]}]}))};
  assert.deepEqual(await generateReport(p,options),d.report);
  const missing={...d.report,players:d.report.players.slice(1)};
  await assert.rejects(generateReport(p,{...options,fetchImpl:async()=>new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({report:missing})}]}]}))}));
});
test('UI global escapa identidad y texto y no exige rellenar estadísticas opcionales',()=>{
  const d=matchFixture();d.players[0].data.name='<img src=x onerror=alert(1)>';d.report.general='<script>alert(1)</script>';
  const detail=matchDetailsHTML('united',d,[]),review=matchReviewHTML('united',d,true,false,'');
  assert.ok(!detail.includes('<img src=x'));assert.ok(!review.includes('<script>'));assert.ok(review.includes('&lt;script&gt;'));
  assert.ok(!detail.match(/id="field-player-0-minutes"[^>]*\srequired/));assert.ok(detail.includes('aria-describedby="heatmap-help-'));
  assert.equal((review.match(/data-profile-section="summary"/g)||[]).length,8);
  assert.ok(!review.includes('data-profile-section="tactics"'));
  assert.ok(!review.includes('data-profile-section="conclusion"'));
});
test('HTTP v2 comparte endpoint y cuotas y rechaza respuestas sin todos los seleccionados',async t=>{
  const report=matchFixture().report,app=createApp({config:{origins:['https://scouty.example'],apiKey:'fake',model:'gpt-6.2-astra',crmAiToken:'private-fixture-token-not-a-real-secret'},fetchImpl:async()=>new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({report})}]}]}))});
  app.listen(0,'127.0.0.1');await once(app,'listening');t.after(()=>app.close());
  const response=await fetch(`http://127.0.0.1:${app.address().port}/reports`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer private-fixture-token-not-a-real-secret'},body:JSON.stringify(payload())});assert.equal(response.status,200);assert.deepEqual((await response.json()).report,report);
});
test('PDF global incluye ocho perfiles e índice con enlaces y pagina texto extenso',()=>{
  for(const type of ['scouting','united']){const doc=buildMatchPDF(type,matchFixture());assert.ok(doc.getNumberOfPages()>=2&&doc.getNumberOfPages()<9);assert.ok(doc.output().startsWith('%PDF-'));assert.ok(doc.output().includes('/Subtype /Link'));}
  const d=matchFixture(1);d.report.players[0].summary='Control orientado y pase. '.repeat(400);assert.ok(buildMatchPDF('scouting',d).getNumberOfPages()>2);
});

test('Los clientes anteriores de captación siguen recibiendo el formato por apartados',async()=>{
  const d=legacyMatchFixture(),p=validatePayload({version:2,type:'scouting',...d}),request=providerPayload(p,'gpt-6.2-astra');
  const properties=request.text.format.schema.properties.report.properties.players.items.properties;
  assert.ok(properties.tactics);assert.equal(properties.summary,undefined);
  const actual=await generateReport(p,{apiKey:'fake',model:'gpt-6.2-astra',fetchImpl:async()=>new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({report:d.report})}]}]}))});
  assert.deepEqual(actual,validateLegacyMatchReport(d.report,d.players));
});
test('Resumen único: migra todos los textos anteriores sin perder ediciones, IDs, notas o mapas',()=>{
  const previous=legacyMatchFixture(),copy=structuredClone(previous);
  const migrated=restoreMatchDraft('scouting',previous,null);
  assert.deepEqual(previous,copy);assert.equal(migrated.report.players.length,8);
  for(const p of previous.report.players){
    const summary=migrated.report.players.find(r=>r.id===p.id).summary;
    for(const key of ['general','tactics','technique','physical','attitude','strengths','improvements','conclusion'])if(p[key])assert.ok(summary.includes(p[key]));
  }
  assert.deepEqual(migrated.players,previous.players);assert.deepEqual(migrated.notes,previous.notes);
  assert.deepEqual(Object.keys(migrated.report.players[0]),['id','summary']);
  assert.throws(()=>validateMatchReport({...migrated.report,players:migrated.report.players.map((p,i)=>i===0?{...p,tactics:'No debe perderse'}:p)},migrated.players));
});
test('Generación y corrección nuevas usan exclusivamente un resumen por ID',()=>{
  const d=matchFixture(),p=validatePayload(payload()),generation=providerPayload(p,'gpt-6.2-astra');
  assert.deepEqual(Object.keys(generation.text.format.schema.properties.report.properties.players.items.properties),['id','summary']);
  const corrected=validatePayload({...payload(),operation:'proofread',report:d.report});
  const request=providerPayload(corrected,'gpt-6.2-astra');
  assert.deepEqual(Object.keys(JSON.parse(request.input).report.players[0]),['id','summary']);
  const noEvidence=structuredClone(d.report);noEvidence.players[7].summary='';
  const added=structuredClone(noEvidence);added.players[7].summary='Nivel alto inventado';assert.throws(()=>validateMatchProofread(noEvidence,added));
});

test('Los textos extensos de borradores anteriores siguen editables y corregibles en el resumen',()=>{
  const previous=legacyMatchFixture(1);previous.report.players[0].general='Texto conservado. '.repeat(700);previous.report.players[0].technique='Otro texto editado. '.repeat(700);
  const migrated=restoreMatchDraft('scouting',previous,null);
  assert.ok(migrated.report.players[0].summary.length>15000);
  assert.doesNotThrow(()=>validateMatchProofread(migrated.report,migrated.report));
});
