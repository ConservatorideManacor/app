import { store, dades, normalitza } from './util.js';
import { api, configurat, connectat } from './google.js';
import { ambServidor, calendarisServidor, esdevenimentsServidor, perfil } from './servidor.js';

/* Calendaris del centre
 * ---------------------------------------------------------------
 * · «Activitats» és públic: ve de data/esdeveniments.json (sincronitzat amb el Gwido).
 * · Els calendaris interns (reunions, reserves d'espais, PEI, incidències…) es copien del
 *   Gwido amb el marcador «Copia calendaris» i es guarden NOMÉS en aquest navegador.
 * · Per compartir-ne un amb qui vulgueu, l'aplicació el crea a Google Calendar (compte
 *   del centre) i hi afegeix les persones. Qui hi tingui accés el veu aquí iniciant sessió
 *   amb Google, o directament al seu Google Calendar.
 */

// Colors suaus amb el mateix to que el Gwido, perquè el personal els reconegui
export const CALENDARIS = {
  // rols: qui el veu amb el servidor (l'equip directiu ho veu tot)
  2: { nom: 'Activitats', curt: 'Activitats', color: '#e5484d', public: true, rols: ['admin', 'professor', 'alumne'] },
  3: { nom: 'Reunions, claustres, concerts i avaluacions', curt: 'Reunions', color: '#30a46c', rols: ['admin', 'professor'] },
  5: { nom: "Reserva d'espais", curt: 'Espais', color: '#0ea5b7', rols: ['admin', 'professor'] },
  7: { nom: "Reserva d'espais - alumnat", curt: 'Espais alumnat', color: '#d6409f', rols: ['admin', 'professor'] },
  6: { nom: "Registre d'incidències", curt: 'Incidències', color: '#f08c3a', sensible: true, rols: ['admin'] },
  8: { nom: 'PEI', curt: 'PEI', color: '#8b8d98', rols: ['admin', 'professor', 'alumne'] },
};
export const PREFIX_GOOGLE = 'Conservatori · ';
// Etiquetes amb què arriben els esdeveniments del Gwido, segons el calendari
export const etiquetesDe = id => { const r = CALENDARIS[id]?.rols || ['admin']; return r.includes('alumne') ? ['tothom'] : r.includes('professor') ? ['professorat'] : []; };
export const NOMS_ETIQUETES_BASE = { tothom: 'Tothom', professorat: 'Tot el professorat', alumnat: "Tot l'alumnat i famílies" };

// --- Classificació per tipus (la mateixa que tools/sincronitza-gwido.py) ---
const CATEGORIES = [
  ['admissions', 'Admissions i matrícula', /matr[ií]cula|preinscripci|proves? d'acc[eé]s|admesos|adjudicaci|vacants|confirmaci[oó] de pla[cç]a|reclamacions|convocat[oò]ria extraordin|certificat/i],
  ['avaluacions', 'Avaluacions', /avaluaci|recitals? 6|pre-recital|tribunal/i],
  ['reunions', 'Reunions', /reuni[oó]|claustre|horaris|^(piano|piano complementari|viol[ií]|viola|violoncel|contrabaix|arpa|guitarra|flauta|flauta travessera|obo[eè]|clarinet|fagot|sax[oò]fon|trompa|trompeta|trombó|tuba|bombard[ií]|percussi[oó]|bateria|cant)\b[^-]*-\s*\S/i],
  ['academic', 'Curs acadèmic', /inici (de )?classes|inici d'assajos|inici assajos|pianista acompanyant|publicaci[oó] horaris|graduaci/i],
  ['formacio', 'Classes magistrals i cursos', /classes? magistrals?|masterclass|curs |taller|campus|aprendre a escoltar|audici[oó] comentada|confer[eè]ncia/i],
  ['dansa', 'Dansa', /dansa|manacor ?balla|\bDA\b/],
  ['concerts', 'Concerts i actuacions', /concert|recital|audici[oó]|actuaci|jam|ensemble|banda|coral|orquestra|solistes|intercanvi|trobada/i],
];
export function categoritza(titol) {
  const c = CATEGORIES.find(([, , re]) => re.test(titol));
  return c ? { categoria: c[0], categoriaNom: c[1] } : { categoria: 'altres', categoriaNom: 'Altres' };
}
export function cursDe(iso) {
  const [y, m] = iso.slice(0, 7).split('-').map(Number);
  const a = m >= 8 ? y : y - 1;
  return `${a}-${a + 1}`;
}

// --- Còpia local dels calendaris del Gwido (IndexedDB) ---
const DB = 'conservatori-manacor-calendaris';
function obre() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('copia');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function llegeix() {
  const db = await obre();
  return new Promise((res, rej) => {
    const r = db.transaction('copia').objectStore('copia').get('gwido');
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}
async function escriu(v) {
  const db = await obre();
  return new Promise((res, rej) => {
    const t = db.transaction('copia', 'readwrite');
    v ? t.objectStore('copia').put(v, 'gwido') : t.objectStore('copia').delete('gwido');
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
}
export const copiaLocal = { llegeix, esborra: () => escriu(null) };

export async function importaCopia(text) {
  const d = JSON.parse(text);
  if (d.font !== 'Gwido' || !Array.isArray(d.calendaris)) throw new Error('Aquest fitxer no és una còpia de calendaris del Gwido.');
  if (ambServidor) {
    if ((await perfil())?.rol !== 'admin') throw new Error('Només l\'equip directiu pot actualitzar els calendaris.');
    // Dies no lectius a la taula calendaris; cada esdeveniment a la taula esdeveniments, amb les seves etiquetes
    await calendarisServidor.puja({ ...d, calendaris: [] }, () => []);
    const evs = d.calendaris.flatMap(c => c.esdeveniments.map(e => {
      const et = etiquetesDe(String(c.id));
      return { ...e, id: `${c.id}-${e.id}`, cal: String(c.id), font: 'gwido', etiquetes: et, noms: Object.fromEntries(et.map(x => [x, NOMS_ETIQUETES_BASE[x]])) };
    }));
    d.resultat = await esdevenimentsServidor.pujaGwido(evs);
    await escriu(null); // la còpia ara és al servidor
  } else await escriu(d);
  return d;
}

// Al Gwido la seu de Manacor encara es diu «Seu central»
const llocNet = l => String(l || '').replace(/Seu central/g, 'Manacor');
const normalitzaEv = (e, cal) => {
  const c = cal === '2' || cal === '3' ? categoritza(e.titol) : { categoria: 'cal' + cal, categoriaNom: CALENDARIS[cal]?.nom || 'Calendari' };
  return { ...e, id: `${cal}-${e.id}`, cal, lloc: llocNet(e.lloc), descripcio: e.descripcio || '', fi: e.fi || e.inici, curs: cursDe(e.inici), ...c };
};

// --- Google Calendar ---
const GCAL = 'https://www.googleapis.com/calendar/v3';
export const google = {
  async calendaris() {
    const d = await api(`${GCAL}/users/me/calendarList?maxResults=250`);
    return d.items.filter(c => c.summary?.startsWith(PREFIX_GOOGLE));
  },
  async esdeveniments(calId) {
    const out = [];
    let page = '';
    do {
      const d = await api(`${GCAL}/calendars/${encodeURIComponent(calId)}/events?maxResults=2500&singleEvents=true${page ? '&pageToken=' + page : ''}`);
      out.push(...d.items);
      page = d.nextPageToken;
    } while (page);
    return out;
  },
  async crea(nom, descripcio) {
    return api(`${GCAL}/calendars`, { method: 'POST', body: JSON.stringify({ summary: PREFIX_GOOGLE + nom, description: descripcio, timeZone: 'Europe/Madrid' }) });
  },
  // Envia els esdeveniments (crea o actualitza segons l'identificador del Gwido)
  async envia(calId, evs, progres) {
    let fets = 0;
    const cua = [...evs];
    const treballador = async () => {
      while (cua.length) {
        const e = cua.shift();
        const cos = {
          iCalUID: `gwido-${e.id}@conservatorimanacor`, summary: e.titol, location: e.lloc || undefined, description: e.descripcio || undefined,
          start: e.totElDia ? { date: e.inici.slice(0, 10) } : { dateTime: e.inici.slice(0, 19), timeZone: 'Europe/Madrid' },
          end: e.totElDia ? { date: e.fi.slice(0, 10) } : { dateTime: e.fi.slice(0, 19), timeZone: 'Europe/Madrid' },
        };
        if (e.totElDia && cos.end.date <= cos.start.date) {
          const d = new Date(cos.start.date + 'T12:00:00');
          d.setDate(d.getDate() + 1);
          cos.end.date = d.toISOString().slice(0, 10);
        }
        try { await api(`${GCAL}/calendars/${encodeURIComponent(calId)}/events/import`, { method: 'POST', body: JSON.stringify(cos) }); }
        catch (err) { if (!/rate|quota/i.test(err.message)) throw err; cua.push(e); await new Promise(r => setTimeout(r, 1500)); continue; }
        progres?.(++fets, evs.length);
      }
    };
    await Promise.all(Array.from({ length: 4 }, treballador));
  },
  async permisos(calId) {
    const d = await api(`${GCAL}/calendars/${encodeURIComponent(calId)}/acl`);
    return d.items.filter(a => a.scope.type !== 'default');
  },
  async comparteix(calId, email, role) {
    return api(`${GCAL}/calendars/${encodeURIComponent(calId)}/acl?sendNotifications=true`, { method: 'POST', body: JSON.stringify({ role, scope: { type: email.includes('@') && !email.startsWith('@') ? 'user' : 'domain', value: email.replace(/^@/, '') } }) });
  },
  async retira(calId, ruleId) {
    return api(`${GCAL}/calendars/${encodeURIComponent(calId)}/acl/${encodeURIComponent(ruleId)}`, { method: 'DELETE' });
  },
};

// Converteix un esdeveniment de Google al format de l'aplicació
function deGoogle(g, cal, calNom) {
  const tot = !!g.start?.date;
  const inici = tot ? g.start.date : (g.start?.dateTime || '').slice(0, 19);
  const fi = tot ? g.end.date : (g.end?.dateTime || '').slice(0, 19);
  return { id: `${cal}-g${g.id}`, titol: g.summary || '(sense títol)', inici, fi, totElDia: tot, lloc: g.location || '', descripcio: g.description || '', cal, curs: cursDe(inici), categoria: 'cal' + cal, categoriaNom: calNom };
}

/* Carrega tots els calendaris disponibles per a aquesta persona.
 * Retorna { calendaris: [{clau, nom, color, origen, n, gcalId?}], esdeveniments, franges, categories, copia }
 */
export async function carregaTot({ ambGoogle = false } = {}) {
  const pub = await dades('esdeveniments');
  const copia = ambServidor ? await calendarisServidor.llegeix().catch(e => { console.warn('Calendaris:', e); return null; }) : await llegeix().catch(() => null);
  const cals = [];
  const evs = [];
  const vist = new Set();

  if (ambServidor) {
    // Esdeveniments del servidor: cadascú rep els que li toquen per les etiquetes
    const ll = await esdevenimentsServidor.llegeix().catch(e => { console.warn('Esdeveniments:', e); return []; });
    const per = {};
    for (const e of ll) (per[e.cal] ||= []).push({ ...e, lloc: llocNet(e.lloc), curs: cursDe(e.inici), ...(e.cal === '2' || e.cal === '3' ? categoritza(e.titol) : { categoria: 'cal' + e.cal, categoriaNom: CALENDARIS[e.cal]?.nom || 'Calendari' }) });
    for (const [id, l] of Object.entries(per)) {
      const meta = CALENDARIS[id] || { nom: 'Calendari', color: '#8b8d98' };
      evs.push(...l);
      cals.push({ clau: id, nom: meta.nom, color: meta.color, origen: 'servidor', n: l.length, sensible: meta.sensible });
      vist.add(id);
    }
  } else if (copia) {
    for (const c of copia.calendaris) {
      const meta = CALENDARIS[c.id] || { nom: c.nom, color: '#8b8d98' };
      const l = c.esdeveniments.map(e => normalitzaEv(e, String(c.id)));
      evs.push(...l);
      cals.push({ clau: String(c.id), nom: meta.nom, color: meta.color, origen: 'còpia del Gwido', n: l.length, sensible: meta.sensible });
      vist.add(String(c.id));
    }
  }
  if (!vist.has('2') && !(ambServidor && copia)) {
    const l = pub.esdeveniments.map(e => ({ ...e, id: `2-${e.id}`, cal: '2' }));
    evs.push(...l);
    cals.unshift({ clau: '2', nom: CALENDARIS[2].nom, color: CALENDARIS[2].color, origen: 'públic', n: l.length });
  }
  // Calendaris compartits a través de Google (per a qui no té la còpia local)
  if (ambGoogle && configurat() && connectat()) {
    try {
      for (const g of await google.calendaris()) {
        const nom = g.summary.slice(PREFIX_GOOGLE.length);
        const clau = Object.entries(CALENDARIS).find(([, m]) => m.nom === nom)?.[0] || 'g-' + g.id;
        const ja = cals.find(c => c.clau === clau);
        if (ja) { ja.gcalId = g.id; ja.rol = g.accessRole; continue; }
        const l = (await google.esdeveniments(g.id)).map(x => deGoogle(x, clau, nom));
        evs.push(...l);
        cals.push({ clau, nom, color: CALENDARIS[clau]?.color || g.backgroundColor, origen: 'Google', n: l.length, gcalId: g.id, rol: g.accessRole });
      }
    } catch (e) { console.warn('Google Calendar:', e); }
  }
  // Dies no lectius: els de la còpia (més complets) o els públics
  // El Gwido marca els diumenges com a franja sense títol: no són festius (hi pot haver concerts)
  let franges = pub.franges.filter(f => f.titol);
  if (copia?.franges?.length) {
    const per = {};
    for (const f of copia.franges) if (f.titol) (per[f.titol] ||= new Set()).add(f.dia);
    franges = [];
    for (const [titol, dies] of Object.entries(per)) {
      const ds = [...dies].sort();
      let ini = ds[0], prev = ds[0];
      for (const d of [...ds.slice(1), null]) {
        if (d && (new Date(d) - new Date(prev)) === 864e5) { prev = d; continue; }
        franges.push({ titol, inici: ini, fi: prev });
        if (d) ini = prev = d;
      }
    }
  }
  const ordre = Object.keys(CALENDARIS);
  cals.sort((a, b) => (ordre.indexOf(a.clau) + 1 || 99) - (ordre.indexOf(b.clau) + 1 || 99));
  evs.sort((a, b) => a.inici.localeCompare(b.inici));
  return { calendaris: cals, esdeveniments: evs, franges, categories: pub.categories, copia, actualitzat: copia?.exportat || pub.actualitzat };
}

export const cerca = (e, q) => !q || normalitza(e.titol + ' ' + e.lloc + ' ' + e.descripcio).includes(q);

// Marcador (bookmarklet) que copia tots els calendaris del Gwido en un fitxer
export function codiMarcador() {
  const f = `(async()=>{if(!/gwido\\.cat$/.test(location.hostname)){alert('Obriu aquest marcador amb el Gwido obert i la sessió iniciada.');return}
const q=d=>{if(!d)return'';try{return JSON.parse(d).ops.map(o=>typeof o.insert==='string'?o.insert:'').join('').trim()}catch(e){return d}};
const h=await(await fetch('/calendari/index')).text();const doc=new DOMParser().parseFromString(h,'text/html');
const ids=[...doc.querySelectorAll('select[name="calendars[]"] option')].map(o=>[o.value,o.textContent.trim()]).filter(x=>!/^v_/.test(x[0]));if(!ids.length){alert('No he trobat els calendaris del Gwido. Comprovau que teniu la sessió iniciada.');return}
const a=new Date().getFullYear(),ini=(a-7)+'-09-01',fi=(a+2)+'-08-31',cal=[];
for(const[id,nom]of ids){const j=await(await fetch('/calendari/events?calendars%5B%5D='+id+'&start='+ini+'&end='+fi)).json();cal.push({id,nom,esdeveniments:j.map(e=>({id:e.id,titol:e.title,inici:e.start,fi:e.end||e.start,totElDia:!!e.allDay,lloc:e.location||'',descripcio:q(e.description)}))})}
const ho=await(await fetch('/calendari/holidays?'+ids.map(x=>'calendars%5B%5D='+x[0]).join('&')+'&start='+ini+'&end='+fi)).json();
const b=new Blob([JSON.stringify({font:'Gwido',exportat:new Date().toISOString(),calendaris:cal,franges:ho.map(x=>({titol:x.title,dia:x.start.slice(0,10)}))})],{type:'application/json'});
const l=document.createElement('a');l.href=URL.createObjectURL(b);l.download='gwido-calendaris.json';document.body.append(l);l.click();
alert('Copiats '+cal.length+' calendaris ('+cal.reduce((s,c)=>s+c.esdeveniments.length,0)+' esdeveniments). Ara importau el fitxer a l\\'aplicació.')})()`;
  return 'javascript:' + encodeURIComponent(f.replace(/\n/g, ''));
}
