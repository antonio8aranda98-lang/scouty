import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { CRMError } from './domain.js';
const scrypt = promisify(scryptCallback), options = { N:65536, r:8, p:2, maxmem:128 * 1024 * 1024 };
// Bound memory use even when several login requests arrive together.
let pending = Promise.resolve();
function derive(password, salt) {
  const work = pending.then(() => scrypt(password, salt, 64, options));
  pending = work.catch(() => {}); return work;
}
export function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new CRMError(400, 'Usa una contraseña de entre 12 y 256 caracteres.');
}
export async function hashPassword(password) {
  checkPassword(password); const salt = randomBytes(16).toString('hex');
  return `scrypt:65536:8:2:${salt}:${(await derive(password,salt)).toString('hex')}`;
}
export async function verifyPassword(password, hash) {
  if (typeof password !== 'string' || password.length > 256) return false;
  const parts = String(hash || '').split(':');
  if (parts.length !== 6 || parts.slice(0,4).join(':') !== 'scrypt:65536:8:2' || !/^[a-f0-9]{32}$/.test(parts[4]) || !/^[a-f0-9]{128}$/.test(parts[5])) return false;
  return timingSafeEqual(await derive(password,parts[4]),Buffer.from(parts[5],'hex'));
}
export const token = () => randomBytes(32).toString('base64url');
export const digest = value => createHash('sha256').update(value).digest('hex');
export function cookie(req, name) {
  const item = (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith(`${name}=`));
  return item?.slice(name.length+1) || '';
}
