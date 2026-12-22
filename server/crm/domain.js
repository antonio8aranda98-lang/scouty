import {payPlan} from '../../src/crm/pay.js';
export class CRMError extends Error { constructor(status, message) { super(message); this.status = status; } }
export function fail(status, message) { throw new CRMError(status, message); }
export const BRANDS = ['scouting', 'united'];
export const STAGES = { pending_contact:'Pendiente de conseguir contacto', contacted:'Contactado', replied:'Contesta', met:'Reunido', contract_sent:'Contrato enviado', cold:'Frío', warm:'Templado', hot:'Caliente', signed:'Firmado' };
export const todayMadrid = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Madrid', year:'numeric', month:'2-digit', day:'2-digit' }).format(now);
export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value && value >= '2000-01-01' && value <= '2100-12-31';
}
export function text(value, max = 250, required = false) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, 'Revisa los campos obligatorios y su longitud.');
  return value.trim();
}
export function owner(actor) { if (actor?.role !== 'owner') fail(403, 'Solo Antonio puede realizar esta acción.'); }
export function scout(actor) { if (actor?.role !== 'collaborator') fail(403, 'Solo los ojeadores pueden registrar informes y leads externos. Antonio asigna y supervisa los partidos.'); }
export function monthKey(value) { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value || '')) fail(400, 'Mes no válido.'); return value; }
export function matchInput(input) {
  if (!input || !BRANDS.includes(input.brand) || !validDate(input.date)) fail(400, 'Indica marca y fecha válida del partido.');
  const time = text(input.time,5);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(400, 'Hora no válida.');
  return { brand:input.brand, date:input.date, time, home:text(input.home,120,true), away:text(input.away,120,true), league:text(input.league,120), category:text(input.category,120,true), venue:text(input.venue,160), municipality:text(input.municipality,120), notes:text(input.notes,2000) };
}
export const teamName = value => String(value).normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('es');
export const teamKey = (match,name) => JSON.stringify([match.brand,teamName(match.category),teamName(name)]);
export const teamKeys = (match,name) => {
  const officialId=name===match.home?match.home_id:match.away_id;
  return [...(officialId&&match.season?[JSON.stringify([match.brand,teamName(match.category),match.season,'rffm',officialId])]:[]),teamKey(match,name)];
};
export const publicUser = u => ({ id:u.id, username:u.username, name:u.name, role:u.role, active:Boolean(u.active) });
export function commissionSummary({ matches, signatures, compensation=payPlan('per_match') }) {
  const baseCents = compensation.employmentType==='contracted' ? compensation.monthlyFixedCents : Math.min(12, matches.length) * 2500;
  const bonusCents = signatures.reduce((sum, s) => sum + s.amount_cents, 0);
  return { watched:matches.length, maximum:compensation.maximum, baseCents, bonusCents, totalCents:baseCents + bonusCents, matches, signatures };
}
