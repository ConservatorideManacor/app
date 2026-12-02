import { $, $$, esc, store, toast, descarrega, modal, copia } from './util.js';

/* Connexió amb Google Drive
 * ---------------------------------------------------------------
 * Nivell 1 (sense configurar res): mapa de carpetes del centre amb enllaços.
 * Nivell 2 (amb un ID de client OAuth de Google Cloud): veure el contingut
 * de les carpetes, crear l'estructura i les carpetes d'expedient de cada
 * alumne i desar-hi còpies de seguretat, directament des de l'aplicació.
 */

// Rols de carpeta: reflecteixen les carpetes del Gwido (Alumnat, Documents de centre,
// Professorat, Projectes) i les necessitats habituals d'un conservatori.
export const ROLS = [
  { clau: 'arrel', nom: 'Carpeta principal del conservatori', desc: 'Unitat compartida o carpeta arrel on penja tot el demés.' },
  { clau: 'centre', nom: 'Documents de centre', desc: 'PEC, NOF, PGA, memòries, actes de claustre i de consell.' },
  { clau: 'programacions', nom: 'Programacions didàctiques', desc: 'Una subcarpeta per departament i especialitat.' },
  { clau: 'avaluacio', nom: 'Avaluació i actes', desc: 'Actes trimestrals, proves d\'accés, recitals de 6è EP, premis fi de grau.' },
  { clau: 'alumnat', nom: 'Alumnat (expedients)', desc: 'Una carpeta per alumne. L\'aplicació les pot crear automàticament.' },
  { clau: 'professorat', nom: 'Professorat', desc: 'Horaris, guàrdies, formació, documents interns.' },
  { clau: 'agrupacions', nom: 'Agrupacions i partitures', desc: 'Banda elemental, Banda Jove, orquestres, corals, cambra, combos.' },
  { clau: 'activitats', nom: 'Activitats i concerts', desc: 'Cartells, programes de mà, fotos, autoritzacions.' },
  { clau: 'projectes', nom: 'Projectes', desc: 'Campus Rock, Temporada de música contemporània, intercanvis, classes magistrals.' },
  { clau: 'admissions', nom: 'Preinscripció i matrícula', desc: 'Llistes provisionals i definitives, reclamacions, vacants.' },
  { clau: 'copies', nom: 'Còpies de seguretat de l\'app', desc: 'Còpies JSON de la base de dades d\'alumnat.' },
];

const SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
let token = null, tokenFins = 0, tokenClient = null;

const conf = () => store.get('drive', { clientId: '', carpetes: {} });
const desaConf = c => store.set('drive', c);

export const idDeUrl = u => (String(u || '').match(/folders\/([\w-]{10,})/) || String(u || '').match(/[?&]id=([\w-]{10,})/) || String(u || '').match(/^([\w-]{20,})$/) || [])[1] || '';
export const urlCarpeta = id => `https://drive.google.com/drive/folders/${id}`;

function carregaGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true });
    s.onload = res;
    s.onerror = () => rej(new Error('No s\'ha pogut carregar Google Identity Services'));
    document.head.append(s);
  });
}

async function obteToken() {
  if (token && Date.now() < tokenFins) return token;
  const { clientId } = conf();
  if (!clientId) throw new Error('Cal configurar l\'ID de client de Google (apartat Drive).');
  await carregaGIS();
  return new Promise((res, rej) => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPES,
      callback: r => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        token = r.access_token;
        tokenFins = Date.now() + (r.expires_in - 60) * 1000;
        res(token);
      },
      error_callback: e => rej(new Error(e.message || 'Inici de sessió cancel·lat')),
    });
    tokenClient.requestAccessToken({ prompt: token ? '' : 'consent' });
  });
}

async function api(path, opts = {}) {
  const t = await obteToken();
  const r = await fetch(path.startsWith('http') ? path : API + path, { ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) } });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.error?.message || `Error ${r.status}`);
  }
  return r.json();
}

export const drive = {
  configurat: () => !!conf().clientId,
  connectat: () => !!token && Date.now() < tokenFins,
  carpeta: rol => conf().carpetes[rol] || conf().carpetes.arrel || undefined,
  connecta: obteToken,
  async llista(id) {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
    const d = await api(`/files?q=${q}&fields=files(id,name,mimeType,modifiedTime,webViewLink,iconLink)&orderBy=folder,name&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true`);
    return d.files;
  },
  async creaCarpeta(nom, pare) {
    return api('/files?fields=id,name,webViewLink&supportsAllDrives=true', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nom, mimeType: 'application/vnd.google-apps.folder', ...(pare ? { parents: [pare] } : {}) }),
    });
  },
  async pujaFitxer(nom, contingut, mime, pare) {
    const meta = { name: nom, ...(pare ? { parents: [pare] } : {}) };
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    fd.append('file', new Blob([contingut], { type: mime }));
    return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true', { method: 'POST', body: fd });
  },
};

export async function vistaDrive(main) {
  const c = conf();
  main.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">Google Drive</span><h1>Connexió amb el Drive del centre</h1>
      <p>Un mapa de carpetes compartit per tot l'equip, amb accés directe des de cada secció, i (si ho activau) creació automàtica de carpetes i còpies de seguretat.</p></div>
    </div>

    <div class="grid g2" style="align-items:start">
      <section class="card">
        <h2>Mapa de carpetes</h2>
        <p class="muted">Enganxau l'enllaç de cada carpeta del Drive. Es guarda en aquest navegador; exportau-lo per compartir-lo amb la resta de l'equip directiu.</p>
        <div class="stack" data-rols>
          ${ROLS.map(r => `<label style="display:grid;gap:4px">
            <span><strong>${r.nom}</strong> <small>· ${r.desc}</small></span>
            <span class="sub-url">
              <input type="url" placeholder="https://drive.google.com/drive/folders/…" data-rol="${r.clau}" value="${c.carpetes[r.clau] ? urlCarpeta(c.carpetes[r.clau]) : ''}">
              ${c.carpetes[r.clau] ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${urlCarpeta(c.carpetes[r.clau])}">Obre</a>` : ''}
              ${c.carpetes[r.clau] && drive.configurat() ? `<button class="btn btn-ghost btn-sm" data-veure="${r.clau}">Contingut</button>` : ''}
            </span></label>`).join('')}
        </div>
        <div class="toolbar" style="margin-top:14px">
          <button class="btn" data-desa>Desa el mapa</button>
          <button class="btn btn-ghost btn-sm" data-exporta>⤓ Exporta configuració</button>
          <button class="btn btn-ghost btn-sm" data-importa>⤒ Importa configuració</button>
          <input type="file" accept=".json" hidden data-file>
        </div>
      </section>

      <section class="stack">
        <div class="card">
          <h2>Connexió directa (API de Google Drive)</h2>
          ${drive.configurat()
            ? `<p><span class="tag accent">Configurada</span> ${drive.connectat() ? '<span class="tag">sessió iniciada</span>' : ''}</p>
               <div class="toolbar"><button class="btn" data-connecta>${drive.connectat() ? 'Reconnecta' : 'Inicia sessió amb Google'}</button>
               <button class="btn btn-ghost" data-estructura title="Crea totes les carpetes del mapa dins la carpeta principal">Crea l'estructura de carpetes</button></div>`
            : '<p>Permet veure el contingut de les carpetes, crear la carpeta d\'expedient de cada alumne amb un clic i desar-hi còpies de la base de dades.</p>'}
          <label style="display:grid;gap:4px;margin-top:8px"><span>ID de client OAuth (Google Cloud)</span>
            <span class="sub-url"><input type="text" data-client value="${esc(c.clientId)}" placeholder="0000000000-xxxx.apps.googleusercontent.com"><button class="btn btn-ghost btn-sm" data-desa-client>Desa</button></span></label>
          <details style="margin-top:12px"><summary style="cursor:pointer">Com s'obté (5 minuts, una sola vegada)</summary>
            <ol style="font-size:.9rem;color:var(--ink-2)">
              <li>Entrau a <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">console.cloud.google.com</a> amb el compte del centre i creau un projecte.</li>
              <li><em>APIs i serveis → Biblioteca</em>: activau <strong>Google Drive API</strong>.</li>
              <li><em>Pantalla de consentiment OAuth</em>: tipus <strong>Intern</strong> si teniu Google Workspace; si no, Extern en mode de prova i afegiu-hi els usuaris.</li>
              <li><em>Credencials → Crea credencials → ID de client OAuth → Aplicació web</em>. A «Orígens de JavaScript autoritzats» posau-hi l'adreça d'aquesta aplicació: <code>${esc(location.origin)}</code>.</li>
              <li>Copiau l'ID de client i enganxau-lo aquí. No és cap secret: es pot compartir.</li>
            </ol></details>
        </div>
        <div class="card" data-contingut hidden></div>
      </section>
    </div>`;

  const llegeixRols = () => {
    const nou = conf();
    $$('[data-rol]', main).forEach(i => {
      const id = idDeUrl(i.value);
      if (id) nou.carpetes[i.dataset.rol] = id;
      else delete nou.carpetes[i.dataset.rol];
      if (i.value && !id) toast(`Enllaç no vàlid: ${ROLS.find(r => r.clau === i.dataset.rol).nom}`);
    });
    return nou;
  };
  $('[data-desa]', main).onclick = () => { desaConf(llegeixRols()); toast('Mapa de carpetes desat'); vistaDrive(main); };
  $('[data-desa-client]', main).onclick = () => { const x = conf(); x.clientId = $('[data-client]', main).value.trim(); desaConf(x); toast('ID de client desat'); vistaDrive(main); };
  $('[data-exporta]', main).onclick = () => descarrega('drive-conservatori-manacor.json', JSON.stringify({ tipus: 'drive-conservatori-manacor', ...llegeixRols() }, null, 1), 'application/json');
  const f = $('[data-file]', main);
  $('[data-importa]', main).onclick = () => f.click();
  f.onchange = async () => {
    try {
      const d = JSON.parse(await f.files[0].text());
      if (d.tipus !== 'drive-conservatori-manacor') throw new Error('No és una configuració d\'aquesta aplicació.');
      desaConf({ clientId: d.clientId || conf().clientId, carpetes: d.carpetes || {} });
      toast('Configuració importada');
      vistaDrive(main);
    } catch (e) { alert(e.message); }
  };
  const con = $('[data-connecta]', main);
  if (con) con.onclick = async () => { try { await drive.connecta(); toast('Connectat a Google Drive'); vistaDrive(main); } catch (e) { alert(e.message); } };
  const est = $('[data-estructura]', main);
  if (est) est.onclick = async () => {
    const arrel = conf().carpetes.arrel;
    if (!arrel) { alert('Primer indicau la carpeta principal del conservatori.'); return; }
    const falten = ROLS.filter(r => r.clau !== 'arrel' && !conf().carpetes[r.clau]);
    if (!falten.length) { toast('Totes les carpetes ja estan assignades'); return; }
    if (!confirm(`Es crearan ${falten.length} carpetes dins la carpeta principal:\n\n${falten.map(r => '· ' + r.nom).join('\n')}`)) return;
    try {
      const x = conf();
      for (const r of falten) x.carpetes[r.clau] = (await drive.creaCarpeta(r.nom, arrel)).id;
      desaConf(x);
      toast('Estructura creada');
      vistaDrive(main);
    } catch (e) { alert('Drive: ' + e.message); }
  };
  main.onclick = async e => {
    const b = e.target.closest('[data-veure]');
    if (!b) return;
    const box = $('[data-contingut]', main);
    const rol = ROLS.find(r => r.clau === b.dataset.veure);
    box.hidden = false;
    box.innerHTML = `<h2>${rol.nom}</h2><p class="muted">Carregant…</p>`;
    try {
      const fitxers = await drive.llista(conf().carpetes[rol.clau]);
      box.innerHTML = `<h2>${rol.nom}</h2>${fitxers.length ? `<ul class="list">${fitxers.map(x => `<li>
        <img src="${esc(x.iconLink)}" alt="" width="16" height="16" style="margin-top:3px">
        <a href="${esc(x.webViewLink)}" target="_blank" rel="noopener">${esc(x.name)}</a>
        <small style="margin-left:auto">${new Date(x.modifiedTime).toLocaleDateString('ca')}</small></li>`).join('')}</ul>` : '<p class="muted">Carpeta buida.</p>'}`;
    } catch (err) { box.innerHTML = `<h2>${rol.nom}</h2><p class="note warn">${esc(err.message)}</p>`; }
  };
}

// Petit bloc reutilitzable: enllaços ràpids a les carpetes configurades
export function enllacosDrive(rols) {
  const c = conf();
  const fets = rols.filter(r => c.carpetes[r]);
  if (!fets.length) return `<a class="btn btn-ghost btn-sm" href="#/drive">▲ Configura les carpetes del Drive</a>`;
  return fets.map(r => `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${urlCarpeta(c.carpetes[r])}">▲ ${esc(ROLS.find(x => x.clau === r).nom)}</a>`).join(' ');
}
export { copia, modal };
