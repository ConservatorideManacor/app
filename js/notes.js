import { dades, normalitza, isoDia } from './util.js';
import { ambServidor, avaluacioServidor } from './servidor.js';

/* Avaluació: càlculs i on es desa
 * ---------------------------------------------------------------
 * Com al Gwido: cada assignatura (i curs) té un model d'avaluació amb apartats (Treball diari, Audició…) i
 * blocs (Ritme, Entonació…) que es valoren amb una escala. Els models, les escales, els textos de les
 * rúbriques i quina assignatura fa servir cada model són a data/avaluacio.json i es canvien a l'app.
 *
 * Al servidor es guarda tot a la taula «controls», que ja té els permisos que calen:
 *   av|<període>|<grup>     notes que posa el professorat d'un grup. Les veuen l'equip directiu i el
 *                           professorat del grup. Mai no porta la clau «alumnes»: així no arriba a les famílies.
 *   inf|<període>|<alumne>  informe d'un alumne, amb tot escrit a dins. Si és visible, el contingut va dins
 *                           «alumnes» i la família el pot llegir; si no, dins «ocult» i no li arriba res.
 *   acta|<període>|<id>     acta d'avaluació. Només l'equip directiu (no porta cap grup).
 */

// ---------- Períodes ----------
export const idPeriode = p => p.id || normalitza(`${p.curs} ${p.nom}`).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const periodesDe = centre => (centre.periodesAvaluacio || []).filter(p => p.nom && p.inici && p.fi)
  .map(p => ({ ...p, id: idPeriode(p) })).sort((a, b) => a.inici.localeCompare(b.inici));
const mesDies = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return isoDia(new Date(y, m - 1, d + (n || 0))); };
export const fiComentaris = p => mesDies(p.fi, +p.diesComentaris || 0);
export const obert = (p, avui = isoDia(new Date())) => p.inici <= avui && avui <= p.fi;
export const obertComentaris = (p, avui = isoDia(new Date())) => p.inici <= avui && avui <= fiComentaris(p);
// El que toca mirar ara: l'obert; si no n'hi ha cap, el darrer que ha començat; si no, el primer que ve
export const periodeActual = (P, avui = isoDia(new Date())) => P.find(p => obert(p, avui)) || P.filter(p => p.inici <= avui).pop() || P[0] || null;

// ---------- Models i escales ----------
export async function carregaConfig() {
  const d = await dades('avaluacio');
  const C = { ...d, model: new Map(d.models.map(m => [m.id, m])), escala: new Map(d.escales.map(e => [e.id, e])), assig: new Map(d.assignatures.map(a => [normalitza(a.nom), a])) };
  return C;
}
export const assignaturaDe = (C, nom) => C.assig.get(normalitza(String(nom || '').trim().replace(/\s+/g, ' '))) || null;
export const nivellsDe = a => (a?.n ? Object.keys(a.n).sort((x, y) => x - y) : []);
// Modalitats: un alumne de «música a mida» o amb l'assignatura pendent que va amb el grup de tothom té un altre model.
// Es guarda on va el curs, com «v:Banda elemental música a mida» o «v:Llenguatge musical elemental reglat - PENDENT|2».
// «-» vol dir la normal, quan l'assignatura no va per cursos.
export const destria = (nom, nivell = '') => { const m = /^v:([^|]*)\|?(.*)$/.exec(nivell || ''); return m ? { nom: m[1], nivell: m[2] } : { nom, nivell: nivell === '-' ? '' : nivell || '' }; };
const MODALITAT = / (música a mida|- pendent)$/i, arrel = n => normalitza(n.replace(MODALITAT, '').replace(/ (elemental reglat|elemental|professional)$/i, ''));
export function modalitatsDe(C, a) {
  if (!a || MODALITAT.test(a.nom)) return [];
  const n = normalitza(a.nom);
  return C.assignatures.filter(x => MODALITAT.test(x.nom) && (x.m || x.n)).filter(x => { const b = x.nom.replace(MODALITAT, ''); return normalitza(b) === n || (/mida$/i.test(x.nom) && normalitza(b) === arrel(a.nom)); })
    .flatMap(x => { const et = /mida$/i.test(x.nom) ? 'Música a mida' : 'Pendent'; return x.n ? Object.keys(x.n).filter(k => x.n[k]).map(k => ({ v: `v:${x.nom}|${k}`, et, nivell: k })) : [{ v: `v:${x.nom}`, et, nivell: '' }]; });
}
export const modelDe = (C, assignatura, nivell = '') => {
  const d = destria('', nivell); nivell = d.nivell;
  const a = d.nom ? assignaturaDe(C, d.nom) : typeof assignatura === 'string' ? assignaturaDe(C, assignatura) : assignatura;
  return a ? C.model.get(a.n ? a.n[nivell] : a.m) || null : null;
};
export const esAssistencia = nom => /^(assist[eè]ncia|faltes d)/i.test(nom || '');
// El graó que correspon a una nota: el mateix valor o, si és una mitjana, el més proper (si empata, el de més amunt)
export function graoDe(C, escalaId, v) {
  const gs = C.escala.get(escalaId)?.graons || [];
  if (v == null) return null;
  const exacte = gs.find(g => g.v === v);
  if (exacte || v < 0) return exacte || null;
  return gs.filter(g => g.v >= 0).reduce((m, g) => { const a = Math.abs(g.v - v), b = m ? Math.abs(m.v - v) : Infinity; return a < b - 1e-9 || (Math.abs(a - b) < 1e-9 && g.v > m.v) ? g : m; }, null);
}
export const aliesGrao = g => (g ? g.a || String(g.v).replace('.', ',') : '');

// ---------- Càlcul ----------
/* Mitjana ponderada. Els que no tenen pes no hi compten si algun altre en té; si no en té cap, mitjana simple.
 * Els que encara no tenen nota, i els dispensats, tampoc no hi compten: el pes es reparteix entre la resta. */
const mitjana = l => {
  const ambPes = l.some(x => x.pes > 0), v = l.filter(x => x.nota != null && (!ambPes || x.pes > 0));
  const t = v.reduce((s, x) => s + (ambPes ? x.pes : 1), 0);
  return t ? v.reduce((s, x) => s + x.nota * (ambPes ? x.pes : 1), 0) / t : null;
};
export const arrodoneix = (n, dec = 0) => (n == null ? null : Math.floor(n * 10 ** dec + 0.5 + 1e-9) / 10 ** dec);
export const textNota = (n, dec = 0) => (n == null ? '' : arrodoneix(n, dec).toLocaleString('ca', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
const maxim = (C, id) => Math.max(0, ...(C.escala.get(id)?.graons || []).map(g => g.v));

/* Una avaluació sencera: N = { nivell, blocs: { idBloc: [{ v, d, o }] }, com: [text…] }
 * faltes: les que diu l'assistència; es fan servir mentre el professor no en posi unes altres. */
export function avalua(C, model, N, faltes = null) {
  let fets = 0, total = 0;
  const apartats = model.apartats.map(a => {
    const blocs = a.blocs.map(b => {
      const escala = a.escala || model.escala, assist = esAssistencia(a.nom) || esAssistencia(b.nom);
      let mostres = N?.blocs?.[b.id] || [], auto = false;
      if (!mostres.length && assist && faltes != null) { mostres = [{ v: Math.min(faltes, maxim(C, escala)) }]; auto = true; }
      const bones = mostres.filter(m => m.v >= 0);
      const nota = bones.length ? bones.reduce((s, m) => s + m.v, 0) / bones.length : null;
      const g = graoDe(C, escala, nota ?? mostres[0]?.v);
      const fet = !!mostres.length;
      if (b.obl !== 0 && !assist) { total++; if (fet) fets++; }
      const rub = C.rubriques[b.r];
      return { id: b.id, nom: b.nom, pes: b.pes, escala, assist, mostres, auto, nota, fet, grao: g, text: (g && rub?.find(r => r[0] === g.v)?.[1]) || '', rub };
    });
    return { nom: a.nom, pes: a.pes, inf: a.inf, escala: a.escala, blocs, nota: mitjana(blocs) };
  });
  // Només compten els apartats que es valoren sobre el mateix màxim que el model (ni l'assistència ni la sensibilització)
  const max = maxim(C, model.escala), bons = apartats.filter(a => maxim(C, a.escala || model.escala) === max);
  const nota = mitjana(bons), dec = model.dec || 0;
  const falten = model.comentaris.filter((c, i) => c.obl && !(N?.com?.[i] || '').trim()).map(c => c.t);
  return { apartats, nota: arrodoneix(nota, dec), dec, text: textNota(nota, dec), fets, total, falten, complet: fets === total && !falten.length, comencat: fets > 0 || (N?.com || []).some(t => t?.trim()) };
}

// ---------- On es desa ----------
const DB = 'conservatori-manacor-assistencia';
const local = {
  async obre() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('controls', { keyPath: 'clau' }); r.result.createObjectStore('previstes', { keyPath: 'id', autoIncrement: true }); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  },
  async tots(prefix) {
    const db = await this.obre();
    return new Promise((res, rej) => { const r = db.transaction('controls').objectStore('controls').getAll(IDBKeyRange.bound(prefix, prefix + '\uffff')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  },
  async opera(fn) {
    const db = await this.obre();
    return new Promise((res, rej) => { const t = db.transaction('controls', 'readwrite'); fn(t.objectStore('controls')); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  },
  resums(prefix) { return this.tots(prefix).then(l => l.map(({ clau, grups, nivells, resum, cap }) => ({ clau, grups, nivells, resum, cap }))); },
  llegeix(prefix) { return this.tots(prefix); },
  un(clau) { return this.tots(clau).then(l => l.find(x => x.clau === clau) || null); },
  desa(files) { return this.opera(s => files.forEach(f => s.put(f))); },
  esborra(claus) { return this.opera(s => claus.forEach(c => s.delete(c))); },
  meus: async () => [], consultes: async () => [], consulta: async () => {},
};
export const magatzem = ambServidor ? avaluacioServidor : local;

export const clauAv = (pid, grup) => `av|${pid}|${grup}`;
export const clauInf = (pid, alumne) => `inf|${pid}|${alumne}`;
export const deClau = clau => { const [tipus, pid, ...r] = clau.split('|'); return { tipus, pid, id: r.join('|') }; };
const base = (clau, tipus, p, grups) => ({ clau, tipus, periode: p.id, data: p.fi, sessions: [], grups });

/* Desa les notes d'un alumne en un grup. Es torna a llegir la fila abans d'escriure-la, i només se'n canvia
 * aquest alumne: així dos professors poden avaluar el mateix grup a la vegada. */
let cua = Promise.resolve();
export function desaNotes(p, grup, canvis) {
  const feina = cua.then(async () => {
    const clau = clauAv(p.id, grup), f = (await magatzem.un(clau)) || { ...base(clau, 'avaluacio', p, [grup]), grup, notes: {}, nivells: {}, resum: {} };
    for (const [alumne, { N, resum, nivell }] of Object.entries(canvis)) {
      if (N) { f.notes[alumne] = N; f.resum[alumne] = resum; if (N.nivell) f.nivells[alumne] = N.nivell; } else { delete f.notes[alumne]; delete f.resum[alumne]; if (nivell) f.nivells[alumne] = nivell; }
    }
    f.desat = new Date().toISOString();
    await magatzem.desa([f]);
    return f;
  });
  cua = feina.catch(() => {});
  return feina;
}
// Fila d'un informe. contingut: el de construeixInforme (js/informes.js) o el copiat del Gwido
export const filaInforme = (p, cap, contingut, grups, visible) => {
  const c = { ...cap, periode: p.id, nomPeriode: p.nom, curs: p.curs, visible };
  return { ...base(clauInf(p.id, cap.alumne), 'informe', p, grups), cap: c, [visible ? 'alumnes' : 'ocult']: { [cap.alumne]: contingut }, desat: new Date().toISOString() };
};
export const contingutInforme = f => Object.values(f.alumnes || f.ocult || {})[0] || null;
export const canviaVisible = (f, visible) => { const { alumnes, ocult, ...r } = f, c = alumnes || ocult; return { ...r, cap: { ...f.cap, visible }, [visible ? 'alumnes' : 'ocult']: c, desat: new Date().toISOString() }; };
export const filaActa = (p, id, cap, acta) => ({ ...base(`acta|${p.id}|${id}`, 'acta', p, []), cap: { ...cap, periode: p.id, nomPeriode: p.nom, curs: p.curs }, acta, desat: new Date().toISOString() });
