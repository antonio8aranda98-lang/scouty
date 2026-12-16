import { createIcons, Activity, BadgeCheck, Check, ChevronDown, ClipboardList, Download, FileDown, FilePenLine, Focus, Footprints, Globe2, HardDrive, Lightbulb, MonitorSmartphone, NotebookPen, Quote, ScanSearch, ShieldCheck, Sparkles, Trash2, TrendingUp, UserRound, Waypoints } from 'lucide';
import { TYPES, SECTIONS, fieldsFor, emptyDraft, validate, notesToReport, hasNotes, validateAIReport, validateProofreadReport, combineNotes } from './model.js';
import { MATCH_KEY, MATCH_FIELDS, MAX_PLAYERS, isMatchType, emptyMatchDraft, restoreMatchDraft, validateMatch, newPlayer, matchHasReport, validateMatchReport, validateMatchProofread, literalMatchReport, matchReportEntries } from './match-model.js';
import { matchDetailsHTML, matchNotesHTML, matchReviewHTML } from './match-ui.js';
import './style.css';
import { brandLogo } from './brands.js';
import { HEATMAP_LEVELS, HEATMAP_ZONES, normalizeHeatmap, hasHeatmap, nextHeatmapLevel, heatmapHTML } from './heatmap.js';
import {buildPDF,filename} from './pdf.js';
import {preparePDFDownload,startPDFDownload} from './pdf-download.js';
import {printReport,clearReportPrint} from './report-print.js';
import './report-print.css';

const crmURL = (()=>{try{const u=new URL(import.meta.env.VITE_CRM_URL || '');return u.protocol==='https:' || (import.meta.env.DEV && ['127.0.0.1','localhost'].includes(u.hostname))?u.href:'';}catch{return '';}})();
const $ = s => document.querySelector(s);
const icons = { Activity, BadgeCheck, Check, ChevronDown, ClipboardList, Download, FileDown, FilePenLine, Focus, Footprints, Globe2, HardDrive, Lightbulb, MonitorSmartphone, NotebookPen, Quote, ScanSearch, ShieldCheck, Sparkles, Trash2, TrendingUp, UserRound, Waypoints };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const KEY = 'scouty-drafts-v1';
let drafts = {}, type = 'hundra', step = 0, errors = [], busy = false, saveTimer, storageFailed = false;
let aiPhase = 'Conectando…', correctionProposal = null, pendingRemovePlayer = null, pendingGeneration = null;
let preparedPDF=null,pdfIssue='';
let matchDrafts = {};
try {
  const stored = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const t of Object.keys(TYPES)) {
    const d = stored[t];
    if (d && typeof d.data === 'object' && d.data && typeof d.notes === 'object' && d.notes) {
      drafts[t] = { ...emptyDraft(), ...d, reviewed: false };
      for (const k of ['notes', 'report']) drafts[t][k] = Object.fromEntries(SECTIONS.map(s => [s.key, typeof d[k]?.[s.key] === 'string' ? d[k][s.key] : '']));
      drafts[t].notes = { general: combineNotes(drafts[t].notes) };
      drafts[t].heatmap = normalizeHeatmap(d.heatmap);
    }
  }
} catch { storageFailed = true; }
for (const t of Object.keys(TYPES)) drafts[t] ||= emptyDraft();
try {
  const stored=JSON.parse(localStorage.getItem(MATCH_KEY) || '{}');
  for(const t of ['scouting','united']) matchDrafts[t]=restoreMatchDraft(t,stored[t],drafts[t]);
} catch { storageFailed=true; }
for(const t of ['scouting','united']) matchDrafts[t] ||= restoreMatchDraft(t,null,drafts[t]);
const globalMode = () => isMatchType(type);
const current = () => globalMode()?matchDrafts[type]:drafts[type];
const hasReport = () => globalMode()?matchHasReport(current().report):hasNotes(current().report);
const endpoint = import.meta.env.VITE_AI_ENDPOINT?.trim();
function save() {
  clearReportPrint();
  clearPreparedPDF();
  current().date = new Date().toISOString();
  clearTimeout(saveTimer);
  try { localStorage.setItem(KEY, JSON.stringify(drafts)); localStorage.setItem(MATCH_KEY,JSON.stringify(matchDrafts)); storageFailed = false; }
  catch { storageFailed = true; }
  const status = $('#save-state');
  if (status) status.textContent = storageFailed ? 'No se ha podido guardar en este navegador' : 'Borrador guardado en este dispositivo';
}
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toast.timer); toast.timer = setTimeout(() => $('#toast').classList.remove('visible'), 5500); }
function progress() {
  if(globalMode()) {
    const d=current(),total=2+d.players.length*2;
    const n=['match','result'].filter(k=>String(d.data[k]||'').trim()).length+d.players.reduce((n,p)=>n+Number(Boolean(String(p.data.name||p.data.number||'').trim()))+Number(Boolean(String(p.data.team||'').trim())),0);
    return {n,total,percent:Math.round(n/total*100)};
  }
  const fs = fieldsFor(type), n = fs.length - validate(type, current().data).length;
  return { n, total: fs.length, percent: Math.round(n / fs.length * 100) };
}
function field(f) {
  const value = current().data[f.key] ?? '', invalid = errors.includes(f.key);
  const attrs = `id="field-${f.key}" name="${f.key}" required aria-invalid="${invalid}" ${invalid ? `aria-describedby="error-${f.key}"` : ''}`;
  return `<div class="field ${f.wide ? 'wide' : ''}"><label for="field-${f.key}">${f.label}<span class="required" aria-hidden="true">*</span></label>${f.type === 'select' ? `<select ${attrs}><option value="">Seleccionar</option>${f.options.map(o => `<option ${value === o ? 'selected' : ''}>${o}</option>`).join('')}</select>` : `<input ${attrs} type="${f.type}" value="${esc(value)}" ${f.type === 'number' ? `min="${f.min}" max="${f.max}" step="${f.step}" inputmode="${f.step === 1 ? 'numeric' : 'decimal'}" placeholder="—"` : `maxlength="250" placeholder="${f.placeholder}" autocomplete="off"`}>`}${invalid ? `<span class="error" id="error-${f.key}">Introduce ${f.type === 'number' ? `un valor válido entre ${f.min} y ${f.max}` : 'un valor válido'}.</span>` : ''}</div>`;
}
function detailsStep() {
  if(globalMode()) return matchDetailsHTML(type,current(),errors);
  return `<div class="section-heading"><span class="eyebrow">EL CONTEXTO IMPORTA</span><h2>Los datos del partido</h2><p>Una ficha clara es el comienzo de un buen informe.</p></div><div class="form-caption">${icon('clipboard-list')} Todos los campos son obligatorios. Usa 0 si no hubo acciones.</div><form id="data-form" novalidate class="field-grid">${fieldsFor(type).map(field).join('')}</form><div class="panel-actions"><span class="muted">La nota se valora de 0 a 10.</span><button class="primary" data-action="next">Continuar con las notas ${icon('notebook-pen')}</button></div>`;
}
function notesStep() {
  if(globalMode()) return matchNotesHTML(type,current(),endpoint,busy,aiPhase);
  const value = current().notes.general || '';
  return `<div class="section-heading"><span class="eyebrow">TÚ OBSERVAS. LA IA DA FORMA.</span><h2>Pega todas tus notas aquí</h2><p>No hace falta ordenarlas ni separarlas. Escribe como lo has visto en el campo.</p></div><div class="notes-tip">${icon('sparkles')}<span>La IA leerá el conjunto y redactará un informe con sentido: visión general, táctica, técnica, físico, actitud, puntos fuertes, mejoras y una conclusión final, según lo que hayas observado.</span></div><div class="note-block single-notes"><label class="note-title" for="notes-general">${icon('notebook-pen')} Notas del partido</label><div class="note-body"><textarea id="notes-general" data-note="general" rows="15" maxlength="40000" placeholder="Pega aquí tus notas tal como las has tomado. Por ejemplo: al principio le cuesta recibir de espaldas; en el 23’ se ofrece por dentro y supera una línea con el pase. Buen control hacia delante. Tras el descanso participa menos. Anima al equipo después de un error. Debe mirar antes de recibir…">${esc(value)}</textarea><div class="note-input-footer"><span>Acciones, minutos, impresiones y dudas. Todo junto.</span><span id="note-count">${value.length.toLocaleString('es-ES')} / 40.000</span></div></div></div>${heatmapEditor()}<div class="ai-banner">${icon('sparkles')}<div><strong>${endpoint ? 'De tus notas a un informe profesional' : 'Redacción con IA · Pendiente de conexión'}</strong><p>${endpoint ? 'La IA redactará con tu voz, hablando de tú al jugador o jugadora. Al generar, enviarás tus notas y datos deportivos a OpenAI mediante Scouty; evita datos personales innecesarios. Revisa el informe antes de compartirlo. La primera conexión puede tardar algo más.' : 'Puedes conservar tus notas en un borrador literal mientras se configura la conexión.'}</p></div></div><div class="panel-actions"><button class="text-button" data-action="back">Volver a los datos</button><div class="action-group"><button class="secondary" data-action="draft" ${busy ? 'disabled' : ''}>${icon('file-pen-line')} Usar mis notas sin IA</button>${endpoint ? `<button class="primary" data-action="ai" ${busy ? 'disabled' : ''}>${icon('sparkles')} ${busy ? aiPhase : 'Crear informe con IA'}</button>` : ''}</div></div>`;
}
function heatmapEditor() {
  const marked = hasHeatmap(current().heatmap);
  return `<details class="heatmap-editor" ${marked?'open':''}><summary><span>Mapa de presencia</span><small>OPCIONAL</small>${icon('chevron-down')}</summary><div class="heatmap-editor-body"><p id="heatmap-help">Toca una zona para cambiar su presencia: baja, media, alta y sin marcar. Sitúa siempre la portería rival a la derecha, aunque el equipo cambie de lado.</p><div class="heatmap-frame report-brand-${type==='united'?'united':'hundra'}">${heatmapHTML(type,current().heatmap,true)}</div><div class="heatmap-editor-footer"><span id="heatmap-status" role="status">${marked?'Se incluirá en el PDF.':'Sin zonas marcadas: no se incluirá en el PDF.'}</span><button type="button" class="text-button" id="clear-heatmap" ${marked?'':'disabled'}>Limpiar mapa</button></div><p class="heatmap-caption">Estimación visual del colaborador. Una zona sin marcar no implica ausencia de actividad.</p></div></details>`;
}
function bindHeatmap() {
  if(globalMode()) return;
  function update() {
    const map = current().heatmap;
    document.querySelectorAll('[data-zone]').forEach(button => {
      const zone = HEATMAP_ZONES[Number(button.dataset.zone)], level = map[zone.index];
      button.dataset.level=String(level); button.setAttribute('aria-label',`${zone.label}: ${HEATMAP_LEVELS[level]}`);
      button.setAttribute('aria-pressed',String(level>0)); button.querySelector('span').textContent=level||'·';
    });
    const marked=hasHeatmap(map);
    $('#heatmap-status').textContent=marked?'Se incluirá en el PDF.':'Sin zonas marcadas: no se incluirá en el PDF.';
    $('#clear-heatmap').disabled=!marked;
    current().reviewed=false; save();
  }
  document.querySelectorAll('[data-zone]').forEach(button=>button.onclick=()=>{
    if(busy)return;
    const index=Number(button.dataset.zone);
    current().heatmap[index]=nextHeatmapLevel(current().heatmap[index]); update();
  });
  $('#clear-heatmap')?.addEventListener('click',()=>{
    if(busy)return;
    current().heatmap=normalizeHeatmap(); update();
    $('[data-zone="0"]').focus();
  });
}
function reviewStep() {
  if(globalMode()) return matchReviewHTML(type,current(),endpoint,busy,aiPhase);
  const d=current().data, name=String(d.name||'').trim().split(/\s+/), contexts=fieldsFor(type).filter(f=>!['name','match','result','starter','minutes','goals','assists','saves','rating'].includes(f.key));
  return `<div class="section-heading"><span class="eyebrow">EL ÚLTIMO VISTAZO</span><h2>Un informe con tu criterio</h2><p>Revisa los datos y el texto. El PDF conservará esta identidad visual.</p></div><div class="review-origin">${icon(['ai','proofread'].includes(current().source) ? 'sparkles' : 'file-pen-line')} ${current().source === 'proofread' ? 'Redacción corregida con IA y aplicada tras tu revisión.' : current().source === 'ai' ? 'Informe redactado con IA. Contrasta cada afirmación con tus notas.' : 'Borrador literal de tus notas, sin redacción con IA.'}</div>${current().stale ? `<div class="warning">Has cambiado las notas. Vuelve al paso anterior y crea un nuevo informe para incorporarlas.</div>` : ''}<div class="report-sheet cv-report report-brand-${type === 'united' ? 'united' : 'hundra'}"><div class="report-top"><div class="report-brand-identity"><div class="report-logo-badge">${brandLogo(type)}</div><strong>${type === 'united' ? 'UNITED<span>SPORTS AGENCY</span>' : 'HUNDRA<span>SPORTS</span>'}</strong></div><span>INFORME DE PARTIDO</span></div><div class="cv-hero"><div><div class="cv-eyebrow">${type==='hundra'?'SEGUIMIENTO HUNDRA SPORTS':type==='scouting'?'CAPTACIÓN HUNDRA SPORTS':'CAPTACIÓN UNITED SPORTS AGENCY'}</div><h3 class="cv-name"><span>${esc(name[0])}</span>${name.length>1?`<span class="name-outline">${esc(name.slice(1).join(' '))}</span>`:''}</h3><div class="cv-match"><span>PARTIDO OBSERVADO</span><strong>${esc(d.match)}</strong><span class="cv-result">RESULTADO <b>${esc(d.result)}</b></span></div></div><div class="report-stats">${['minutes','rating','goals','assists','saves','starter'].map(k=>`<div class="${k==='rating'?'cv-score':''}"><b>${esc(d[k])}${k==='rating'?'<small>/10</small>':''}</b><span>${{minutes:'Minutos',goals:'Goles',assists:'Asistencias',saves:'Paradas',rating:'Nota media',starter:'Participación'}[k]}</span></div>`).join('')}</div></div>${contexts.length?`<div class="cv-context">${contexts.map(f=>`<div><span>${f.label}</span><strong>${esc(d[f.key])}</strong></div>`).join('')}</div>`:''}<div class="report-section cv-overview"><label for="report-general">Lectura del partido</label><textarea id="report-general" data-report="general" maxlength="15000" rows="${Math.max(3,Math.min(10,Math.ceil((current().report.general||'').length/70)))}" placeholder="Sin observaciones generales. Este apartado se omitirá en el PDF.">${esc(current().report.general)}</textarea></div><div class="cv-analysis">${SECTIONS.filter(s=>!['general','conclusion'].includes(s.key)).map(s=>`<div class="report-section"><label for="report-${s.key}">${s.label}</label><textarea id="report-${s.key}" data-report="${s.key}" maxlength="15000" rows="${Math.max(4,Math.min(12,Math.ceil((current().report[s.key]||'').length/38)))}" placeholder="Sin evidencia en las notas. Se omitirá en el PDF.">${esc(current().report[s.key])}</textarea></div>`).join('')}</div>${hasHeatmap(current().heatmap) ? `<section class="report-heatmap"><h4>Mapa de presencia</h4>${heatmapHTML(type,current().heatmap)}<p>Mapa orientativo según mi observación del partido.</p></section>` : ''}<div class="report-section cv-conclusion"><label for="report-conclusion">Conclusión final</label><textarea id="report-conclusion" data-report="conclusion" maxlength="15000" rows="${Math.max(4,Math.min(12,Math.ceil((current().report.conclusion||'').length/70)))}" placeholder="Escribe tu conclusión final o genera un nuevo informe con IA para que la redacte. Si la dejas vacía, se omitirá en el PDF.">${esc(current().report.conclusion)}</textarea></div><div class="cv-report-footer"><strong>${type==='united'?'UNITED SPORTS AGENCY':'HUNDRA SPORTS'}</strong><span>OBSERVACIÓN DE UN PARTIDO · USO AUTORIZADO</span></div></div>${endpoint ? `<div class="proofread-bar">${icon('sparkles')}<div><strong>Corrige también tus cambios</strong><p>La IA revisará la ortografía y la redacción del texto actual, incluidos tus añadidos. Podrás comparar la propuesta antes de aplicarla.</p></div><button type="button" class="secondary" data-action="proofread" ${busy||current().stale||!hasReport()?'disabled':''}>${busy?aiPhase:'Corregir redacción con IA'}</button></div>` : ''}<label class="review-check"><input id="reviewed" type="checkbox" ${current().reviewed?'checked':''}><span>He revisado los datos y el texto. El informe refleja mis observaciones del partido.</span></label><div class="panel-actions"><button class="text-button" data-action="back">Volver a mis notas</button><button class="primary" data-action="pdf" ${!current().reviewed||current().stale||busy?'disabled':''}>${icon('download')} Descargar informe PDF</button></div>`;
}
function clearPreparedPDF(){
  try{preparedPDF?.release();}catch{}preparedPDF=null;pdfIssue='';$('#pdf-ready')?.remove();$('#pdf-error')?.remove();
}
function preparedPDFHTML(){
  const ready=preparedPDF?`<section class="pdf-ready" id="pdf-ready" aria-label="PDF preparado"><strong>Tu PDF está listo</strong><p>Si la descarga no comienza, ábrelo y usa la opción de guardar o compartir de tu navegador.</p><div><a class="primary" href="${esc(preparedPDF.href)}" download="${esc(preparedPDF.name)}" target="_blank" rel="noopener">Descargar PDF</a><a class="secondary" href="${esc(preparedPDF.href)}" target="_blank" rel="noopener">Abrir PDF</a></div></section>`:'';
  const issue=pdfIssue?`<section class="pdf-error" id="pdf-error" role="alert"><strong>No se ha podido preparar la descarga.</strong><p>Tu informe y tus cambios se conservan. Puedes guardarlo con «Guardar mediante impresión», seleccionando «Guardar como PDF» en el menú del navegador.</p><small>Referencia para comunicar el fallo: ${esc(pdfIssue)}</small></section>`:'';
  const print=!globalMode()?`<div class="print-option"><button class="secondary" data-action="print" ${!current().reviewed||current().stale||busy?'disabled':''}>Guardar mediante impresión</button><p>Alternativa si la descarga falla. Elige «Guardar como PDF» en el menú de impresión. Incluye el texto revisado y el mapa, si lo has marcado.</p></div>`:'';
  return ready+issue+print;
}
function render() {
  const p = progress();
  $('#app').innerHTML = `<header class="topbar"><a class="logo" href="./" aria-label="Scouty, inicio"><span class="logo-mark">${icon('focus')}</span>scouty<span class="logo-period">.</span></a><span class="header-purpose">El talento merece un buen informe.</span><span class="header-badge">HUNDRA <span>×</span> UNITED</span></header><main><section class="hero"><div class="hero-copy"><div class="eyebrow light">OBSERVAR. ENTENDER. ACOMPAÑAR.</div><h1>Tu mirada.<br>Su próximo paso<span>.</span></h1><p>Transforma lo que ves en el campo en un informe<br class="desktop-break"> que ayude a seguir creciendo.</p></div><div class="pitch" aria-hidden="true"><div class="pitch-outline"><div class="pitch-mid"></div><div class="pitch-circle"></div><div class="pitch-box top"></div><div class="pitch-box bottom"></div><span class="player p1"></span><span class="player p2"></span><span class="player p3"></span><span class="player p4"></span><span class="player p5"></span><span class="ball"></span><div class="pass-line"></div></div><span class="pitch-label">CADA DETALLE CUENTA</span></div><div class="hero-caption">De la banda al informe.<br>Sin perder el partido.</div></section><section class="workspace"><div class="workspace-title"><h2>¿A quién has venido a ver?</h2><span>Tres tipos de informe. Un mismo cuidado.</span></div><div class="type-grid" aria-label="Tipo de informe">${Object.entries(TYPES).map(([key,t]) => key !== 'hundra' ? `<a class="type-card private-type" href="${esc(crmURL || '#crm-pending')}" data-private-crm><span class="type-icon">${icon(t.icon)}</span><span class="type-copy"><span class="type-brand">${t.brand}</span><strong>${t.title}</strong><span class="type-subtitle">Acceso privado · Usuario y contraseña</span></span><span class="radio-mark">${icon('shield-check')}</span></a>` : `<button class="type-card ${type === key ? 'selected' : ''}" data-type="${key}" aria-pressed="${type === key}" ${busy ? 'disabled' : ''}><span class="type-icon">${icon(t.icon)}</span><span class="type-copy"><span class="type-brand">${t.brand}</span><strong>${t.title}</strong><span class="type-subtitle">${t.subtitle}</span></span><span class="radio-mark">${type === key ? icon('check') : ''}</span></button>`).join('')}</div><div class="editor-layout"><div class="editor"><nav class="steps" aria-label="Pasos del informe">${['Datos del partido','Tus notas','Revisar y descargar'].map((s,i) => `<button data-step="${i}" class="step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}" ${busy ? 'disabled' : ''} ${i === step ? 'aria-current="step"' : ''}><span>${i < step ? icon('check') : i + 1}</span>${s}</button>`).join('')}</nav><section class="panel" aria-label="Editor del informe">${step === 0 ? detailsStep() : step === 1 ? notesStep() : reviewStep()}${step===2?preparedPDFHTML():''}</section></div><aside class="sidebar"><div class="summary-card"><span class="eyebrow">TU INFORME, EN MARCHA</span><div class="summary-icon">${icon(TYPES[type].icon)}</div><h3>${TYPES[type].label}</h3><p class="summary-name" id="summary-name">${esc(globalMode()?(current().data.match || 'Un partido. Todo el talento.'):current().data.name || 'El próximo talento tiene nombre.')}</p><div class="progress-label"><span>Datos completados</span><strong id="progress-count">${p.n}/${p.total}</strong></div><div class="progress-track"><span id="progress-bar" style="width:${p.percent}%"></span></div><div class="summary-feature">${icon('file-down')} PDF listo para compartir</div><div class="summary-feature">${icon('monitor-smartphone')} Desde el móvil o el ordenador</div><div class="save-state">${icon('hard-drive')}<span id="save-state">${storageFailed ? 'El guardado local no está disponible' : 'Borrador guardado en este dispositivo'}</span></div></div><div class="advice-card">${icon('quote')}<p>Un buen informe no solo cuenta lo que pasó. Ayuda a decidir qué trabajar después.</p><span>EL CRITERIO LO PONES TÚ.</span></div><button class="clear-button" data-action="clear">${icon('trash-2')} Borrar este borrador</button><p class="privacy-note">Tus borradores permanecen en este navegador. En un dispositivo compartido, bórralos al terminar.</p></aside></div></section></main><footer><span class="footer-brand">scouty.</span><span>Hecho para quienes ven más allá del resultado.</span><span>HUNDRA · United Sports Agency</span></footer><div id="toast" role="status" aria-live="polite"></div><dialog id="clear-dialog"><h2>¿Borrar este borrador?</h2><p>Se eliminarán los datos y notas de este tipo de informe en este navegador. ${globalMode()?'También se borrará la copia individual anterior de esta captación. ':''}Los otros tipos de informe se conservarán.</p><div class="action-group"><button class="secondary" data-action="cancel-clear">Conservar</button><button class="danger" data-action="confirm-clear">Borrar borrador</button></div></dialog>`;
  if(pendingGeneration!==null) $('#app').insertAdjacentHTML('beforeend',`<dialog id="regenerate-match-dialog"><h2>¿Crear una nueva versión?</h2><p>El texto actual, incluidas tus ediciones, se sustituirá solo si la nueva generación termina correctamente.</p><div class="action-group"><button class="secondary" data-action="cancel-regenerate">Conservar mi informe</button><button class="primary" data-action="confirm-regenerate">Crear nueva versión</button></div></dialog>`);
  createIcons({ icons });
  if(correctionProposal) $('#app').insertAdjacentHTML('beforeend',correctionDialog());
  bind();
  if (busy) document.querySelectorAll('button, textarea, input, select').forEach(el => { el.disabled = true; });
}
function validData() {
  errors = globalMode()?validateMatch(type,current()):validate(type, current().data);
  if (!errors.length) return true;
  step = 0; render(); const invalid=$(`#field-${errors[0]}`);if(invalid){let parent=invalid.parentElement;while(parent){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}invalid.focus();} toast('Revisa los campos señalados para continuar.'); return false;
}
function move(next) {
  if (busy) return;
  if (next > 0 && !validData()) return;
  if (next === 2 && !hasReport()) { step = 1; render(); toast('Añade tus notas y crea primero un borrador.'); return; }
  step = next; render(); $('.steps').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function invalidateMatch(){current().reviewed=false;current().stale=true;save();}
function bindMatch() {
  if(!globalMode())return;
  const refreshProgress=()=>{const p=progress();$('#progress-count').textContent=`${p.n}/${p.total}`;$('#progress-bar').style.width=p.percent+'%';$('#summary-name').textContent=current().data.match || 'Un partido. Todo el talento.';};
  document.querySelectorAll('[data-match-field]').forEach(el=>el.oninput=()=>{current().data[el.dataset.matchField]=el.value;el.setAttribute('aria-invalid','false');invalidateMatch();refreshProgress();});
  document.querySelectorAll('[data-player-field]').forEach(el=>el.oninput=()=>{const p=current().players.find(p=>p.id===el.dataset.player);p.data[el.dataset.playerField]=el.value;el.setAttribute('aria-invalid','false');invalidateMatch();refreshProgress();});
  document.querySelectorAll('[data-remove-player]').forEach(el=>el.onclick=()=>{if(busy)return;pendingRemovePlayer=el.dataset.removePlayer;$('#remove-player-dialog').showModal();});
  document.querySelectorAll('[data-match-report],[data-profile-section]').forEach(el=>el.oninput=()=>{if(el.dataset.matchReport)current().report[el.dataset.matchReport]=el.value;else current().report.players.find(p=>p.id===el.dataset.profileId)[el.dataset.profileSection]=el.value;current().reviewed=false;$('#reviewed').checked=false;$('[data-action="pdf"]').disabled=true;save();});
  document.querySelectorAll('[data-map-player]').forEach(frame=>{const p=current().players.find(p=>p.id===frame.dataset.mapPlayer);frame.querySelectorAll('[data-zone]').forEach(button=>button.onclick=()=>{if(busy)return;const index=Number(button.dataset.zone);p.heatmap[index]=nextHeatmapLevel(p.heatmap[index]);const level=p.heatmap[index];button.dataset.level=String(level);button.setAttribute('aria-label',`${HEATMAP_ZONES[index].label}: ${HEATMAP_LEVELS[level]}`);button.setAttribute('aria-pressed',String(level>0));button.querySelector('span').textContent=level||'·';current().reviewed=false;save();});});
  document.querySelectorAll('[data-clear-player-map]').forEach(el=>el.onclick=()=>{if(busy)return;const p=current().players.find(p=>p.id===el.dataset.clearPlayerMap);p.heatmap=normalizeHeatmap();current().reviewed=false;save();render();});
  document.querySelectorAll('.selection-index a').forEach(el=>el.onclick=()=>{const target=document.getElementById(el.getAttribute('href').slice(1));if(target)target.open=true;});
}
function bind() {
  document.querySelectorAll('[data-private-crm]').forEach(el=>el.onclick=e=>{if(!crmURL){e.preventDefault();toast('El CRM privado de captación está en preparación. Los informes de nuestros jugadores siguen disponibles aquí.');}});
  bindHeatmap();
  bindMatch();
  document.querySelectorAll('[data-type]').forEach(el => el.onclick = () => { if(busy) return; save(); type = el.dataset.type; step = 0; errors = []; render(); });
  document.querySelectorAll('[data-step]').forEach(el => el.onclick = () => move(Number(el.dataset.step)));
  $('#data-form')?.addEventListener('input', e => {
    if (!e.target.name) return;
    current().data[e.target.name] = e.target.value; current().reviewed = false; save();
    e.target.setAttribute('aria-invalid', 'false');
    const p = progress(); $('#progress-count').textContent = `${p.n}/${p.total}`; $('#progress-bar').style.width = p.percent + '%'; $('#summary-name').textContent = current().data.name || 'El próximo talento tiene nombre.';
  });
  document.querySelectorAll('[data-note]').forEach(el => el.oninput = () => { current().notes = { general: el.value }; const counter = $('#note-count'); if (counter) counter.textContent = `${el.value.length.toLocaleString('es-ES')} / 40.000`; current().stale = true; current().reviewed = false; save(); });
  document.querySelectorAll('[data-report]').forEach(el => el.oninput = () => { current().report[el.dataset.report] = el.value; current().reviewed = false; $('#reviewed').checked = false; $('[data-action="pdf"]').disabled = true; const print=$('[data-action="print"]');if(print)print.disabled=true;save(); });
  $('#proofread-dialog')?.addEventListener('cancel',()=>{correctionProposal=null;});
  $('#regenerate-match-dialog')?.addEventListener('cancel',()=>{pendingGeneration=null;});
  $('#remove-player-dialog')?.addEventListener('cancel',()=>{pendingRemovePlayer=null;});
  $('#reviewed')?.addEventListener('change', e => { current().reviewed = e.target.checked; const disabled=!e.target.checked || current().stale || !hasReport(); $('[data-action="pdf"]').disabled=disabled;const print=$('[data-action="print"]');if(print)print.disabled=disabled;save(); });
  document.querySelectorAll('[data-action]').forEach(el => el.onclick = async () => {
    const a = el.dataset.action;
    if(a==='add-player' && globalMode() && current().players.length<MAX_PLAYERS){current().players.push(newPlayer());current().stale=true;current().reviewed=false;save();render();const i=current().players.length-1;$(`#field-player-${i}-name`)?.focus();}
    if(a==='cancel-remove-player'){pendingRemovePlayer=null;$('#remove-player-dialog').close();}
    if(a==='confirm-remove-player'&&pendingRemovePlayer){current().players=current().players.filter(p=>p.id!==pendingRemovePlayer);pendingRemovePlayer=null;current().stale=true;current().reviewed=false;save();render();}
    if(a==='cancel-regenerate'){pendingGeneration=null;$('#regenerate-match-dialog').close();}
    if(a==='confirm-regenerate'){const ai=pendingGeneration;pendingGeneration=null;await makeReport(ai,true);}
    if (a === 'next') move(1);
    if (a === 'back') move(step - 1);
    if (a === 'draft' || a === 'ai') await makeReport(a === 'ai');
    if (a === 'pdf') await downloadPDF();
    if (a === 'print' && !globalMode() && current().reviewed && !current().stale && hasReport() && !busy && validData()) {
      try{printReport($('.report-sheet'),filename(current().data.name));}
      catch{toast('Este navegador no ha abierto la impresión. Abre Scouty en Safari o Chrome y vuelve a probar; tu borrador se conserva en este navegador.');}
    }
    if (a === 'proofread') await proofreadReport();
    if (a === 'apply-correction' && correctionProposal) {
      current().report=correctionProposal.after; current().source='proofread'; current().reviewed=false;
      correctionProposal=null; save(); render(); toast('Corrección aplicada. Revisa el informe antes de descargarlo.');
      $('#reviewed')?.focus();
    }
    if (a === 'cancel-correction') { correctionProposal=null; $('#proofread-dialog').close(); }
    if (a === 'clear') $('#clear-dialog').showModal();
    if (a === 'cancel-clear') $('#clear-dialog').close();
    if (a === 'confirm-clear') { if(globalMode()){matchDrafts[type]=emptyMatchDraft();drafts[type]=emptyDraft();}else drafts[type] = emptyDraft(); save(); step = 0; errors = []; render(); toast('Borrador eliminado.'); }
  });
}
async function makeReport(ai,confirmed=false) {
  if (!validData()) return;
  if (!hasNotes(current().notes)) { toast('Añade al menos una observación del partido.'); $('#notes-general')?.focus(); return; }
  if (Object.values(current().notes).join('').length > 40000) { toast('Reduce las notas a un máximo de 40.000 caracteres en total.'); return; }
  if(hasReport()&&!confirmed&&globalMode()){pendingGeneration=ai;render();$('#regenerate-match-dialog').showModal();return;}
  if (!globalMode() && hasReport() && !confirm('Se sustituirá el texto del informe actual, incluidas tus ediciones. ¿Crear un nuevo borrador?')) return;
  if (ai) aiPhase = 'Conectando…';
  busy = true;
  const draft = current();
  const payload = { version: globalMode()?2:1, type, ...(globalMode()?{profileFormat:'summary'}:{}), data: { ...draft.data }, notes: { ...draft.notes }, ...(globalMode()?{players:draft.players.map(p=>({id:p.id,data:{...p.data}}))}:{}) };
  render();
  try {
    let report;
    if (ai) {
      report = await requestAIReport(payload);
    } else { report = globalMode()?literalMatchReport(draft):notesToReport(draft.notes); }
    draft.report = report; if(globalMode())draft.imported=false; draft.source = ai ? 'ai' : 'notes'; draft.stale = false; draft.reviewed = false; save(); step = 2;
  } catch (error) { toast(error.name === 'TimeoutError' ? 'El servicio ha tardado demasiado. Tus notas siguen guardadas.' : error.message); }
  finally { busy = false; const message = $('#toast')?.textContent; render(); if(message) toast(message); }
}
async function requestAIReport(payload, phase='Redactando…') {
  if (!endpoint) throw new Error('La conexión con IA todavía no está configurada.');
  const url = new URL(endpoint, location.href);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('El servicio de IA debe usar HTTPS.');
  aiPhase='Conectando…'; render();
  const health=await fetch(new URL('/health',url),{signal:AbortSignal.timeout(120000),credentials:'omit',redirect:'error'});
  if(!health.ok||!(await health.json()).aiReady) throw new Error('El servicio de IA aún no está activado. Antonio debe completar la configuración.');
  aiPhase=phase; render();
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(payload.version===2?240000:120000),credentials:'omit',redirect:'error'});
  if(!response.ok) {
    const detail=await response.json().catch(()=>({}));
    throw new Error(typeof detail.error==='string'&&detail.error.length<300?detail.error:'No se pudo completar la solicitud.');
  }
  const report=(await response.json()).report;
  return payload.version===2?validateMatchReport(report,payload.players||payload.report.players):validateAIReport(report);
}
function correctionDialog() {
  const before=globalMode()?matchReportEntries(correctionProposal.before,current().players):SECTIONS.map(s=>({...s,value:correctionProposal.before[s.key]}));
  const after=globalMode()?matchReportEntries(correctionProposal.after,current().players):SECTIONS.map(s=>({...s,value:correctionProposal.after[s.key]}));
  const changed=before.map((s,i)=>({...s,after:after[i].value})).filter(s=>s.value!==s.after);
  return `<dialog id="proofread-dialog" class="proofread-dialog" aria-labelledby="proofread-title"><h2 id="proofread-title">Revisa la corrección propuesta</h2><p>Compara los apartados modificados. Tu texto actual se conservará hasta que apliques esta propuesta.</p>${changed.map(s=>`<section class="correction-section"><h3>${esc(s.label)}</h3><div class="correction-compare"><div><strong>Tu texto actual</strong><pre>${esc(s.value)}</pre></div><div><strong>Propuesta de la IA</strong><pre>${esc(s.after)}</pre></div></div></section>`).join('')}<div class="action-group correction-actions"><button type="button" class="secondary" data-action="cancel-correction">Conservar mi texto</button><button type="button" class="primary" data-action="apply-correction">Aplicar corrección</button></div></dialog>`;
}
async function proofreadReport() {
  if(busy||current().stale)return;
  let before;
  try { before=globalMode()?validateMatchReport(current().report,current().players):validateAIReport(current().report); }
  catch { toast('Añade texto al informe antes de corregirlo.');return; }
  if((globalMode()?matchReportEntries(before).reduce((n,e)=>n+e.value.length,0):Object.values(before).join('').length)>(globalMode()?120000:40000)){toast(`El texto para corregir admite un máximo de ${globalMode()?'120.000':'40.000'} caracteres en total.`);return;}
  correctionProposal=null;busy=true;aiPhase='Conectando…';render();
  let message='';
  try {
    const proposed=await requestAIReport({version:globalMode()?2:1,...(globalMode()?{profileFormat:'summary'}:{}),type,operation:'proofread',report:before},'Corrigiendo…');
    const after=globalMode()?validateMatchProofread(before,proposed):validateProofreadReport(before,proposed);
    if(JSON.stringify(before)===JSON.stringify(after)) message='La IA no ha propuesto cambios. Tu texto se conserva.';
    else correctionProposal={before,after};
  } catch(error) { message=error.name==='TimeoutError'?'La corrección ha tardado demasiado. Tu texto se conserva.':`${error.message} No se han aplicado cambios.`; }
  finally { busy=false;render();if(message)toast(message); }
  if(correctionProposal)$('#proofread-dialog').showModal();
}
async function downloadPDF() {
  if (!validData() || !current().reviewed || current().stale || !hasReport() || busy) return;
  clearPreparedPDF();
  busy = true; $('[data-action="pdf"]').disabled = true;
  let stage='COPIA';
  try {
    // Drafts contain only JSON data; do not require structuredClone on older mobiles.
    const draft=JSON.parse(JSON.stringify(current())),reportType=type;
    stage='GENERAR';
    let doc;
    if(isMatchType(reportType)){const {buildMatchPDF}=await import('./match-pdf.js');doc=buildMatchPDF(reportType,draft);}
    else doc=buildPDF(reportType,draft);
    stage='ARCHIVO';
    preparedPDF=preparePDFDownload(doc,filename(isMatchType(reportType)?`Captacion-${draft.data.match}`:draft.data.name));
    const started=startPDFDownload(preparedPDF);
    busy=false;render();
    toast(started?'PDF listo. Si no se descarga, pulsa «Abrir PDF».':'Tu PDF está listo. Pulsa «Abrir PDF» para guardarlo desde el visor.');
  } catch(error) {
    const kind=['TypeError','RangeError','SecurityError','NotSupportedError'].includes(error?.name)?error.name:'Error';
    pdfIssue=`PDF2-${stage}-${kind}`;
    console.warn('Scouty PDF export failed',{stage,name:kind});
    busy=false;render();
    $('#pdf-error')?.scrollIntoView({block:'center',behavior:'smooth'});
    toast('La descarga ha fallado. Usa «Guardar mediante impresión» para conservar el informe en PDF.');
  }
  finally { busy = false; const button=$('[data-action="pdf"]');if(button)button.disabled=!current().reviewed || current().stale; }
}
render();
