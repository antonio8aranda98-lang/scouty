import { SECTIONS, fieldsFor, validateAIReport, validateProofreadReport, combineNotes, notesToReport } from './model.js';
import { emptyHeatmap, normalizeHeatmap } from './heatmap-model.js';

export const MATCH_KEY = 'scouty-match-drafts-v1';
export const MAX_PLAYERS = 20;
export const isMatchType = type => type === 'scouting' || type === 'united';
const text = (key, label, placeholder, required = false) => ({ key, label, placeholder, type: 'text', required });
export const MATCH_FIELDS = [
  text('match', 'Partido observado', 'Equipo local vs. equipo visitante', true),
  text('result', 'Resultado', 'Ej.: 2-1 (local-visitante)', true),
  text('league', 'Liga', 'Competición'), text('category', 'Categoría', 'Ej.: Juvenil'),
  text('date', 'Fecha del partido', 'Ej.: 02/12/2026'), text('venue', 'Campo / localidad', 'Dónde se ha jugado'),
];
export function playerFields(type) {
  const legacy = fieldsFor(type);
  return [text('name', 'Nombre y apellidos', 'Si lo conoces'),
    text('number', 'Dorsal', 'Ej.: 7'), text('team', 'Equipo', 'Club del seleccionado', true),
    text('position', 'Posición observada', 'Ej.: Interior derecho'),
    ...legacy.filter(f => ['starter','minutes','goals','assists','saves','rating','studies','level'].includes(f.key)).map(f => ({ ...f, required: false })),
  ];
}
let counter = 0;
export function newPlayer() {
  return { id: globalThis.crypto?.randomUUID?.() || `p-${Date.now()}-${++counter}`, data: {}, heatmap: emptyHeatmap() };
}
export const emptyMatchDraft = () => ({ data: {}, players: [newPlayer()], notes: { general: '' }, report: null, reviewed: false, stale: true, source: 'notes', date: new Date().toISOString() });
export function playerLabel(player, index = 0) {
  const d = player.data || {};
  return [d.name || (d.number ? `Dorsal ${d.number}` : `Seleccionado ${index + 1}`), d.name && d.number ? `#${d.number}` : '', d.team].filter(Boolean).join(' · ');
}
function invalidField(f, value) {
  if (value === undefined || value === null || String(value).trim() === '') return Boolean(f.required);
  if (!['string','number'].includes(typeof value) || String(value).length > 250) return true;
  if (f.type === 'number') {
    const n = Number(value);
    return !Number.isFinite(n) || n < f.min || n > f.max || (f.step === 1 && !Number.isInteger(n)) || (f.step === .1 && Math.abs(n * 10 - Math.round(n * 10)) > 1e-8);
  }
  if (f.key === 'number') return !/^\d{1,3}$/.test(String(value).trim());
  return f.type === 'select' && !f.options.includes(value);
}
export function validateMatch(type, draft) {
  const errors = MATCH_FIELDS.filter(f => invalidField(f, draft.data?.[f.key])).map(f => f.key);
  if (!Array.isArray(draft.players) || !draft.players.length || draft.players.length > MAX_PLAYERS) return [...errors,'players'];
  const ids = new Set();
  draft.players.forEach((p, index) => {
    if (!p || typeof p.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(p.id) || ids.has(p.id)) { errors.push('players'); return; }
    ids.add(p.id);
    const data = p.data || {};
    if (!String(data.name || '').trim() && !String(data.number || '').trim()) errors.push(`player-${index}-name`);
    playerFields(type).filter(f => invalidField(f, data[f.key])).forEach(f => errors.push(`player-${index}-${f.key}`));
  });
  // Same dorsal on opposing teams is valid; the same named/dorsal entry on one team needs review.
  const keys = draft.players.map(p => {
    const d=p?.data || {}, team=String(d.team || '').trim().toLocaleLowerCase('es');
    return { team, name: String(d.name || '').trim().toLocaleLowerCase('es'), number: String(d.number || '').trim() };
  });
  keys.forEach((p,i) => { if(keys.slice(0,i).some(q => p.team && p.team === q.team && ((p.number && p.number === q.number) || (p.name && p.name === q.name)))) errors.push(`player-${i}-identity`); });
  return [...new Set(errors)];
}
export function matchHasReport(report) {
  return Boolean(report && (report.general?.trim() || report.conclusion?.trim() || report.players?.some(p => p.summary?.trim() || SECTIONS.some(s => p[s.key]?.trim()))));
}
export function profileSummary(profile) {
  if(typeof profile.summary==='string')return profile.summary;
  return SECTIONS.map(s=>typeof profile[s.key]==='string'?profile[s.key].trim():'').filter(Boolean).join('\n\n');
}
export function validateLegacyMatchReport(report, roster) {
  const fail = () => { throw new Error('El informe global tiene un formato incorrecto o no coincide con los seleccionados.'); };
  if (!report || typeof report !== 'object' || Array.isArray(report) || typeof report.general !== 'string' || typeof report.conclusion !== 'string' || report.general.length > 15000 || report.conclusion.length > 15000 || !Array.isArray(report.players)) fail();
  const ids = roster.map(p => p.id);
  if (!ids.length || ids.length > MAX_PLAYERS || ids.some(id=>typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) || new Set(ids).size !== ids.length || report.players.length !== ids.length) fail();
  const profiles = new Map();
  for (const p of report.players) {
    if (!p || !ids.includes(p.id) || profiles.has(p.id)) fail();
    const sections = Object.fromEntries(SECTIONS.map(s => [s.key, p[s.key]]));
    if (SECTIONS.some(s => typeof sections[s.key] !== 'string' || sections[s.key].length > 15000)) fail();
    profiles.set(p.id, { id: p.id, ...sections });
  }
  const result = { general: report.general, players: ids.map(id => profiles.get(id)), conclusion: report.conclusion };
  if (!matchHasReport(result) || matchReportEntries(result).reduce((n,e) => n + e.value.length,0) > 120000) fail();
  return result;
}
export function validateMatchReport(report, roster) {
  const fail=()=>{throw new Error('El informe global tiene un formato incorrecto o no coincide con los seleccionados.');};
  if(!report || typeof report!=='object' || Array.isArray(report) || typeof report.general!=='string' || typeof report.conclusion!=='string' || report.general.length>15000 || report.conclusion.length>15000 || !Array.isArray(report.players) || !Array.isArray(roster))fail();
  const ids=roster.map(p=>p.id);
  if(!ids.length || ids.length>MAX_PLAYERS || new Set(ids).size!==ids.length || ids.some(id=>typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) || report.players.length!==ids.length)fail();
  const profiles=new Map();
  for(const p of report.players){
    if(!p || !ids.includes(p.id) || profiles.has(p.id))fail();
    if(Object.hasOwn(p,'summary')){
      if(typeof p.summary!=='string')fail();
      // Reject mixed formats instead of silently discarding an old section.
      if(SECTIONS.some(s=>p[s.key]!==undefined))fail();
    } else if(SECTIONS.some(s=>typeof p[s.key]!=='string'||p[s.key].length>15000))fail();
    const summary=profileSummary(p);
    if(summary.length>120000)fail();
    profiles.set(p.id,{id:p.id,summary});
  }
  const result={general:report.general,players:ids.map(id=>profiles.get(id)),conclusion:report.conclusion};
  if(!matchHasReport(result)||matchReportEntries(result).reduce((n,e)=>n+e.value.length,0)>120000)fail();
  return result;
}
export function matchReportEntries(report, roster = []) {
  return [ { key: 'general', label: 'Lectura global del partido', value: report.general || '' },
    ...(report.players || []).map((p,i) => ({ key: `${p.id}:summary`, label: `${playerLabel(roster.find(r=>r.id===p.id) || {data:{}},i)} — Resumen de nivel`, value: profileSummary(p) })),
    { key: 'conclusion', label: 'Conclusión global', value: report.conclusion || '' } ];
}
export function validateMatchProofread(before, after) {
  const original=validateMatchReport(before,before.players),corrected=validateMatchReport(after,before.players);
  const entries=matchReportEntries(original),updated=matchReportEntries(corrected);
  const numbers=text=>(text.match(/\d+(?:[.,]\d+)*/g)||[]).map(n=>n.replace(',','.'));
  entries.forEach((entry,i)=>{
    const value=updated[i].value;
    if(Boolean(entry.value.trim())!==Boolean(value.trim()))throw new Error('La corrección ha añadido o eliminado un resumen. Conserva tu texto y vuelve a intentarlo.');
    if(JSON.stringify(numbers(entry.value))!==JSON.stringify(numbers(value)))throw new Error('La corrección ha cambiado cifras de una persona. Conserva tu texto y vuelve a intentarlo.');
  });
  return corrected;
}
export function validateLegacyMatchProofread(before, after) {
  const original = validateLegacyMatchReport(before, before.players), corrected = validateLegacyMatchReport(after, before.players);
  const entries=original.players.flatMap(p=>SECTIONS.map(s=>({value:p[s.key]}))),updated=corrected.players.flatMap(p=>SECTIONS.map(s=>({value:p[s.key]})));
  entries.unshift({value:original.general});updated.unshift({value:corrected.general});entries.push({value:original.conclusion});updated.push({value:corrected.conclusion});
  entries.forEach((entry,i) => {
    // Reuse the individual correction safeguards for each independent text, including empty ones.
    if (!entry.value.trim() && !updated[i].value.trim()) return;
    validateProofreadReport(notesToReport({general:entry.value}),notesToReport({general:updated[i].value}));
  });
  return corrected;
}
export function literalMatchReport(draft) {
  return { general: draft.notes.general || '', players: draft.players.map(p => ({id:p.id,summary:''})), conclusion: '' };
}
export function restoreMatchDraft(type, saved, legacy) {
  if (saved && saved.data && Array.isArray(saved.players) && saved.players.length) {
    const d = { ...emptyMatchDraft(), ...saved, reviewed: false };
    d.notes = { general: typeof saved.notes?.general === 'string' ? saved.notes.general : '' };
    d.players = saved.players.slice(0,MAX_PLAYERS).map(p=>({...p,data:p.data && typeof p.data==='object'?p.data:{},heatmap:normalizeHeatmap(p.heatmap)}));
    try { if(saved.report) d.report=validateMatchReport(saved.report,d.players); } catch { d.report=null; d.stale=true; }
    return d;
  }
  const d=emptyMatchDraft();
  if (legacy && (Object.values(legacy.data || {}).some(v=>String(v).trim()) || combineNotes(legacy.notes))) {
    d.data=Object.fromEntries(MATCH_FIELDS.map(f=>[f.key,legacy.data?.[f.key] || '']));
    d.players=[{...newPlayer(),data:Object.fromEntries(playerFields(type).map(f=>[f.key,legacy.data?.[f.key] ?? ''])),heatmap:normalizeHeatmap(legacy.heatmap)}];
    d.notes={general:combineNotes(legacy.notes)};d.imported=true;
    try { const report=validateAIReport(legacy.report);d.report={general:'',players:[{id:d.players[0].id,summary:profileSummary(report)}],conclusion:''};d.stale=Boolean(legacy.stale);d.source=legacy.source; } catch { /* The original draft remains in its old storage key. */ }
  }
  return d;
}
