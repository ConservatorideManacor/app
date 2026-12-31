import { store } from './util.js';

/* Inici de sessió amb Google (compartit per Drive i Calendar)
 * Cal un ID de client OAuth (apartat Drive de l'aplicació). No és cap secret.
 */
const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/calendar',
].join(' ');

let token = null, tokenFins = 0;

export const clientId = () => store.get('drive', { clientId: '' }).clientId || '';
export const configurat = () => !!clientId();
export const connectat = () => !!token && Date.now() < tokenFins;

function carregaGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true });
    s.onload = res;
    s.onerror = () => rej(new Error('No s\'ha pogut carregar l\'inici de sessió de Google'));
    document.head.append(s);
  });
}

export async function obteToken() {
  if (connectat()) return token;
  if (!configurat()) throw new Error('Cal configurar l\'ID de client de Google (secció Drive → Connexió directa).');
  await carregaGIS();
  return new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: clientId(), scope: SCOPES,
      callback: r => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        token = r.access_token;
        tokenFins = Date.now() + (r.expires_in - 60) * 1000;
        res(token);
      },
      error_callback: e => rej(new Error(e.message || 'Inici de sessió cancel·lat')),
    });
    tc.requestAccessToken({ prompt: token ? '' : 'consent' });
  });
}

export async function api(url, opts = {}) {
  const t = await obteToken();
  const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
  if (r.status === 204) return null;
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.error?.message || `Error ${r.status}`);
  }
  return r.json();
}
