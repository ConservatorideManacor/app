import { SERVIDOR, LLIBRERIA } from './config.js';
import { normalitza, urlBase } from './util.js';

/* Connexió amb el servidor (Supabase)
 * ---------------------------------------------------------------
 * Entrada amb nom d'usuari i contrasenya (o amb un codi per correu), qui és cadascú
 * (taula «acces») i lectura/escriptura dels horaris i de l'assistència. Els permisos els
 * aplica el servidor (supabase/esquema.sql): aquí només es demana i es desa.
 * Sense configurar (js/config.js buit) no es carrega res i l'app funciona en local.
 */
export const ambServidor = !!(SERVIDOR.url && SERVIDOR.clau);

/* Noms d'usuari: el servidor només coneix correus. L'usuari és la part del davant del correu
 * del centre: «jgarcia» és jgarcia@conservatoridemanacor.es. Qui no en té pot entrar
 * amb un correu sencer (p. ex. el d'una família). */
export const DOMINI_USUARIS = 'conservatoridemanacor.es';
export const aCorreu = u => { u = String(u || '').trim().toLowerCase(); return !u || u.includes('@') ? u : `${u}@${DOMINI_USUARIS}`; };
export const mostraUsuari = e => String(e || '').endsWith('@' + DOMINI_USUARIS) ? e.slice(0, -DOMINI_USUARIS.length - 1) : e;
export const esNomUsuari = e => String(e || '').endsWith('@' + DOMINI_USUARIS);

/* ---------- Tutories ----------
 * Entrevistes i reunions del tutor (taula «entrevistes») i contactes de les famílies dels tutorats
 * (funció «contactes_tutorats»). Tornen null si encara no s'han creat al servidor (vegeu supabase/esquema.sql). */
const noExisteix = e => /PGRST20[25]|42P01|42883/.test(e?.code || '') || /schema cache|does not exist|Could not find/i.test(e?.message || '');
export const tutoriesServidor = {
  async entrevistes() {
    const c = await sb();
    const { data, error } = await c.from('entrevistes').select('id, alumne_id, prof_id, data, dades, creador').order('data', { ascending: false });
    if (error) { if (noExisteix(error)) return null; throw new Error(error.message); }
    return data.map(f => ({ ...f.dades, id: f.id, alumneId: f.alumne_id, profId: f.prof_id, data: f.data, creador: f.creador }));
  },
  async desaEntrevista(x) {
    const c = await sb();
    const { id, alumneId, profId, data, creador, ...dades } = x;
    const fila = { alumne_id: alumneId, prof_id: profId || null, data, dades };
    comprova(await (id ? c.from('entrevistes').update(fila).eq('id', id) : c.from('entrevistes').insert(fila)));
  },
  async esborraEntrevista(id) { const c = await sb(); comprova(await c.from('entrevistes').delete().eq('id', id)); },
  async contactes() {
    const c = await sb();
    const { data, error } = await c.rpc('contactes_tutorats');
    if (error) { if (noExisteix(error)) return null; throw new Error(error.message); }
    return data;
  },
};

let clientP = null;
function sb() {
  return clientP ||= import(LLIBRERIA).then(({ createClient }) => {
    const c = createClient(SERVIDOR.url, SERVIDOR.clau, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    c.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') perfilP = null; });
    return c;
  });
}
const comprova = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
// Les consultes tornen com a molt 1000 files: es demanen per pàgines
async function totes(consulta) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const d = comprova(await consulta().range(i, i + 999));
    out.push(...d);
    if (d.length < 1000) return out;
  }
}
async function perTrossos(llista, n, fn) { for (let i = 0; i < llista.length; i += n) await fn(llista.slice(i, i + n)); }

// ---------- Entrada ----------
let perfilP = null;
/* Perfil de qui ha entrat: null (no ha entrat) o { email, usuari, nom, rol, profId, alumneIds, canvia }.
 * canvia: ha entrat amb una contrasenya provisional i n'ha de posar una de seva.
 * rol és null si el correu no és a la taula d'accés.
 * root: rol 'admin' que, a més, decideix qui és de l'equip directiu (sempre false si el servidor encara no en té). */
export function perfil() {
  if (!ambServidor) return Promise.resolve(null);
  return perfilP ||= (async () => {
    const c = await sb();
    const { data: { session } } = await c.auth.getSession(); // primer: bescanvia el ?code= d'un enllaç per correu
    // Neteja ?code= de l'adreça
    if (/[?&](code|error_description)=/.test(location.search)) {
      const err = new URLSearchParams(location.search).get('error_description');
      history.replaceState(null, '', location.pathname + (location.hash || '#/'));
      if (err && !session) throw new Error(err);
    }
    if (!session) return null;
    const [f] = comprova(await c.rpc('qui_som'));
    return {
      email: session.user.email, usuari: mostraUsuari(session.user.email), nom: f?.nom || mostraUsuari(session.user.email), rol: f?.rol || null,
      profId: f?.prof_id || '', alumneIds: f?.alumne_ids || [], root: !!f?.root, canvia: !!session.user.user_metadata?.canvia,
    };
  })().catch(e => { perfilP = null; throw e; });
}
export async function demanaCodi(email) {
  const c = await sb();
  comprova(await c.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: urlBase() } }));
}
export async function verificaCodi(email, codi) {
  const c = await sb();
  comprova(await c.auth.verifyOtp({ email: email.trim().toLowerCase(), token: codi.trim(), type: 'email' }));
  perfilP = null;
}
export async function entraAmbContrasenya(usuari, contrasenya) {
  const c = await sb();
  comprova(await c.auth.signInWithPassword({ email: aCorreu(usuari), password: contrasenya }));
  perfilP = null;
}
export async function canviaContrasenya(nova) {
  const c = await sb();
  comprova(await c.auth.updateUser({ password: nova, data: { canvia: false } }));
  perfilP = null;
}
export async function surt() {
  const c = await sb();
  await c.auth.signOut();
  perfilP = null;
}

// ---------- Accés (gestió d'usuaris, només admins) ----------
export const acces = {
  async tots() { const c = await sb(); return totes(() => c.from('acces').select('*').order('nom')); },
  async desa(f) {
    const c = await sb();
    comprova(await c.from('acces').upsert({ ...f, email: f.email.trim().toLowerCase(), actualitzat: new Date().toISOString() }));
  },
  async esborra(email) { const c = await sb(); comprova(await c.from('acces').delete().eq('email', email)); },
};
/* Comptes d'entrada (funció «usuaris» del servidor, només equip directiu).
 * alta: crea el compte o hi posa una contrasenya provisional nova. baixa: l'esborra. */
async function funcio(cos) {
  const c = await sb();
  const { data, error } = await c.functions.invoke('usuaris', { body: cos });
  if (error) {
    let m = error.message;
    try { m = (await error.context.json()).error || m; } catch { /* sense cos */ }
    throw new Error(m);
  }
  return data;
}
// ---------- Directori ----------
// Fitxes amb dades personals: només l'equip directiu (taula «fitxes»)
const CLAU_APP = 'professor-app:';
export const fitxes = {
  // Sense les files «professor-app:…» (professorat afegit o completat a l'app: vegeu professoratServidor)
  async totes() { const c = await sb(); return (await totes(() => c.from('fitxes').select('*').order('clau'))).filter(f => !f.clau.startsWith(CLAU_APP)); },
  // Només el número i el nom de cada alumne
  async nomsAlumnat() { const c = await sb(); return (await totes(() => c.from('fitxes').select('clau, nom').like('clau', 'alumne:%').order('clau'))).map(f => ({ id: f.clau.slice(7), nom: f.nom })); },
  async una(clau) { const c = await sb(); return comprova(await c.from('fitxes').select('*').eq('clau', clau).maybeSingle()); },
  async substitueix(files, progres) {
    const c = await sb();
    comprova(await c.from('fitxes').delete().not('clau', 'like', CLAU_APP + '%')); // el professorat de l'app no ve del Gwido: es respecta
    const ara = new Date().toISOString();
    let n = 0;
    await perTrossos(files, 200, async t => {
      comprova(await c.from('fitxes').insert(t.map(f => ({ ...f, actualitzat: ara }))));
      progres?.(n += t.length, files.length);
    });
  },
};
/* Professorat afegit o completat a l'app (js/professorat.js): files de «fitxes» amb la clau
 * «professor-app:<id>». Només les pot llegir i canviar l'equip directiu. */
export const professoratServidor = {
  async tots() { const c = await sb(); return (await totes(() => c.from('fitxes').select('clau, dades').like('clau', CLAU_APP + '%').order('clau'))).map(f => f.dades); },
  async desa(f) {
    const c = await sb();
    comprova(await c.from('fitxes').upsert({ clau: CLAU_APP + f.id, tipus: 'professor', nom: [f.nom, f.llinatges].filter(Boolean).join(' '), dades: f, actualitzat: new Date().toISOString() }));
  },
  async esborra(id) { const c = await sb(); comprova(await c.from('fitxes').delete().eq('clau', CLAU_APP + id)); },
};
// Nom i correu del centre del professorat: per a tothom qui té accés
/* ---------- Pagaments ----------
 * Quotes, dades bancàries, remeses i rebuts (taula «pagaments», només l'equip directiu; js/pagaments.js). */
export const pagamentsServidor = {
  async totes() { const c = await sb(); return totes(() => c.from('pagaments').select('clau, tipus, alumne_id, dades').order('clau')); },
  async desa(files) { const c = await sb(); await perTrossos(files, 500, async t => comprova(await c.from('pagaments').upsert(t))); },
  async esborra(claus) { const c = await sb(); await perTrossos(claus, 200, async t => comprova(await c.from('pagaments').delete().in('clau', t))); },
};

export async function directoriProfessorat() { const c = await sb(); return comprova(await c.rpc('directori_professorat')) || []; }

export const comptes = {
  alta: (email, contrasenya) => funcio({ accio: 'alta', email: aCorreu(email), contrasenya: contrasenya || undefined }),
  baixa: email => funcio({ accio: 'baixa', email: aCorreu(email) }),
};

// ---------- Horaris ----------
const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');

/* Parteix la còpia del Gwido: la de cada professor (els seus grups, amb l'alumnat, i les seves
 * sessions no lectives i les dels seus equips) i la de cada alumne (només els seus grups i,
 * de cada grup, només ell mateix). També torna qui fa classe a cada grup i qui hi és. */
export function partsDeCopia(d) {
  // Els correus del professorat només van a la còpia sencera (equip directiu)
  const base = { font: d.font, copiat: d.copiat, curs: d.curs, espais: d.espais, professors: d.professors.map(({ id, nom }) => ({ id, nom })) };
  const nomDe = Object.fromEntries(d.professors.map(p => [p.id, normalitza(natural(p.nom))]));
  const ids = new Set([...d.professors.map(p => p.id),
    ...d.grups.flatMap(g => g.sessions.filter(s => s.profTipus !== 'equip').map(s => s.profId)),
    ...(d.noLectives || []).filter(n => n.tipus === 'equip' && !d.equips.some(e => e.id === n.id)).map(n => n.id)]);
  const parts = [], assignacions = [], matricules = [];
  for (const id of ids) {
    if (!id) continue;
    const eq = new Set(d.equips.filter(e => nomDe[id] && (e.membres || '').split(',').some(m => normalitza(m.trim()) === nomDe[id])).map(e => e.id));
    const grups = d.grups.filter(g => g.sessions.some(s => s.profTipus === 'equip' ? eq.has(s.profId) : s.profId === id));
    const noLectives = (d.noLectives || []).filter(n => n.id === id || eq.has(n.id));
    if (!grups.length && !noLectives.length) continue;
    parts.push({ clau: 'prof:' + id, dades: { ...base, equips: d.equips.filter(e => eq.has(e.id)), grups, noLectives } });
    for (const g of grups) assignacions.push({ prof_id: id, grup_id: g.id });
  }
  const perAlumne = new Map();
  for (const g of d.grups) for (const m of g.membres || []) {
    if (!perAlumne.has(m.id)) perAlumne.set(m.id, []);
    perAlumne.get(m.id).push({ ...g, alumnes: 1, membres: [m] });
    matricules.push({ alumne_id: m.id, grup_id: g.id });
  }
  for (const [id, grups] of perAlumne) parts.push({ clau: 'alumne:' + id, dades: { ...base, equips: [], grups, noLectives: [] } });
  return { parts, assignacions, matricules };
}
// Ajunta parts (un tutor amb més d'un fill)
function ajuntaParts(ll) {
  if (ll.length < 2) return ll[0] || null;
  const uneix = (k, clau = x => x.id) => [...new Map(ll.flatMap(p => p[k] || []).map(x => [clau(x), x])).values()];
  const grups = new Map();
  for (const g of ll.flatMap(p => p.grups)) {
    const j = grups.get(g.id);
    grups.set(g.id, j ? { ...j, membres: [...j.membres, ...g.membres.filter(m => !j.membres.some(x => x.id === m.id))] } : g);
  }
  return { ...ll[0], espais: uneix('espais'), professors: uneix('professors'), equips: uneix('equips'), grups: [...grups.values()], noLectives: uneix('noLectives', n => n.id + n.tipus) };
}

let versioTot = ''; // de quan és la còpia sencera que té carregada l'equip directiu
export const horarisServidor = {
  async llegeix() {
    const p = await perfil();
    if (!p?.rol) return null;
    const c = await sb();
    if (p.rol === 'admin') {
      const f = comprova(await c.from('horaris').select('dades, actualitzat').eq('clau', 'tot').maybeSingle());
      versioTot = f?.actualitzat || '';
      return f?.dades || null;
    }
    return ajuntaParts((await totes(() => c.from('horaris').select('dades').order('clau'))).map(f => f.dades));
  },
  // Només admins: puja la còpia sencera i la part de cadascú
  async puja(d, progres = () => {}) {
    const c = await sb();
    const { parts, assignacions, matricules } = partsDeCopia(d);
    const ara = new Date().toISOString();
    progres('Còpia sencera…');
    comprova(await c.from('horaris').upsert({ clau: 'tot', dades: d, actualitzat: ara }));
    comprova(await c.from('horaris').delete().neq('clau', 'tot'));
    await perTrossos(parts, 40, async t => {
      progres(`Horari de cada persona… ${Math.min(parts.length, parts.indexOf(t[0]) + t.length)}/${parts.length}`);
      comprova(await c.from('horaris').insert(t.map(x => ({ ...x, actualitzat: ara }))));
    });
    progres('Grups i alumnat…');
    comprova(await c.from('assignacions').delete().neq('grup_id', ''));
    comprova(await c.from('matricules').delete().neq('grup_id', ''));
    await perTrossos(assignacions, 1000, async t => comprova(await c.from('assignacions').insert(t)));
    await perTrossos(matricules, 1000, async t => comprova(await c.from('matricules').insert(t)));
    return { persones: parts.length };
  },
  /* Només admins: un canvi en un grup. Es toquen només les parts i els permisos que canvien, i així ningú no es queda
   * sense horari mentrestant. La còpia sencera va al final: si es talla a mitges, tornar a desar ho acaba. */
  async canvia(abans, d, progres = () => {}) {
    const c = await sb(), A = partsDeCopia(abans), D = partsDeCopia(d), ara = new Date().toISOString();
    const hiSon = new Set((await totes(() => c.from('horaris').select('clau').order('clau'))).map(f => f.clau));
    if (A.parts.some(p => !hiSon.has(p.clau))) return this.puja(d, progres); // n'hi falta alguna: es reparteix tot de nou
    const vella = new Map(A.parts.map(p => [p.clau, JSON.stringify(p.dades)])), nova = new Set(D.parts.map(p => p.clau));
    const posa = D.parts.filter(p => vella.get(p.clau) !== JSON.stringify(p.dades)), treu = A.parts.filter(p => !nova.has(p.clau));
    progres('Desant…');
    // Les parts que duien el nom d'un substitut s'han de tornar a fer (vegeu substitucionsServidor)
    const P = comprova(await c.from('horaris').select('dades').eq('clau', 'publicat').maybeSingle())?.dades;
    const tocades = [...posa, ...treu].filter(p => P?.parts?.[p.clau]);
    if (tocades.length) comprova(await c.from('horaris').upsert({ clau: 'publicat', dades: { ...P, parts: { ...P.parts, ...Object.fromEntries(tocades.map(p => [p.clau, ''])) } }, actualitzat: ara }));
    // Primer es treu l'accés de qui ja no hi és; després es dona a qui hi entra
    const clau = (x, k) => `${x[k]}|${x.grup_id}`;
    for (const [taula, k, a, b] of [['assignacions', 'prof_id', A.assignacions, D.assignacions], ['matricules', 'alumne_id', A.matricules, D.matricules]]) {
      const ja = new Set(a.map(x => clau(x, k))), queden = new Set(b.map(x => clau(x, k))), noves = b.filter(x => !ja.has(clau(x, k)));
      for (const x of a.filter(x => !queden.has(clau(x, k)))) comprova(await c.from(taula).delete().eq(k, x[k]).eq('grup_id', x.grup_id));
      if (noves.length) comprova(await c.from(taula).upsert(noves));
    }
    for (const p of treu) comprova(await c.from('horaris').delete().eq('clau', p.clau));
    await perTrossos(posa, 40, async t => comprova(await c.from('horaris').upsert(t.map(x => ({ ...x, actualitzat: ara })))));
    comprova(await c.from('horaris').upsert({ clau: 'tot', dades: d, actualitzat: ara }));
  },
  async esborra() {
    const c = await sb();
    comprova(await c.from('horaris').delete().neq('clau', ''));
  },
};

/* ---------- Substitucions ----------
 * El bloc «Substitucions» d'esquema.sql dona a qui substitueix els grups i les llistes del titular. Si encara no
 * s'ha executat, les funcions no hi són (null) i l'app funciona com sempre. */
async function siHiEs(nom) {
  const c = await sb(), { data, error } = await c.rpc(nom);
  if (error) { if (noExisteix(error)) return null; throw new Error(error.message); }
  return data || [];
}
export const substitucionsServidor = {
  // A qui substitueix qui ha entrat: [{ substitut, titular, nom, especialitats, creat }]
  meves: () => siHiEs('les_meves_substitucions'),
  // Tutor dels alumnes que pot veure qui ha entrat: { alumne: { id, nom } }
  async tutors() {
    const l = await siHiEs('tutors_visibles');
    return l && Object.fromEntries(l.map(t => [t.alumne_id, { id: t.prof_id, nom: natural(t.nom) }]));
  },
  /* La part de cadascú, amb el nom de qui fa les classes ara (js/professorat.js, publicaNoms). La fila «publicat»
   * de «horaris», que només llegeix l'equip directiu, diu quines parts no són com les reparteix el Gwido. */
  async publicat() {
    const c = await sb();
    return comprova(await c.from('horaris').select('dades').eq('clau', 'publicat').maybeSingle())?.dades || null;
  },
  async publica(files, abans, despres) {
    const c = await sb(), ara = new Date().toISOString();
    // Si mentrestant algú ha tornat a copiar els horaris, aquestes parts ja són velles: ho farà la pròxima càrrega
    const f = comprova(await c.from('horaris').select('actualitzat').eq('clau', 'tot').maybeSingle());
    if ((f?.actualitzat || '') !== versioTot) return false;
    const marca = dades => c.from('horaris').upsert({ clau: 'publicat', dades, actualitzat: ara });
    // Primer s'apunta què es tocarà: si es talla a mitges, la pròxima vegada es torna a fer
    if (files.length) comprova(await marca({ ...despres, parts: { ...abans, ...Object.fromEntries(files.map(x => [x.clau, ''])) } }));
    await perTrossos(files, 40, async t => comprova(await c.from('horaris').upsert(t.map(x => ({ ...x, actualitzat: ara })))));
    comprova(await marca(despres));
    return true;
  },
};

// ---------- Assistència ----------
// ---------- Calendaris del Gwido ----------
// Cadascú rep només els calendaris que el seu rol pot veure (ho decideix el servidor)
export const calendarisServidor = {
  async llegeix() {
    if (!(await perfil())?.rol) return null;
    const c = await sb();
    const files = comprova(await c.from('calendaris').select('clau, nom, dades, actualitzat'));
    if (!files?.length) return null;
    const fr = files.find(f => f.clau === 'franges');
    const cals = files.filter(f => f.clau !== 'franges');
    return { font: 'Gwido', exportat: fr?.dades?.exportat || cals[0]?.actualitzat, franges: fr?.dades?.franges || [],
      calendaris: cals.map(f => ({ id: f.clau, nom: f.nom, esdeveniments: f.dades.esdeveniments || [] })) };
  },
  // Només admins. rolsDe(id) → ['admin', 'professor'…]
  async puja(d, rolsDe) {
    const c = await sb();
    const ara = new Date().toISOString();
    const files = d.calendaris.map(x => ({ clau: String(x.id), nom: x.nom, rols: rolsDe(String(x.id)), dades: { esdeveniments: x.esdeveniments }, actualitzat: ara }));
    files.push({ clau: 'franges', nom: 'Dies no lectius', rols: ['admin', 'professor', 'alumne'], dades: { franges: d.franges || [], exportat: d.exportat }, actualitzat: ara });
    for (const f of files) comprova(await c.from('calendaris').upsert(f));
  },
};

// ---------- Esdeveniments del calendari ----------
const filaEv = e => ({ id: String(e.id), cal: String(e.cal), titol: e.titol || '', inici: e.inici, fi: e.fi || e.inici, tot_el_dia: !!e.totElDia,
  lloc: e.lloc || '', descripcio: e.descripcio || '', etiquetes: e.etiquetes || [], noms: e.noms || {}, font: e.font || 'app',
  editat: !!e.editat, creador: e.creador || '' });
const deFilaEv = f => ({ id: f.id, cal: f.cal, titol: f.titol, inici: f.inici, fi: f.fi, totElDia: f.tot_el_dia, lloc: f.lloc, descripcio: f.descripcio,
  etiquetes: f.etiquetes || [], noms: f.noms || {}, font: f.font, editat: f.editat, creador: f.creador });
export const esdevenimentsServidor = {
  // Només els que pot veure qui ha entrat (ho decideix el servidor)
  async llegeix() {
    if (!(await perfil())?.rol) return [];
    const c = await sb();
    return (await totes(() => c.from('esdeveniments').select('*').order('id'))).map(deFilaEv);
  },
  async desa(e) {
    const c = await sb();
    comprova(await c.from('esdeveniments').upsert({ ...filaEv(e), actualitzat: new Date().toISOString() }));
  },
  async esborra(id) {
    const c = await sb();
    comprova(await c.from('esdeveniments').delete().eq('id', id));
  },
  // Només admins: copia del Gwido. No toca els que s'han editat a l'app.
  async pujaGwido(evs, progres = () => {}) {
    const c = await sb();
    const editats = new Set((await totes(() => c.from('esdeveniments').select('id, editat').eq('editat', true).order('id'))).map(f => f.id));
    const nous = evs.filter(e => !editats.has(String(e.id)));
    const ara = new Date().toISOString();
    await perTrossos(nous, 500, async t => {
      progres(`${Math.min(nous.length, nous.indexOf(t[0]) + t.length)}/${nous.length}`);
      comprova(await c.from('esdeveniments').upsert(t.map(e => ({ ...filaEv(e), actualitzat: ara }))));
    });
    return { copiats: nous.length, respectats: editats.size };
  },
};

export const assistenciaServidor = {
  async carrega() {
    const p = await perfil();
    if (!p?.rol) return { controls: [], previstes: [] };
    const c = await sb();
    const controls = p.rol === 'alumne'
      ? await totes(() => c.rpc('la_meva_assistencia'))
      // Les files de l'avaluació (js/notes.js) són a la mateixa taula, però no són llistes
      : (await totes(() => c.from('controls').select('dades').not('clau', 'like', 'av|%').not('clau', 'like', 'inf|%').not('clau', 'like', 'acta|%').order('clau'))).map(f => f.dades);
    const previstes = (await totes(() => c.from('previstes').select('id, dades').order('id'))).map(f => ({ ...f.dades, id: f.id }));
    return { controls, previstes };
  },
  async desaControl(x) {
    const c = await sb();
    comprova(await c.from('controls').upsert({ clau: x.clau, data: x.data, sessions: x.sessions, grups: x.grups, prof_id: x.profId || null, dades: x, desat: x.desat }));
  },
  async esborraControl(clau) { const c = await sb(); comprova(await c.from('controls').delete().eq('clau', clau)); },
  async desaPrevista(x) {
    const c = await sb();
    const { id, ...dades } = x;
    const fila = { alumne_id: dades.alumneId, des: dades.des, fins: dades.fins || null, dades };
    comprova(await (id ? c.from('previstes').update(fila).eq('id', id) : c.from('previstes').insert(fila)));
  },
  async esborraPrevista(id) { const c = await sb(); comprova(await c.from('previstes').delete().eq('id', id)); },
};

/* ---------- Avaluació (js/notes.js) ----------
 * Notes, informes i actes, a la taula «controls» amb claus que comencen per av|, inf| i acta|. */
export const avaluacioServidor = {
  // Només el resum de cada fila (el contingut sencer pesa molt)
  async resums(prefix) {
    const c = await sb();
    return totes(() => c.from('controls').select('clau, grups, nivells:dades->nivells, resum:dades->resum, cap:dades->cap').like('clau', prefix + '%').order('clau'));
  },
  async llegeix(prefix) {
    const c = await sb();
    return (await totes(() => c.from('controls').select('dades').like('clau', prefix + '%').order('clau'))).map(f => f.dades);
  },
  async un(clau) { const c = await sb(); return comprova(await c.from('controls').select('dades').eq('clau', clau).maybeSingle())?.dades || null; },
  async desa(files) {
    const c = await sb();
    await perTrossos(files, 40, async t => { comprova(await c.from('controls').upsert(t.map(x => ({ clau: x.clau, data: x.data, sessions: [], grups: x.grups, prof_id: null, dades: x, desat: x.desat })))); });
  },
  async esborra(claus) { const c = await sb(); await perTrossos(claus, 100, async t => { comprova(await c.from('controls').delete().in('clau', t)); }); },
  // Els informes visibles de qui ha entrat (alumne o família)
  async meus() { const c = await sb(); return (await totes(() => c.rpc('la_meva_assistencia'))).filter(d => d.tipus === 'informe'); },
  /* Quan una família obre un informe queda apuntat a «previstes», l'única taula on pot escriure.
   * El dia és del 2000: no pot sortir mai com un avís d'absència. */
  async consulta(alumneId, informe) {
    const c = await sb(), dades = { tipus: 'consulta', alumneId, informe, des: '2000-01-01', fins: '2000-01-01', quan: new Date().toISOString() };
    comprova(await c.from('previstes').insert({ alumne_id: alumneId, des: dades.des, fins: dades.fins, dades }));
  },
  async consultes() { const c = await sb(); return (await totes(() => c.from('previstes').select('id, dades').eq('des', '2000-01-01').order('id'))).map(f => f.dades).filter(d => d.tipus === 'consulta'); },
};

/* ---------- Preinscripció (js/preinscripcio.js) ----------
 * Qui continua el curs que ve. Va a «previstes» perquè les famílies ja hi poden escriure, i només pels seus alumnes.
 * El dia és del 2000: no pot sortir mai com un avís d'absència. Per ordre: la darrera resposta és la que val. */
export const continuitatServidor = {
  async tots() { const c = await sb(); return (await totes(() => c.from('previstes').select('id, dades').eq('des', '2000-01-02').order('id'))).map(f => f.dades).filter(d => d.tipus === 'continuitat'); },
  async desa(x) {
    const c = await sb(), dades = { ...x, tipus: 'continuitat', des: '2000-01-02', fins: '2000-01-02' };
    comprova(await c.from('previstes').insert({ alumne_id: x.alumneId, des: dades.des, fins: dades.fins, dades }));
  },
};

/* Sol·licituds de gent nova (js/preinscripcionova.js). alumne_id és «sol:<id>», que no és cap alumne: els permisos de
 * «previstes» fan que només les pugui llegir i escriure l'equip directiu. La darrera fila de cada una és la que val. */
export const sollicitudsServidor = {
  async tots() { const c = await sb(); return (await totes(() => c.from('previstes').select('id, dades').eq('des', '2000-01-03').order('id'))).map(f => f.dades.sol).filter(Boolean); },
  async desa(x) {
    const c = await sb(), dades = { tipus: 'sollicitud', alumneId: 'sol:' + x.id, des: '2000-01-03', fins: '2000-01-03', sol: x };
    comprova(await c.from('previstes').insert({ alumne_id: dades.alumneId, des: dades.des, fins: dades.fins, dades }));
  },
  async esborra(id) { const c = await sb(); comprova(await c.from('previstes').delete().eq('alumne_id', 'sol:' + id)); },
};

/* ---------- Configuració del centre ----------
 * Taula «configuracio»: una fila per a cada bloc (centre, opcions, ensenyaments, grups, especialitats)
 * amb el JSON sencer. Tothom qui ha entrat la llegeix; només l'equip directiu la canvia.
 * totes() torna null si la taula encara no existeix (vegeu supabase/esquema.sql). */
const taulaNoExisteix = e => /PGRST205|42P01/.test(e?.code || '') || /configuracio.*(schema cache|does not exist)|does not exist.*configuracio/i.test(e?.message || '');
export const configServidor = {
  async totes() {
    const c = await sb();
    const { data, error } = await c.from('configuracio').select('clau, dades, actualitzat, per');
    if (error) { if (taulaNoExisteix(error)) return null; throw new Error(error.message); }
    return data;
  },
  async desa(clau, dades) { const c = await sb(); comprova(await c.from('configuracio').upsert({ clau, dades, actualitzat: new Date().toISOString(), per: (await perfil())?.email || null })); },
  async esborra(clau) { const c = await sb(); comprova(await c.from('configuracio').delete().eq('clau', clau)); },
};

/* Exprofessors (js/professorat.js): la data i les dades són a «fitxes», només per a l'equip directiu. Aquí, a la
 * fila «exprofessors» de «configuracio», només hi ha els identificadors que no han de sortir als altres. */
export const exprofessorsServidor = {
  async llegeix() {
    const c = await sb();
    const { data, error } = await c.from('configuracio').select('dades').eq('clau', 'exprofessors').maybeSingle();
    if (error) { if (taulaNoExisteix(error)) return []; throw new Error(error.message); }
    return data?.dades?.ids || [];
  },
  desa: ids => configServidor.desa('exprofessors', { ids }),
};

/* ---------- Alumnat i matrícula ----------
 * Taula «alumnat»: una fila per alumne (id) amb la fitxa sencera (dades). Només l'equip directiu.
 * tots() torna null si la taula encara no existeix (vegeu supabase/esquema.sql). */
export const alumnatServidor = {
  async tots() {
    const c = await sb(), out = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await c.from('alumnat').select('dades').range(i, i + 999);
      if (error) { if (/PGRST205|42P01/.test(error.code || '') || /alumnat.*(schema cache|does not exist)/i.test(error.message || '')) return null; throw new Error(error.message); }
      out.push(...data.map(x => x.dades));
      if (data.length < 1000) return out;
    }
  },
  async desaMolts(llista) {
    if (!llista.length) return;
    const c = await sb(), per = (await perfil())?.email || null, ara = new Date().toISOString();
    for (let i = 0; i < llista.length; i += 500)
      comprova(await c.from('alumnat').upsert(llista.slice(i, i + 500).map(a => ({ id: a.id, dades: a, actualitzat: ara, per }))));
  },
  async esborra(id) { const c = await sb(); comprova(await c.from('alumnat').delete().eq('id', id)); },
  async buida() { const c = await sb(); comprova(await c.from('alumnat').delete().neq('id', '')); },
};
