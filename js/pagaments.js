import { $, $$, esc, store, confirma, avisa, toast, descarrega, escriuCSV, normalitza, isoDia, MESOS } from './util.js';
import { ambServidor, pagamentsServidor } from './servidor.js';
import { carregaModel } from './horaris.js';
import { totAlumnat } from './fitxaalumne.js';

/* Pagaments: quotes i domiciliació SEPA
 * ---------------------------------------------------------------
 * El circuit és el del Gwido: cada alumne té quotes (concepte, import i en quins mesos es cobren) i
 * unes dades bancàries amb l'ordre de domiciliació signada. Cada mes es fa una prèvia, es genera la
 * remesa (un rebut per alumne) i se'n baixa el fitxer SEPA XML (pain.008.001.08, el format que
 * demanen els bancs) per pujar-lo a la banca en línia. Si el banc torna un rebut, es marca com a
 * retornat i es pot afegir a la remesa següent.
 * Només l'equip directiu. No es guarda cap targeta. Les dades són a la taula «pagaments» del
 * servidor (supabase/esquema.sql) o, sense servidor, en aquest navegador.
 */

// ---------- Desar i llegir ----------
const LOCAL = 'pagaments';
const font = {
  async totes() {
    if (ambServidor) return pagamentsServidor.totes();
    return Object.values(store.get(LOCAL, {}));
  },
  async desa(files) {
    files = [].concat(files).map(f => ({ ...f, actualitzat: new Date().toISOString() }));
    if (ambServidor) return pagamentsServidor.desa(files);
    const t = store.get(LOCAL, {});
    for (const f of files) t[f.clau] = f;
    store.set(LOCAL, t);
  },
  async esborra(claus) {
    claus = [].concat(claus);
    if (ambServidor) return pagamentsServidor.esborra(claus);
    const t = store.get(LOCAL, {});
    for (const c of claus) delete t[c];
    store.set(LOCAL, t);
  },
};
const fila = (clau, tipus, alumneId, dades) => ({ clau, tipus, alumne_id: alumneId || null, dades });

const DESCOMPTES_PER_DEFECTE = [
  { id: 'fn1', nom: 'Família nombrosa general', pct: 10 },
  { id: 'fn2', nom: 'Família nombrosa especial', pct: 15 },
];
// Mesos del curs, de setembre a juny (els números són els de l'any: 9 = setembre)
const MESOS_CURS = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
const MESOS_TOTS = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8];
const nomMes = m => MESOS[m - 1];
const nomMesCurt = m => nomMes(m).slice(0, 3);

async function carrega() {
  const totes = await font.totes();
  const D = { creditor: null, quotes: [], mandats: {}, remeses: [], rebuts: [] };
  for (const f of totes) {
    const d = { ...f.dades };
    if (f.clau === 'creditor') D.creditor = d;
    else if (f.tipus === 'quota') D.quotes.push({ ...d, id: f.clau.slice(6), alumneId: f.alumne_id });
    else if (f.tipus === 'mandat') D.mandats[f.alumne_id] = { ...d, alumneId: f.alumne_id };
    else if (f.tipus === 'remesa') D.remeses.push({ ...d, id: f.clau.slice(7) });
    else if (f.tipus === 'rebut') D.rebuts.push({ ...d, clau: f.clau, alumneId: f.alumne_id });
  }
  D.creditor ||= { nom: '', nif: '', sufix: '000', iban: '', bic: '' };
  D.creditor.descomptes ||= DESCOMPTES_PER_DEFECTE;
  D.remeses.sort((a, b) => (b.creada || '').localeCompare(a.creada || ''));
  return D;
}

// ---------- Comptes, NIF i identificador de creditor ----------
const netIban = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Mòdul 97 d'una cadena on les lletres valen 10 (A) a 35 (Z), per trossos per no perdre precisió
function mod97(s) {
  const num = s.replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
  let r = 0;
  for (let i = 0; i < num.length; i += 7) r = Number(String(r) + num.slice(i, i + 7)) % 97;
  return r;
}
export function ibanValid(s) {
  const i = netIban(s);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(i)) return false;
  if (i.startsWith('ES') && i.length !== 24) return false;
  return mod97(i.slice(4) + i.slice(0, 4)) === 1;
}
export const ibanBonic = s => netIban(s).replace(/(.{4})/g, '$1 ').trim();
// A les llistes només els darrers dígits: el compte sencer, a la fitxa de cada alumne
export const ibanAmagat = s => { const i = netIban(s); return i ? `${i.slice(0, 4)} ···· ${i.slice(-4)}` : ''; };
const bicValid = s => !s || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(String(s).toUpperCase().trim());
const netNif = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Identificador de creditor SEPA (AT-02): ES + dígits de control + sufix + NIF
export function idCreditor(nif, sufix = '000') {
  const n = netNif(nif);
  if (!n) return '';
  const r = mod97(n + 'ES00');
  return 'ES' + String(98 - r).padStart(2, '0') + String(sufix || '000').padStart(3, '0').slice(0, 3) + n;
}

// ---------- Text per al banc (alfabet llatí SEPA) ----------
const sepaText = (s, max) => String(s ?? '').replace(/[ñÑ]/g, m => m === 'ñ' ? 'n' : 'N').replace(/[çÇ]/g, m => m === 'ç' ? 'c' : 'C')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Identificadors: sense espais ni «//», ni «/» al començament o al final
const sepaId = (s, max = 35) => sepaText(s, 200).replace(/\s/g, '').replace(/\/+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const import2 = n => (Math.round(n * 100) / 100).toFixed(2);
const euros = n => (n || 0).toLocaleString('ca', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const ara = () => new Date().toISOString().slice(0, 19);

// Fitxer SEPA de domiciliacions (adeudos directos, esquema bàsic CORE), pain.008.001.08
export function fitxerSepa(remesa, rebuts, cr) {
  const ci = idCreditor(cr.nif, cr.sufix);
  const total = rebuts.reduce((s, r) => s + r.import, 0);
  const bic = b => b ? `<FinInstnId><BICFI>${xml(String(b).toUpperCase().trim())}</BICFI></FinInstnId>` : '<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>';
  const tx = r => `
      <DrctDbtTxInf>
        <PmtId><EndToEndId>${xml(sepaId(r.endToEnd || `${remesa.codi}-${r.alumneId}`))}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${import2(r.import)}</InstdAmt>
        <DrctDbtTx><MndtRltdInf><MndtId>${xml(sepaId(r.ref))}</MndtId><DtOfSgntr>${xml(r.dataSignatura)}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
        <DbtrAgt>${bic(r.bic)}</DbtrAgt>
        <Dbtr><Nm>${xml(sepaText(r.titular, 70))}</Nm></Dbtr>
        <DbtrAcct><Id><IBAN>${xml(netIban(r.iban))}</IBAN></Id></DbtrAcct>
        <RmtInf><Ustrd>${xml(sepaText(`${r.nom}: ${r.conceptes.map(c => c.concepte).join(', ')}`, 140))}</Ustrd></RmtInf>
      </DrctDbtTxInf>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${xml(sepaId(`${remesa.codi}-${Date.now().toString(36)}`))}</MsgId>
      <CreDtTm>${ara()}</CreDtTm>
      <NbOfTxs>${rebuts.length}</NbOfTxs>
      <CtrlSum>${import2(total)}</CtrlSum>
      <InitgPty><Nm>${xml(sepaText(cr.nom, 70))}</Nm><Id><OrgId><Othr><Id>${xml(netNif(cr.nif) + String(cr.sufix || '000').padStart(3, '0'))}</Id></Othr></OrgId></Id></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${xml(sepaId(remesa.codi))}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <NbOfTxs>${rebuts.length}</NbOfTxs>
      <CtrlSum>${import2(total)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>${xml(remesa.tipus || 'RCUR')}</SeqTp></PmtTpInf>
      <ReqdColltnDt>${xml(remesa.dataCobrament)}</ReqdColltnDt>
      <Cdtr><Nm>${xml(sepaText(cr.nom, 70))}</Nm></Cdtr>
      <CdtrAcct><Id><IBAN>${xml(netIban(cr.iban))}</IBAN></Id></CdtrAcct>
      <CdtrAgt>${bic(cr.bic)}</CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId><Id><PrvtId><Othr><Id>${xml(ci)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>${rebuts.map(tx).join('')}
    </PmtInf>
  </CstmrDrctDbtInitn>
</Document>
`;
}

// ---------- Càlculs ----------
const importQuota = (q, cr) => {
  const d = cr.descomptes.find(x => x.id === q.descompteId);
  return Math.round((+q.import || 0) * (1 - (d ? d.pct / 100 : 0)) * 100) / 100;
};
// Què toca cobrar a cada alumne un mes: les quotes actives d'aquell mes i, si es vol, els rebuts retornats pendents
function previa(D, alumnes, mes, { ambRetornats }) {
  const perAlumne = new Map();
  const afegeix = (id, c) => { if (!perAlumne.has(id)) perAlumne.set(id, []); perAlumne.get(id).push(c); };
  for (const q of D.quotes) if (q.activa !== false && (q.mesos || []).includes(mes)) {
    const imp = importQuota(q, D.creditor);
    if (imp > 0) afegeix(q.alumneId, { concepte: q.concepte, import: imp, quota: q.id });
  }
  if (ambRetornats) for (const r of D.rebuts) if (r.estat === 'retornat' && (r.deute || 'pendent') === 'pendent')
    afegeix(r.alumneId, { concepte: `Rebut retornat (${D.remeses.find(x => x.id === r.remesaId)?.concepte || 'remesa anterior'})`, import: r.import, retornat: r.clau });
  const nomDe = id => alumnes.get(id)?.nom || D.rebuts.find(r => r.alumneId === id)?.nom || id;
  const bons = [], problemes = [];
  for (const [id, conceptes] of perAlumne) {
    const m = D.mandats[id], nom = nomDe(id);
    const imp = Math.round(conceptes.reduce((s, c) => s + c.import, 0) * 100) / 100;
    const motiu = !m?.iban ? 'No té dades bancàries' : !ibanValid(m.iban) ? 'L\'IBAN no és correcte' : !m.titular ? 'Falta el titular del compte'
      : !m.dataSignatura ? 'Falta la data de signatura de l\'ordre de domiciliació' : !bicValid(m.bic) ? 'El BIC no és correcte' : '';
    (motiu ? problemes : bons).push({ alumneId: id, nom, conceptes, import: imp, motiu, mandat: m });
  }
  const ordena = l => l.sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  return { bons: ordena(bons), problemes: ordena(problemes) };
}
const mesDe = iso => +iso.slice(5, 7);
// Data de cobrament per defecte: el dia 5 del mes, o d'aquí a 5 dies si ja ha passat
function dataPerDefecte(mes) {
  // Any del curs: de setembre a desembre, el de començament; de gener a agost, el següent
  const avui = new Date(), inici = avui.getFullYear() - (avui.getMonth() + 1 < 7 ? 1 : 0);
  const any = mes >= 9 ? inici : inici + 1;
  const d = new Date(any, mes - 1, 5), min = new Date(Date.now() + 5 * 864e5);
  return isoDia(d < min ? min : d);
}

// ---------- Vista ----------
const PESTANYES = { '': 'Remeses', quotes: 'Quotes', comptes: 'Dades bancàries', configuracio: 'Qui cobra' };

export async function vistaPagaments(main) {
  const [, , pestanya = '', extra = ''] = location.hash.split('/');
  let D;
  try { D = await carrega(); }
  catch (e) {
    main.innerHTML = `<div class="page-head"><div><h1>Pagaments</h1></div></div>
      <div class="card empty"><h2>Falta preparar el servidor</h2><p>Per guardar les quotes i les remeses cal crear la taula «pagaments» a Supabase: obriu l'editor SQL, enganxau-hi el bloc «Pagaments» de <code>supabase/esquema.sql</code> i pitjau «Run».</p><p class="muted">${esc(e.message || String(e))}</p></div>`;
    return;
  }
  const M = await carregaModel().catch(() => null);
  const llista = (await totAlumnat(M).catch(() => [])).filter(x => !x.baixa);
  const alumnes = new Map(llista.map(x => [x.id || 'app:' + x.reg?.id, x]));
  const credOk = D.creditor.nom && D.creditor.nif && ibanValid(D.creditor.iban);
  main.innerHTML = `<div class="page-head"><div><h1>Pagaments</h1>
      <p>Quotes de l'alumnat i domiciliació bancària: cada mes, una remesa i el fitxer SEPA per al banc.</p></div></div>
    <nav class="pestanyes-seccio" aria-label="Pagaments">${Object.entries(PESTANYES).map(([k, t]) => `<a href="#/pagaments${k ? '/' + k : ''}" ${k === pestanya ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    ${!credOk && pestanya !== 'configuracio' ? '<p class="note warn">Abans de fer cap remesa, completau les dades de qui cobra a <a href="#/pagaments/configuracio">Qui cobra</a>.</p>' : ''}
    <div data-pag></div>`;
  const el = $('[data-pag]', main);
  const torna = () => vistaPagaments(main);
  if (pestanya === 'quotes') return vistaQuotes(el, D, llista, alumnes, torna);
  if (pestanya === 'comptes') return vistaComptes(el, D, llista, alumnes, torna);
  if (pestanya === 'configuracio') return vistaCreditor(el, D, torna);
  if (pestanya === 'remesa' && extra) return vistaRemesa(el, D, decodeURIComponent(extra), torna);
  if (pestanya === 'nova') return vistaNova(el, D, alumnes, credOk, torna);
  return vistaRemeses(el, D, credOk);
}

// ---------- Remeses ----------
function vistaRemeses(el, D, credOk) {
  const retornats = D.rebuts.filter(r => r.estat === 'retornat' && (r.deute || 'pendent') === 'pendent');
  const ambCompte = Object.values(D.mandats).filter(m => ibanValid(m.iban)).length;
  const alumnesQuota = new Set(D.quotes.filter(q => q.activa !== false).map(q => q.alumneId)).size;
  el.innerHTML = `<div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><b>${D.remeses.length}</b><span>${D.remeses.length === 1 ? 'remesa' : 'remeses'}</span></div>
      <div class="card kpi"><b>${alumnesQuota}</b><span>alumnes amb quotes</span></div>
      <div class="card kpi"><b>${ambCompte}</b><span>amb dades bancàries</span></div>
      <div class="card kpi"><b>${retornats.length}</b><span>${retornats.length === 1 ? 'rebut retornat pendent' : 'rebuts retornats pendents'}</span></div>
    </div>
    <div class="card">
      <div class="toolbar" style="margin:0 0 10px;justify-content:space-between"><h2 style="margin:0">Remeses</h2>
        ${credOk ? '<a class="btn" href="#/pagaments/nova">+ Nova remesa</a>' : ''}</div>
      ${D.remeses.length ? `<div class="table-wrap"><table><thead><tr><th>Concepte</th><th>Cobrament</th><th>Tipus</th><th class="num">Rebuts</th><th class="num">Import</th><th class="num">Retornats</th></tr></thead><tbody>
        ${D.remeses.map(r => { const rr = D.rebuts.filter(x => x.remesaId === r.id), ret = rr.filter(x => x.estat === 'retornat');
          return `<tr><td><a href="#/pagaments/remesa/${encodeURIComponent(r.id)}">${esc(r.concepte)}</a></td><td>${esc(dataCurta(r.dataCobrament))}</td><td>${esc(r.tipus)}</td>
            <td class="num">${rr.length}</td><td class="num">${euros(rr.reduce((s, x) => s + x.import, 0))}</td><td class="num">${ret.length ? `<span class="tag">${ret.length}</span>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : `<p class="muted">Encara no hi ha cap remesa. Primer posau les <a href="#/pagaments/quotes">quotes</a> i les <a href="#/pagaments/comptes">dades bancàries</a> de l'alumnat; després, «Nova remesa».</p>`}
    </div>
    ${retornats.length ? `<div class="card" id="retornats" style="margin-top:16px"><h2>Rebuts retornats pendents de cobrar</h2>
      <p class="muted">En fer la remesa següent, els podeu afegir perquè es tornin a cobrar.</p>
      <div class="table-wrap"><table><thead><tr><th>Alumne</th><th>Remesa</th><th>Motiu</th><th class="num">Import</th></tr></thead><tbody>
      ${retornats.map(r => `<tr><td>${esc(r.nom)}</td><td><a href="#/pagaments/remesa/${encodeURIComponent(r.remesaId)}">${esc(D.remeses.find(x => x.id === r.remesaId)?.concepte || '')}</a></td><td>${esc(MOTIUS[r.motiu] || r.motiu || '')}</td><td class="num">${euros(r.import)}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}`;
}
const dataCurta = iso => iso ? new Date(iso + 'T12:00').toLocaleDateString('ca', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function vistaNova(el, D, alumnes, credOk, torna) {
  if (!credOk) { location.hash = '#/pagaments/configuracio'; return; }
  const avui = new Date();
  let mes = avui.getMonth() + 1;
  if (!MESOS_CURS.includes(mes)) mes = 9;
  const estat = { mes, data: dataPerDefecte(mes), tipus: 'RCUR', ambRetornats: true };
  const pinta = () => {
    const P = previa(D, alumnes, estat.mes, estat);
    const total = P.bons.reduce((s, x) => s + x.import, 0);
    const jaFeta = D.remeses.find(r => r.mes === estat.mes && r.dataCobrament?.slice(0, 4) === estat.data.slice(0, 4));
    el.innerHTML = `<div class="card">
      <h2 style="margin-top:0">Nova remesa: prèvia</h2>
      <div class="toolbar" style="flex-wrap:wrap;gap:12px;align-items:flex-end">
        <label>Mes de les quotes<select data-mes>${MESOS_TOTS.map(m => `<option value="${m}" ${m === estat.mes ? 'selected' : ''}>${nomMes(m)}</option>`).join('')}</select></label>
        <label>Dia que el banc cobra<input type="date" data-data value="${estat.data}" min="${isoDia(new Date(Date.now() + 2 * 864e5))}"></label>
        <label>Tipus<select data-tipus>${['RCUR', 'FRST', 'OOFF'].map(t => `<option value="${t}" ${t === estat.tipus ? 'selected' : ''}>${{ RCUR: 'RCUR · periòdic (el normal)', FRST: 'FRST · primer cobrament', OOFF: 'OOFF · cobrament únic' }[t]}</option>`).join('')}</select></label>
        <label class="chip"><input type="checkbox" data-ret ${estat.ambRetornats ? 'checked' : ''}> Afegeix els rebuts retornats pendents</label>
      </div>
      ${jaFeta ? `<p class="note warn">Ja hi ha una remesa de ${esc(nomMes(estat.mes))}: <a href="#/pagaments/remesa/${encodeURIComponent(jaFeta.id)}">${esc(jaFeta.concepte)}</a>. Si en feu una altra, es cobrarà dues vegades.</p>` : ''}
      <div class="grid g3" style="margin:14px 0">
        <div class="card kpi"><b>${P.bons.length}</b><span>rebuts a generar</span></div>
        <div class="card kpi"><b>${euros(total)}</b><span>import total</span></div>
        <div class="card kpi"><b>${P.problemes.length}</b><span>${P.problemes.length === 1 ? 'alumne queda fora' : 'alumnes queden fora'}</span></div>
      </div>
      ${P.problemes.length ? `<details class="filtres" open><summary>Queden fora (${P.problemes.length}): cal arreglar-ho a «Dades bancàries»</summary>
        <div class="table-wrap"><table><thead><tr><th>Alumne</th><th>Per què</th><th class="num">Import</th></tr></thead><tbody>
        ${P.problemes.map(x => `<tr><td><a href="#/pagaments/comptes/${encodeURIComponent(x.alumneId)}">${esc(x.nom)}</a></td><td>${esc(x.motiu)}</td><td class="num">${euros(x.import)}</td></tr>`).join('')}
        </tbody></table></div></details>` : ''}
      ${P.bons.length ? `<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Alumne</th><th>Conceptes</th><th>Compte</th><th class="num">Import</th></tr></thead><tbody>
        ${P.bons.map(x => `<tr><td>${esc(x.nom)}</td><td>${x.conceptes.map(c => `${esc(c.concepte)} <small class="muted">${euros(c.import)}</small>`).join('<br>')}</td><td><small>${esc(ibanAmagat(x.mandat.iban))}</small></td><td class="num">${euros(x.import)}</td></tr>`).join('')}
        </tbody></table></div>` : `<p class="muted">Aquest mes no hi ha res per cobrar. Mirau que les <a href="#/pagaments/quotes">quotes</a> tinguin marcat ${esc(nomMes(estat.mes))}.</p>`}
      <div class="actions" style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end">
        <a class="btn btn-ghost" href="#/pagaments">Cancel·la</a>
        ${P.bons.length ? `<button class="btn" data-genera>Genera la remesa (${P.bons.length} ${P.bons.length === 1 ? 'rebut' : 'rebuts'})</button>` : ''}
      </div></div>`;
    $('[data-mes]', el).onchange = e => { estat.mes = +e.target.value; estat.data = dataPerDefecte(estat.mes); pinta(); };
    $('[data-data]', el).onchange = e => { estat.data = e.target.value; pinta(); };
    $('[data-tipus]', el).onchange = e => { estat.tipus = e.target.value; };
    $('[data-ret]', el).onchange = e => { estat.ambRetornats = e.target.checked; pinta(); };
    const g = $('[data-genera]', el);
    if (g) g.onclick = async () => {
      if (!estat.data || estat.data <= isoDia(new Date())) return avisa('Triau un dia de cobrament a partir de demà. Els bancs demanen uns quants dies d\'antelació.');
      if (!await confirma(`Es generarà la remesa de ${nomMes(estat.mes)}: ${P.bons.length} rebuts, ${euros(total)}, que el banc cobrarà el ${dataCurta(estat.data)}. Després en podreu baixar el fitxer per al banc.`, { ok: 'Genera la remesa' })) return;
      g.disabled = true;
      const any = estat.data.slice(0, 4), id = `${any}-${String(estat.mes).padStart(2, '0')}-${Date.now().toString(36)}`;
      const codi = sepaId(`REM${any}${String(estat.mes).padStart(2, '0')}${Date.now().toString(36).slice(-4)}`.toUpperCase(), 20);
      const remesa = { concepte: `Quotes ${nomMes(estat.mes)} ${any}`, mes: estat.mes, dataCobrament: estat.data, tipus: estat.tipus, codi, creada: new Date().toISOString() };
      const files = [fila('remesa:' + id, 'remesa', null, remesa)];
      for (const x of P.bons) {
        const m = x.mandat;
        files.push(fila(`rebut:${id}:${x.alumneId}`, 'rebut', x.alumneId, {
          remesaId: id, nom: x.nom, import: x.import, conceptes: x.conceptes, estat: 'pendent',
          titular: m.titular, nif: m.nif || '', iban: netIban(m.iban), bic: (m.bic || '').toUpperCase().trim(), ref: m.ref, dataSignatura: m.dataSignatura,
          endToEnd: sepaId(`${codi}-${x.alumneId}`),
        }));
      }
      // Els retornats que s'hi tornen a cobrar ja no queden pendents
      for (const x of P.bons) for (const c of x.conceptes) if (c.retornat) {
        const r = D.rebuts.find(y => y.clau === c.retornat);
        const { clau, alumneId, ...dades } = r;
        files.push(fila(clau, 'rebut', alumneId, { ...dades, deute: 'integrat', integratA: id }));
      }
      try { await font.desa(files); }
      catch (e) { g.disabled = false; return avisa('No s\'ha pogut desar la remesa: ' + (e.message || e)); }
      toast('Remesa generada');
      location.hash = '#/pagaments/remesa/' + encodeURIComponent(id);
    };
  };
  pinta();
}

const MOTIUS = {
  AC01: 'Compte incorrecte', AC04: 'Compte cancel·lat', AC06: 'Compte bloquejat', AG01: 'Compte que no admet rebuts',
  AM04: 'Sense saldo', MD01: 'Sense ordre de domiciliació', MD06: 'La família l\'ha retornat', MS02: 'La família l\'ha rebutjat',
  MS03: 'Altres motius', SL01: 'Servei del banc de la família',
};
const DEUTES = { pendent: 'Deute pendent', acceptat: 'Retorn acceptat sense deute', integrat: 'Afegit a una remesa nova', pagat: 'Pagat per un altre mitjà' };

function vistaRemesa(el, D, id, torna) {
  const r = D.remeses.find(x => x.id === id);
  if (!r) { el.innerHTML = '<div class="card empty">Aquesta remesa ja no existeix. <a href="#/pagaments">Torna a les remeses</a></div>'; return; }
  const rebuts = D.rebuts.filter(x => x.remesaId === id).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const vius = rebuts.filter(x => x.estat !== 'retornat');
  const total = rebuts.reduce((s, x) => s + x.import, 0), real = vius.reduce((s, x) => s + x.import, 0);
  el.innerHTML = `<p><a href="#/pagaments">← Remeses</a></p>
    <div class="card">
      <div class="toolbar" style="margin:0 0 10px;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h2 style="margin:0">${esc(r.concepte)}</h2><p class="muted" style="margin:4px 0 0">El banc cobra el ${esc(dataCurta(r.dataCobrament))} · ${esc(r.tipus)} · ${rebuts.length} ${rebuts.length === 1 ? 'rebut' : 'rebuts'} · ${euros(total)}${real !== total ? ` (${euros(real)} sense els retornats)` : ''}</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" data-xml>Baixa el fitxer per al banc (SEPA XML)</button>
          <button class="btn btn-ghost" data-csv>Baixa la llista (CSV)</button>
          <button class="btn btn-ghost" data-data>Canvia el dia de cobrament</button>
          <button class="btn btn-ghost" data-esborra>Esborra la remesa</button>
        </div></div>
      <p class="note">Pujau el fitxer XML a la banca en línia del centre, a l'apartat de remeses o «adeudos directos SEPA». Quan el banc torni algun rebut, marcau-lo aquí com a retornat.</p>
      <div class="table-wrap"><table><thead><tr><th>Alumne</th><th>Conceptes</th><th>Titular i compte</th><th class="num">Import</th><th>Estat</th><th></th></tr></thead><tbody>
      ${rebuts.map(x => `<tr${x.estat === 'retornat' ? ' class="muted"' : ''}><td>${esc(x.nom)}</td><td>${x.conceptes.map(c => esc(c.concepte)).join('<br>')}</td>
        <td><small>${esc(x.titular)}<br>${esc(ibanAmagat(x.iban))}</small></td><td class="num">${x.estat === 'retornat' ? `<s>${euros(x.import)}</s>` : euros(x.import)}</td>
        <td>${x.estat === 'retornat' ? `<span class="tag">Retornat</span><br><small>${esc(MOTIUS[x.motiu] || x.motiu || '')}${x.deute ? ' · ' + esc(DEUTES[x.deute] || x.deute) : ''}</small>` : '<small class="muted">Enviat</small>'}</td>
        <td><button class="btn btn-sm btn-ghost" data-retorn="${esc(x.clau)}">${x.estat === 'retornat' ? 'Canvia' : 'Retornat'}</button></td></tr>`).join('')}
      </tbody></table></div></div>`;
  $('[data-xml]', el).onclick = () => {
    const nom = `remesa-${sepaId(r.concepte).toLowerCase()}.xml`;
    descarrega(nom, fitxerSepa(r, rebuts, D.creditor), 'application/xml');
    toast('Fitxer baixat. Pujau-lo a la banca en línia.');
  };
  $('[data-csv]', el).onclick = () => descarrega(`remesa-${sepaId(r.concepte).toLowerCase()}.csv`, escriuCSV([
    ['Alumne', 'Conceptes', 'Titular', 'NIF titular', 'IBAN', 'Referència ordre', 'Import', 'Estat', 'Motiu devolució'],
    ...rebuts.map(x => [x.nom, x.conceptes.map(c => c.concepte).join(' + '), x.titular, x.nif, x.iban, x.ref, import2(x.import).replace('.', ','), x.estat, MOTIUS[x.motiu] || x.motiu || '']),
  ]), 'text/csv');
  $('[data-data]', el).onclick = () => {
    const dlg = document.createElement('dialog');
    dlg.className = 'avis';
    dlg.innerHTML = `<form method="dialog"><div class="avis-cos"><h2>Dia de cobrament</h2><label class="avis-camp">Dia que el banc cobra<input type="date" value="${r.dataCobrament}" min="${isoDia(new Date(Date.now() + 864e5))}" required></label>
      <p class="muted">Si ja havíeu baixat el fitxer, torneu-lo a baixar i pujau el nou.</p></div>
      <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn">Desa</button></div></form>`;
    document.body.append(dlg);
    $('[data-no]', dlg).onclick = () => { dlg.close(); dlg.remove(); };
    $('form', dlg).onsubmit = async e => {
      e.preventDefault();
      const v = $('input', dlg).value; if (!v) return;
      const { id: _, ...dades } = r;
      await font.desa(fila('remesa:' + id, 'remesa', null, { ...dades, dataCobrament: v }));
      dlg.close(); dlg.remove(); toast('Dia de cobrament canviat'); torna();
    };
    dlg.showModal();
  };
  $('[data-esborra]', el).onclick = async () => {
    if (!await confirma(`S'esborrarà la remesa «${r.concepte}» amb els seus ${rebuts.length} rebuts. Feu-ho només si encara no l'heu enviada al banc. No es pot desfer.`, { ok: 'Esborra-la', perill: true })) return;
    // Els retornats que s'hi havien afegit tornen a quedar pendents
    const tornen = D.rebuts.filter(x => x.integratA === id).map(({ clau, alumneId, ...d }) => fila(clau, 'rebut', alumneId, { ...d, deute: 'pendent', integratA: null }));
    if (tornen.length) await font.desa(tornen);
    await font.esborra(['remesa:' + id, ...rebuts.map(x => x.clau)]);
    toast('Remesa esborrada');
    location.hash = '#/pagaments';
  };
  el.onclick = async e => {
    const b = e.target.closest('[data-retorn]');
    if (!b) return;
    const x = rebuts.find(y => y.clau === b.dataset.retorn);
    const dlg = document.createElement('dialog');
    dlg.className = 'avis';
    dlg.innerHTML = `<form method="dialog"><div class="avis-cos"><h2>Rebut retornat</h2><p>${esc(x.nom)} · ${euros(x.import)}</p>
      <label class="avis-camp">Motiu que dona el banc<select data-motiu>${Object.entries(MOTIUS).map(([k, t]) => `<option value="${k}" ${x.motiu === k ? 'selected' : ''}>${esc(t)} (${k})</option>`).join('')}</select></label>
      <label class="avis-camp">Què se'n fa<select data-deute>${Object.entries(DEUTES).filter(([k]) => k !== 'integrat' || x.deute === 'integrat').map(([k, t]) => `<option value="${k}" ${(x.deute || 'pendent') === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label class="avis-camp">Observacions<input type="text" data-obs value="${esc(x.observacions || '')}"></label></div>
      <div class="avis-botons">${x.estat === 'retornat' ? '<button type="button" class="btn btn-ghost" data-desfes>No s\'ha retornat</button>' : ''}<button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn">Desa</button></div></form>`;
    document.body.append(dlg);
    const tanca = () => { dlg.close(); dlg.remove(); };
    const { clau, alumneId, ...dades } = x;
    $('[data-no]', dlg).onclick = tanca;
    const df = $('[data-desfes]', dlg);
    if (df) df.onclick = async () => { await font.desa(fila(clau, 'rebut', alumneId, { ...dades, estat: 'pendent', motiu: null, deute: null })); tanca(); torna(); };
    $('form', dlg).onsubmit = async ev => {
      ev.preventDefault();
      await font.desa(fila(clau, 'rebut', alumneId, { ...dades, estat: 'retornat', motiu: $('[data-motiu]', dlg).value, deute: $('[data-deute]', dlg).value, observacions: $('[data-obs]', dlg).value.trim() }));
      tanca(); toast('Rebut marcat com a retornat'); torna();
    };
    dlg.showModal();
  };
}

// ---------- Quotes ----------
function vistaQuotes(el, D, llista, alumnes, torna) {
  const progs = [...new Set(llista.flatMap(x => x.programes || []))].sort((a, b) => a.localeCompare(b, 'ca'));
  const filtre = { q: '', programa: '', nomesSense: false };
  const quotesDe = id => D.quotes.filter(q => q.alumneId === id);
  const pinta = () => {
    const q = normalitza(filtre.q).trim();
    const vis = llista.filter(x => (!q || normalitza(x.nom).includes(q)) && (!filtre.programa || (x.programes || []).includes(filtre.programa)) && (!filtre.nomesSense || !quotesDe(clauAl(x)).length));
    const totalMes = D.quotes.filter(x => x.activa !== false).reduce((s, x) => s + importQuota(x, D.creditor), 0);
    $('[data-files]', el).innerHTML = vis.map(x => {
      const id = clauAl(x), qs = quotesDe(id);
      return `<tr><td>${esc(x.nom)}<br><small class="muted">${esc((x.programes || []).join(', '))}</small></td>
        <td>${qs.length ? qs.map(y => `<div${y.activa === false ? ' class="muted"' : ''}>${esc(y.concepte)} · ${euros(importQuota(y, D.creditor))}${y.descompteId ? ' <span class="tag">' + esc(D.creditor.descomptes.find(d => d.id === y.descompteId)?.nom || '') + '</span>' : ''} <small class="muted">${esc(textMesos(y.mesos))}${y.activa === false ? ' · aturada' : ''}</small></div>`).join('') : '<small class="muted">Sense quotes</small>'}</td>
        <td><button class="btn btn-sm btn-ghost" data-edita="${esc(id)}">${qs.length ? 'Canvia' : '+ Quota'}</button></td></tr>`;
    }).join('') || '<tr><td colspan="3" class="muted">Cap alumne amb aquest filtre.</td></tr>';
    $('[data-n]', el).textContent = `${vis.length} ${vis.length === 1 ? 'alumne' : 'alumnes'}`;
    $('[data-total]', el).textContent = euros(totalMes);
  };
  el.innerHTML = `<div class="card">
    <div class="toolbar" style="margin:0 0 10px;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <div><h2 style="margin:0">Quotes de l'alumnat</h2><p class="muted" style="margin:4px 0 0">Import de cada mes que es cobra. Total al mes, si es cobra tot: <strong data-total></strong></p></div>
      <button class="btn" data-massiva>+ Posa una quota a diversos alumnes</button></div>
    <div class="toolbar" style="flex-wrap:wrap;gap:8px">
      <input type="search" placeholder="Cerca un alumne" data-q style="flex:1;min-width:180px">
      <select data-prog><option value="">Tots els ensenyaments</option>${progs.map(p => `<option>${esc(p)}</option>`).join('')}</select>
      <label class="chip"><input type="checkbox" data-sense> Només sense quotes</label>
      <small class="muted" data-n></small></div>
    <div class="table-wrap"><table data-no-ordena><thead><tr><th>Alumne</th><th>Quotes</th><th></th></tr></thead><tbody data-files></tbody></table></div></div>`;
  $('[data-q]', el).oninput = e => { filtre.q = e.target.value; pinta(); };
  $('[data-prog]', el).onchange = e => { filtre.programa = e.target.value; pinta(); };
  $('[data-sense]', el).onchange = e => { filtre.nomesSense = e.target.checked; pinta(); };
  $('[data-massiva]', el).onclick = () => quotaMassiva(D, llista, progs, torna);
  el.onclick = e => { const b = e.target.closest('[data-edita]'); if (b) editaQuotes(D, b.dataset.edita, alumnes.get(b.dataset.edita)?.nom || '', torna); };
  pinta();
}
const clauAl = x => x.id || 'app:' + x.reg?.id;
function textMesos(m = []) {
  if (!m.length) return 'cap mes';
  if (MESOS_CURS.every(x => m.includes(x)) && m.length === 10) return 'de setembre a juny';
  if (m.length === 12) return 'tot l\'any';
  return MESOS_TOTS.filter(x => m.includes(x)).map(nomMesCurt).join(', ');
}
const campsQuota = (cr, q = {}) => `
  <label class="avis-camp">Concepte<input type="text" data-c value="${esc(q.concepte || '')}" placeholder="Quota mensual, Matrícula, Lloguer d'instrument…" required></label>
  <label class="avis-camp">Import de cada mes (€)<input type="number" step="0.01" min="0" data-i value="${q.import ?? ''}" required></label>
  <fieldset class="avis-camp" style="border:0;padding:0;margin:0"><legend>Mesos que es cobra</legend>
    <div class="chips" style="margin-top:6px">${MESOS_TOTS.map(m => `<label class="chip"><input type="checkbox" data-m value="${m}" ${(q.mesos || MESOS_CURS).includes(m) ? 'checked' : ''}> ${nomMesCurt(m)}</label>`).join('')}</div></fieldset>
  <label class="avis-camp">Descompte<select data-d><option value="">Cap</option>${cr.descomptes.map(d => `<option value="${esc(d.id)}" ${q.descompteId === d.id ? 'selected' : ''}>${esc(d.nom)} (−${d.pct}%)</option>`).join('')}</select></label>
  <label class="chip"><input type="checkbox" data-a ${q.activa !== false ? 'checked' : ''}> Activa (si es desmarca, no entra a les remeses)</label>`;
const llegeixQuota = dlg => ({
  concepte: $('[data-c]', dlg).value.trim(), import: Math.round(parseFloat($('[data-i]', dlg).value) * 100) / 100,
  mesos: $$('[data-m]:checked', dlg).map(i => +i.value), descompteId: $('[data-d]', dlg).value || null, activa: $('[data-a]', dlg).checked,
});
const errorQuota = q => !q.concepte ? 'Posau un concepte.' : !(q.import > 0) ? 'Posau un import més gran que 0.' : !q.mesos.length ? 'Marcau almenys un mes.' : '';

function editaQuotes(D, alumneId, nom, torna) {
  const qs = D.quotes.filter(q => q.alumneId === alumneId);
  const dlg = document.createElement('dialog');
  dlg.className = 'avis';
  dlg.style.width = 'min(560px, calc(100vw - 32px))';
  const llista = () => qs.length ? `<ul style="padding-left:18px">${qs.map(q => `<li>${esc(q.concepte)} · ${euros(importQuota(q, D.creditor))} <small class="muted">${esc(textMesos(q.mesos))}${q.activa === false ? ' · aturada' : ''}</small>
    <button type="button" class="btn btn-sm btn-ghost" data-q="${esc(q.id)}">Canvia</button> <button type="button" class="btn btn-sm btn-ghost" data-treu="${esc(q.id)}">Treu</button></li>`).join('')}</ul>` : '<p class="muted">Encara no té cap quota.</p>';
  dlg.innerHTML = `<form method="dialog"><div class="avis-cos"><h2>Quotes · ${esc(nom)}</h2><div data-llista>${llista()}</div>
    <h3 data-titol>Nova quota</h3><div data-camps>${campsQuota(D.creditor)}</div></div>
    <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Tanca</button><button class="btn" data-desa>Afegeix la quota</button></div></form>`;
  document.body.append(dlg);
  let editant = null;
  const tanca = () => { dlg.close(); dlg.remove(); torna(); };
  $('[data-no]', dlg).onclick = tanca;
  dlg.addEventListener('cancel', e => { e.preventDefault(); tanca(); });
  dlg.onclick = async e => {
    const c = e.target.closest('[data-q]'), t = e.target.closest('[data-treu]');
    if (c) { editant = qs.find(q => q.id === c.dataset.q); $('[data-camps]', dlg).innerHTML = campsQuota(D.creditor, editant); $('[data-titol]', dlg).textContent = 'Canvia la quota'; $('[data-desa]', dlg).textContent = 'Desa els canvis'; }
    if (t) {
      const q = qs.find(x => x.id === t.dataset.treu);
      await font.esborra('quota:' + q.id);
      qs.splice(qs.indexOf(q), 1); D.quotes.splice(D.quotes.indexOf(q), 1);
      $('[data-llista]', dlg).innerHTML = llista(); toast('Quota treta');
    }
  };
  $('form', dlg).onsubmit = async e => {
    e.preventDefault();
    const q = llegeixQuota(dlg), err = errorQuota(q);
    if (err) return avisa(err);
    const id = editant?.id || crypto.randomUUID();
    await font.desa(fila('quota:' + id, 'quota', alumneId, q));
    if (editant) Object.assign(editant, q); else { const n = { ...q, id, alumneId }; qs.push(n); D.quotes.push(n); }
    editant = null;
    $('[data-llista]', dlg).innerHTML = llista();
    $('[data-camps]', dlg).innerHTML = campsQuota(D.creditor);
    $('[data-titol]', dlg).textContent = 'Nova quota'; $('[data-desa]', dlg).textContent = 'Afegeix la quota';
    toast('Quota desada');
  };
  dlg.showModal();
}

function quotaMassiva(D, llista, progs, torna) {
  const dlg = document.createElement('dialog');
  dlg.className = 'avis';
  dlg.style.width = 'min(560px, calc(100vw - 32px))';
  dlg.innerHTML = `<form method="dialog"><div class="avis-cos"><h2>Quota per a diversos alumnes</h2>
    <label class="avis-camp">A qui<select data-qui><option value="">Tot l'alumnat (${llista.length})</option>${progs.map(p => `<option value="${esc(p)}">${esc(p)} (${llista.filter(x => (x.programes || []).includes(p)).length})</option>`).join('')}</select></label>
    <label class="chip"><input type="checkbox" data-salta checked> Salta els que ja tenen una quota amb aquest mateix concepte</label>
    ${campsQuota(D.creditor)}</div>
    <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn">Posa la quota</button></div></form>`;
  document.body.append(dlg);
  const tanca = () => { dlg.close(); dlg.remove(); };
  $('[data-no]', dlg).onclick = tanca;
  $('form', dlg).onsubmit = async e => {
    e.preventDefault();
    const q = llegeixQuota(dlg), err = errorQuota(q);
    if (err) return avisa(err);
    const qui = $('[data-qui]', dlg).value, salta = $('[data-salta]', dlg).checked;
    const dest = llista.filter(x => !qui || (x.programes || []).includes(qui))
      .filter(x => !salta || !D.quotes.some(y => y.alumneId === clauAl(x) && normalitza(y.concepte) === normalitza(q.concepte)));
    if (!dest.length) return avisa('Tots aquests alumnes ja tenen aquesta quota.');
    if (!await confirma(`Es posarà la quota «${q.concepte}» (${euros(q.import)} al mes, ${textMesos(q.mesos)}) a ${dest.length} ${dest.length === 1 ? 'alumne' : 'alumnes'}.`, { ok: 'Posa-la' })) return;
    await font.desa(dest.map(x => fila('quota:' + crypto.randomUUID(), 'quota', clauAl(x), q)));
    tanca(); toast(`Quota posada a ${dest.length} ${dest.length === 1 ? 'alumne' : 'alumnes'}`); torna();
  };
  dlg.showModal();
}

// ---------- Dades bancàries ----------
function vistaComptes(el, D, llista, alumnes, torna) {
  const obre = decodeURIComponent(location.hash.split('/')[3] || '');
  const filtre = { q: '', nomesFalta: false };
  const estatDe = m => !m?.iban ? ['Sense dades', 'warn'] : !ibanValid(m.iban) ? ['IBAN incorrecte', 'warn'] : !m.titular || !m.dataSignatura ? ['Incompletes', 'warn'] : ['Correctes', ''];
  const pinta = () => {
    const q = normalitza(filtre.q).trim();
    const vis = llista.filter(x => (!q || normalitza(x.nom).includes(q)) && (!filtre.nomesFalta || estatDe(D.mandats[clauAl(x)])[1]));
    $('[data-files]', el).innerHTML = vis.map(x => {
      const id = clauAl(x), m = D.mandats[id], [t, c] = estatDe(m);
      return `<tr><td>${esc(x.nom)}</td><td>${esc(m?.titular || '')}</td><td><small>${esc(ibanAmagat(m?.iban))}</small></td>
        <td><span class="tag ${c ? 'accent' : ''}">${t}</span></td><td><button class="btn btn-sm btn-ghost" data-edita="${esc(id)}">${m ? 'Canvia' : '+ Afegeix'}</button></td></tr>`;
    }).join('') || '<tr><td colspan="5" class="muted">Cap alumne amb aquest filtre.</td></tr>';
  };
  const bons = llista.filter(x => !estatDe(D.mandats[clauAl(x)])[1]).length;
  el.innerHTML = `<div class="card">
    <h2 style="margin-top:0">Dades bancàries i ordres de domiciliació</h2>
    <p class="muted">${bons} de ${llista.length} alumnes tenen les dades completes. Per cobrar per domiciliació cal l'IBAN, el titular i la data en què el titular va signar l'ordre de domiciliació (el mandat SEPA). Aquí no es guarda mai cap targeta.</p>
    <div class="toolbar" style="flex-wrap:wrap;gap:8px"><input type="search" placeholder="Cerca un alumne" data-q style="flex:1;min-width:180px">
      <label class="chip"><input type="checkbox" data-falta> Només els que falten</label></div>
    <div class="table-wrap"><table><thead><tr><th>Alumne</th><th>Titular</th><th>Compte</th><th>Estat</th><th></th></tr></thead><tbody data-files></tbody></table></div></div>`;
  $('[data-q]', el).oninput = e => { filtre.q = e.target.value; pinta(); };
  $('[data-falta]', el).onchange = e => { filtre.nomesFalta = e.target.checked; pinta(); };
  el.onclick = e => { const b = e.target.closest('[data-edita]'); if (b) editaMandat(D, b.dataset.edita, alumnes.get(b.dataset.edita), torna); };
  pinta();
  if (obre) editaMandat(D, obre, alumnes.get(obre), torna);
}

function editaMandat(D, alumneId, x, torna) {
  const m = D.mandats[alumneId] || {};
  const tutors = (x?.familia || []).map(t => t.nom).filter(Boolean);
  const refPerDefecte = sepaId(`${sepaId(D.creditor.nif || 'CM', 12)}-${alumneId}`);
  const dlg = document.createElement('dialog');
  dlg.className = 'avis';
  dlg.style.width = 'min(520px, calc(100vw - 32px))';
  dlg.innerHTML = `<form method="dialog"><div class="avis-cos"><h2>Dades bancàries · ${esc(x?.nom || alumneId)}</h2>
    <label class="avis-camp">Titular del compte<input type="text" data-titular value="${esc(m.titular || '')}" list="titulars-${esc(alumneId)}" required>
      <datalist id="titulars-${esc(alumneId)}">${tutors.map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
    ${tutors.length && !m.titular ? `<p class="muted" style="margin:-4px 0 8px">Família: ${tutors.map(t => `<button type="button" class="btn btn-sm btn-ghost" data-posa="${esc(t)}">${esc(t)}</button>`).join(' ')}</p>` : ''}
    <label class="avis-camp">NIF del titular<input type="text" data-nif value="${esc(m.nif || '')}"></label>
    <label class="avis-camp">IBAN<input type="text" data-iban value="${esc(ibanBonic(m.iban))}" placeholder="ES00 0000 0000 0000 0000 0000" autocomplete="off" required></label>
    <small data-ib class="muted"></small>
    <label class="avis-camp">BIC del banc (opcional)<input type="text" data-bic value="${esc(m.bic || '')}"></label>
    <h3>Ordre de domiciliació</h3>
    <label class="avis-camp">Referència<input type="text" data-ref value="${esc(m.ref || refPerDefecte)}" maxlength="35"></label>
    <label class="avis-camp">Data de signatura<input type="date" data-sig value="${esc(m.dataSignatura || '')}" max="${isoDia(new Date())}"></label>
    <p class="muted" style="font-size:.85rem">L'ordre signada (paper o PDF) l'ha de guardar el centre mentre es cobri per domiciliació.</p></div>
    <div class="avis-botons">${D.mandats[alumneId] ? '<button type="button" class="btn btn-ghost" data-esborra>Esborra</button>' : ''}<button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn">Desa</button></div></form>`;
  document.body.append(dlg);
  const tanca = () => { dlg.close(); dlg.remove(); };
  const ib = $('[data-iban]', dlg);
  const comprova = () => { const v = netIban(ib.value); $('[data-ib]', dlg).textContent = !v ? '' : ibanValid(v) ? '✓ IBAN correcte' : 'Aquest IBAN no és correcte: reviseu els números.'; };
  ib.oninput = comprova; comprova();
  $('[data-no]', dlg).onclick = tanca;
  dlg.onclick = e => { const p = e.target.closest('[data-posa]'); if (p) $('[data-titular]', dlg).value = p.dataset.posa; };
  const es = $('[data-esborra]', dlg);
  if (es) es.onclick = async () => {
    if (!await confirma('S\'esborraran les dades bancàries d\'aquest alumne. No es pot desfer.', { ok: 'Esborra', perill: true })) return;
    await font.esborra('mandat:' + alumneId); tanca(); toast('Dades bancàries esborrades'); torna();
  };
  $('form', dlg).onsubmit = async e => {
    e.preventDefault();
    const d = { titular: $('[data-titular]', dlg).value.trim(), nif: netNif($('[data-nif]', dlg).value), iban: netIban(ib.value), bic: $('[data-bic]', dlg).value.toUpperCase().trim(), ref: sepaId($('[data-ref]', dlg).value) || refPerDefecte, dataSignatura: $('[data-sig]', dlg).value, nom: x?.nom || '' };
    if (!ibanValid(d.iban)) return avisa('L\'IBAN no és correcte. Reviseu els números.');
    if (!bicValid(d.bic)) return avisa('El BIC no és correcte. Si no el sabeu, deixau-lo en blanc.');
    await font.desa(fila('mandat:' + alumneId, 'mandat', alumneId, d));
    tanca(); toast('Dades bancàries desades');
    if (location.hash.split('/')[3]) location.hash = '#/pagaments/comptes'; else torna();
  };
  dlg.showModal();
}

// ---------- Qui cobra ----------
function vistaCreditor(el, D, torna) {
  const c = D.creditor;
  el.innerHTML = `<form class="card" data-f style="max-width:720px">
    <h2 style="margin-top:0">Qui cobra</h2>
    <p class="muted">L'entitat que rep els diners (l'ajuntament, el patronat o la fundació). Les dades surten al fitxer per al banc.</p>
    <div class="grid g2">
      <label>Nom oficial<input type="text" name="nom" value="${esc(c.nom)}" required></label>
      <label>NIF<input type="text" name="nif" value="${esc(c.nif)}" required></label>
      <label>IBAN del compte on es cobra<input type="text" name="iban" value="${esc(ibanBonic(c.iban))}" required></label>
      <label>BIC (opcional)<input type="text" name="bic" value="${esc(c.bic)}"></label>
      <label>Sufix<input type="text" name="sufix" value="${esc(c.sufix || '000')}" maxlength="3" pattern="\\d{3}"><small class="muted">Normalment 000. Ho diu el banc.</small></label>
      <label>Identificador de creditor SEPA<input type="text" data-ci value="${esc(idCreditor(c.nif, c.sufix))}" readonly><small class="muted">Es calcula sol a partir del NIF i el sufix.</small></label>
    </div>
    <h3>Descomptes</h3>
    <p class="muted">Els podeu triar a cada quota.</p>
    <div data-desc></div>
    <p><button type="button" class="btn btn-sm btn-ghost" data-nou-desc>+ Afegeix un descompte</button></p>
    <div style="display:flex;justify-content:flex-end"><button class="btn">Desa</button></div></form>`;
  const desc = c.descomptes.map(d => ({ ...d }));
  const pintaDesc = () => {
    $('[data-desc]', el).innerHTML = desc.map((d, i) => `<div class="toolbar" style="gap:8px;margin:0 0 6px"><input type="text" value="${esc(d.nom)}" data-dn="${i}" style="flex:1" placeholder="Nom"><input type="number" min="0" max="100" step="0.5" value="${d.pct}" data-dp="${i}" style="width:90px"> % <button type="button" class="btn btn-sm btn-ghost" data-dt="${i}">Treu</button></div>`).join('') || '<p class="muted">Cap descompte.</p>';
  };
  pintaDesc();
  const f = $('[data-f]', el);
  f.oninput = e => {
    if (e.target.name === 'nif' || e.target.name === 'sufix') $('[data-ci]', el).value = idCreditor(f.nif.value, f.sufix.value);
    if (e.target.dataset.dn) desc[e.target.dataset.dn].nom = e.target.value;
    if (e.target.dataset.dp) desc[e.target.dataset.dp].pct = +e.target.value;
  };
  f.onclick = e => {
    if (e.target.closest('[data-nou-desc]')) { desc.push({ id: 'd' + Date.now().toString(36), nom: '', pct: 0 }); pintaDesc(); }
    const t = e.target.closest('[data-dt]'); if (t) { desc.splice(+t.dataset.dt, 1); pintaDesc(); }
  };
  f.onsubmit = async e => {
    e.preventDefault();
    const d = { nom: f.nom.value.trim(), nif: netNif(f.nif.value), iban: netIban(f.iban.value), bic: f.bic.value.toUpperCase().trim(), sufix: (f.sufix.value || '000').padStart(3, '0'), descomptes: desc.filter(x => x.nom.trim()).map(x => ({ ...x, nom: x.nom.trim() })) };
    if (!ibanValid(d.iban)) return avisa('L\'IBAN no és correcte.');
    if (!bicValid(d.bic)) return avisa('El BIC no és correcte. Si no el sabeu, deixau-lo en blanc.');
    await font.desa(fila('creditor', 'creditor', null, d));
    toast('Dades desades'); torna();
  };
}
