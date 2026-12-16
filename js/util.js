// Utilitats compartides
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const cache = {};
export async function dades(nom) {
  if (!cache[nom]) cache[nom] = fetch(`data/${nom}.json`, { cache: 'no-cache' }).then(r => {
    if (!r.ok) throw new Error(`No s'ha pogut carregar data/${nom}.json`);
    return r.json();
  });
  return cache[nom];
}

export const MESOS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
export const MESOS_CURTS = ['gen', 'feb', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'des'];
export const DIES = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
export const DIES_LLARGS = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];

// "2026-12-04" -> Date local (sense desfasament de zona horària)
export function dataLocal(iso) {
  const [d, t = '00:00'] = iso.split('T');
  const [y, m, dd] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, m - 1, dd, h || 0, mi || 0);
}
export const isoDia = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hora = iso => iso.includes('T') ? iso.slice(11, 16) : '';
export const de = mes => /^[aeiou]/.test(mes) ? "d'" + mes : 'de ' + mes;
export function dataLlarga(iso) {
  const d = dataLocal(iso);
  return `${DIES_LLARGS[d.getDay()]} ${d.getDate()} ${de(MESOS[d.getMonth()])} de ${d.getFullYear()}`;
}
export function dataCurta(iso) {
  const d = dataLocal(iso);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

export function toast(msg) {
  const t = $('.toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

export function modal(html, onReady) {
  const dlg = $('#modal');
  $('.modal-body', dlg).innerHTML = html;
  dlg.showModal();
  dlg.onclick = e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); };
  onReady?.(dlg);
  return dlg;
}

export function descarrega(nom, contingut, tipus = 'text/plain') {
  const url = URL.createObjectURL(new Blob([contingut], { type: tipus + ';charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copia(text) {
  try { await navigator.clipboard.writeText(text); toast('Copiat al porta-retalls'); }
  catch { prompt('Copiau aquest enllaç:', text); }
}

// Itineraris reglats: el Gwido ajunta Piano i Guitarra de 1r a 3r («PIANO/GUITARRA»); aquí van separats
export const NOMS_ITINERARIS = { ORQUESTRAL: 'Instruments orquestrals', PIANO: 'Piano', GUITARRA: 'Guitarra' };
export const nomItinerari = i => NOMS_ITINERARIS[i] || (i ? i.charAt(0) + i.slice(1).toLowerCase() : '');
export const itinerariReal = (i, especialitat) => i === 'PIANO/GUITARRA'
  ? (/guitarra/i.test(especialitat || '') ? 'GUITARRA' : /piano/i.test(especialitat || '') ? 'PIANO' : i) : (i || '');
export const normalitza = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const store = {
  get(k, def) { try { const v = localStorage.getItem('cm.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem('cm.' + k, JSON.stringify(v)); } catch { /* navegació privada */ } },
};

// Adreça base de l'aplicació publicada (per als enllaços de subscripció .ics)
export function urlBase() {
  const u = new URL('.', location.href);
  u.hash = '';
  u.search = '';
  return u.href;
}

// CSV (separador automàtic ; o ,) amb cometes
export function llegeixCSV(text) {
  text = text.replace(/^﻿/, '');
  const primera = text.split(/\r?\n/)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';'
    : (primera.match(/\t/g) || []).length > (primera.match(/,/g) || []).length ? '\t' : ',';
  const files = [];
  let fila = [], camp = '', cometes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (cometes) {
      if (c === '"' && text[i + 1] === '"') { camp += '"'; i++; }
      else if (c === '"') cometes = false;
      else camp += c;
    } else if (c === '"') cometes = true;
    else if (c === sep) { fila.push(camp); camp = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      fila.push(camp); camp = '';
      if (fila.some(x => x.trim())) files.push(fila);
      fila = [];
    } else camp += c;
  }
  fila.push(camp);
  if (fila.some(x => x.trim())) files.push(fila);
  return files;
}
export function escriuCSV(files) {
  const q = v => { const s = String(v ?? ''); return /[";\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + files.map(f => f.map(q).join(';')).join('\r\n');
}
