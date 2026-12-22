import { $, esc, dades, isoDia, dataLocal, dataLlarga, hora, fitxa, colorPrograma, quadreBloc, modal, DIES_LLARGS, MESOS, activitatDe } from './util.js';
import { carregaModel, actiu, hhmm, titolSessio, obreSessio, finestraSubstitucio } from './horaris.js';
import { carregaEsdeveniments, properes, obreEsdeveniment } from './calendari.js';
import { resumErrors } from './revisio.js';
import { carrega as carregaAssistencia } from './assistencia.js';
import { justificacionsPendents } from './absencies.js';
import { enllacosDrive } from './drive.js';
import { alumnes as baseAlumnes } from './alumnat.js';

/* Portada de l'equip directiu: «Avui al centre»
 * ---------------------------------------------------------------
 * El que es demana a recepció, sense res més:
 *  · quatre xifres (classes, aules lliures, absències avisades i coses per revisar)
 *  · què hi ha a cada aula ara mateix (o mitja hora abans o després, amb les fletxes)
 *  · qui ha de venir avui i, a cada un, «Falta avui» (classes afectades i qui hi ha lliure)
 *  · les properes activitats del calendari
 * Quan ja no queden classes, ho diu («Centre tancat») i mostra el proper dia amb classe.
 * Per trobar algú hi ha el cercador de dalt, igual a totes les pàgines.
 */

const diaSet = iso => (dataLocal(iso).getDay() + 6) % 7;
const minAra = () => { const a = new Date(); return a.getHours() * 60 + a.getMinutes(); };
const plural = (n, u, p) => `${n} ${n === 1 ? u : p}`;
// Les sessions d'un dia (lectives i no lectives) i el primer dia amb classes a partir d'avui
function sessionsDia(M, iso) {
  if (M.noLectius.get(iso)) return [];
  const d = diaSet(iso);
  return M.sessions.filter(s => s.dia === d && actiu(s, iso, M));
}
function diaAMostrar(M) {
  const avui = isoDia(new Date()), ara = minAra();
  // Avui, mentre hi quedin classes; si ja han acabat totes, el proper dia que n'hi hagi
  if (sessionsDia(M, avui).some(s => s.tipus === 'l' && s.fi > ara)) return avui;
  for (let i = 1; i <= 45; i++) {
    const iso = isoDia(new Date(Date.now() + i * 864e5));
    if (iso > M.curs.fi) break;
    if (sessionsDia(M, iso).some(s => s.tipus === 'l')) return iso;
  }
  return null;
}
const nomDia = iso => {
  const d = dataLocal(iso), avui = isoDia(new Date()), dema = isoDia(new Date(Date.now() + 864e5));
  return iso === avui ? 'avui' : iso === dema ? 'demà' : `${DIES_LLARGS[d.getDay()]} ${d.getDate()} ${/^[aeiou]/.test(MESOS[d.getMonth()]) ? "d'" : 'de '}${MESOS[d.getMonth()]}`;
};

const majuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
const fletxa = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const MAX_PROFS = 12;

export async function vistaPortadaAdmin(main, P) {
  const [centre, M, cal] = await Promise.all([dades('centre'), carregaModel().catch(() => null), carregaEsdeveniments()]);
  const [R, A] = await Promise.all([
    resumErrors().catch(e => { console.error(e); return null; }),
    carregaAssistencia().catch(() => null),
  ]);
  const avui = isoDia(new Date());
  const h = new Date().getHours();
  const nomP = (P?.nom || '').split(' ')[0];
  const rellotgeText = () => `${majuscula(dataLlarga(avui))} · ${hhmm(minAra())}`;
  const cap = `<header class="page-head pt-cap"><div><h1>${h < 14 ? 'Bon dia' : h < 21 ? 'Bon horabaixa' : 'Bona nit'}${nomP ? ', ' + esc(nomP) : ''}</h1>
      <p data-pt-rellotge>${rellotgeText()}</p></div>
      <button type="button" class="link pt-xifres-b" data-pt-xifres>Xifres del curs</button></header>`;
  const lligaCap = () => { $('[data-pt-xifres]', main).onclick = () => xifresDelCurs(centre, cal); };

  // Sense horaris no hi ha visió del dia: s'explica com tenir-los
  if (!M) {
    main.innerHTML = `<div class="portada">${cap}
      <div class="card empty"><h2>Encara no hi ha els horaris del Gwido</h2>
        <p>Amb els horaris, aquí veureu cada dia quines aules estan ocupades, qui ha de venir i on és cada grup.</p>
        <a class="btn" href="#/horaris">Horaris i aules</a></div></div>`;
    return lligaCap();
  }

  const dia = diaAMostrar(M);
  const esAvui = dia === avui;
  const totes = dia ? sessionsDia(M, dia) : [];
  const classes = totes.filter(s => s.tipus === 'l').sort((a, b) => a.ini - b.ini || titolSessio(a).localeCompare(titolSessio(b), 'ca'));
  const primera = classes.length ? Math.min(...classes.map(s => s.ini)) : 0;
  const darrera = classes.length ? Math.max(...classes.map(s => s.fi)) : 0;
  const obert = m => esAvui && m >= primera && m < darrera;
  // Hora que mostra el mapa d'aules: ara (si el centre és obert) o el començament de les classes
  let segueixAra = obert(minAra());
  let t = segueixAra ? minAra() : primera;
  const quin = nomDia(dia || avui); // «avui», «demà» o «divendres 8 de gener»

  // ---------- Professorat que ha de venir ----------
  const perProf = new Map();
  for (const s of totes) {
    if (!s.profId || !M.profs[s.profId]) continue;
    const p = perProf.get(s.profId) || { id: s.profId, nom: M.profs[s.profId].complet || M.profs[s.profId].nom, ini: s.ini, fi: s.fi, aules: new Set() };
    p.ini = Math.min(p.ini, s.ini); p.fi = Math.max(p.fi, s.fi);
    if (M.espais[s.espaiId]) p.aules.add(M.espais[s.espaiId].nom);
    perProf.set(s.profId, p);
  }
  const profs = [...perProf.values()].sort((a, b) => a.ini - b.ini || a.nom.localeCompare(b.nom, 'ca'));
  const alCentre = p => esAvui && p.ini <= minAra() && minAra() < p.fi;

  // ---------- Absències i coses per revisar ----------
  const idsAlumnes = new Set(classes.flatMap(s => s.alumnes || []));
  const nAvisades = A ? new Set(A.previstes.filter(p => idsAlumnes.has(p.alumneId) && p.des <= dia && dia <= (p.fins || p.des)).map(p => p.alumneId)).size : 0;
  const nErr = R?.total || 0, nJustif = A ? justificacionsPendents(A).length : 0;

  // ---------- Aules del dia ----------
  const seu = M.seuPrincipal;
  const aules = [...new Set(totes.map(s => s.espaiId).filter(id => M.espais[id]))].map(id => M.espais[id])
    .sort((a, b) => (a.edifici !== seu) - (b.edifici !== seu) || a.edifici.localeCompare(b.edifici, 'ca') || a.nom.localeCompare(b.nom, 'ca', { numeric: true }));
  const edificis = [...new Set(aules.map(a => a.edifici))];
  const enMarxa = m => totes.filter(s => s.ini <= m && m < s.fi);
  const nLliures = m => aules.length - new Set(enMarxa(m).map(s => s.espaiId).filter(id => M.espais[id])).size;
  const aula = a => {
    const l = totes.filter(s => s.espaiId === a.id).sort((x, y) => x.ini - y.ini);
    const ara = l.filter(s => s.ini <= t && t < s.fi), s = ara[0];
    if (!s) {
      const seg = l.find(x => x.ini > t);
      return `<a class="pt-aula lliure" href="#/horaris/espai/${encodeURIComponent(a.id)}"><span class="pt-aula-n">${esc(a.nom)}</span>
        <strong>Lliure</strong><small>${seg ? `fins a les ${hhmm(seg.ini)}` : 'la resta del dia'}</small></a>`;
    }
    const prg = s.tipus === 'l' ? s.grup?.programa : '';
    const qui = M.profs[s.profId]?.nom || M.equips[s.equipId]?.nom || '';
    // Les individuals porten el nom de l'alumne: a l'aula interessa primer què s'hi fa
    const que = s.tipus === 'l' && !s.grup.permanent ? s.grup.assig : titolSessio(s);
    return `<button type="button" class="pt-aula${prg ? ' de-prg' : ''}" data-ses="${esc(s.id)}"${prg ? ` style="--pc:${colorPrograma(prg)}"` : ''}>
        <span class="pt-aula-n">${esc(a.nom)}${ara.length > 1 ? ` (+${ara.length - 1})` : ''}</span>
        <strong>${esc(que)}</strong><small>${[esc(qui), `fins a les ${hhmm(s.fi)}`].filter(Boolean).join('<br>')}</small></button>`;
  };
  const mapa = () => edificis.map(e => `${edificis.length > 1 ? `<h3 class="pt-edifici">${esc(e)}</h3>` : ''}
      <div class="pt-aules">${aules.filter(a => a.edifici === e).map(aula).join('')}</div>`).join('');

  // ---------- Rajoles ----------
  const rajola = (cls, href, etiqueta, valor, sub) => `<a href="${href}" class="pt-k ${cls}"><span class="pt-k-l">${etiqueta}</span><b>${valor}</b><small>${sub}</small></a>`;
  const rajoles = () => {
    const ara = minAra(), o = obert(ara), n = o ? enMarxa(ara).filter(s => s.tipus === 'l').length : 0;
    const acaben = n ? Math.min(...enMarxa(ara).filter(s => s.tipus === 'l').map(s => s.fi)) : 0;
    const seg = classes.find(s => s.ini > ara);
    return [
      o ? rajola('k1', '#/horaris', 'Classes ara mateix', n, n ? `la primera acaba a les ${hhmm(acaben)}` : seg ? `la propera, a les ${hhmm(seg.ini)}` : 'ja no n\'hi ha més')
        : rajola('k1', '#/horaris', !dia ? 'Classes' : quin.length > 6 ? 'Proper dia de classe' : `Classes ${quin}`, classes.length, dia ? `comencen a les ${hhmm(primera)}` : 'cap dia a la vista'),
      rajola('k2', '#/horaris/lliures', 'Aules lliures', dia ? nLliures(t) : '—', dia ? `de ${aules.length}, a les ${hhmm(t)}` : ''),
      rajola('k3', '#/absencies', nAvisades === 1 ? 'Absència avisada' : 'Absències avisades', nAvisades, `per les famílies, ${quin}`),
      nJustif && !nErr ? rajola('k4', '#/absencies', 'Coses per revisar', nJustif, plural(nJustif, 'justificació', 'justificacions').replace(/^\d+ /, 'a Avisos de famílies: '))
        : rajola('k4', '#/revisio', nErr === 1 ? 'Cosa per revisar' : 'Coses per revisar', nErr, nErr ? 'a Errors de dades' : 'tot al dia'),
    ].join('');
  };

  // ---------- Professorat i activitats ----------
  const filaProf = p => {
    const l = [...p.aules].sort((a, b) => a.localeCompare(b, 'ca', { numeric: true }));
    return `<li><span class="fila-t"><strong>${fitxa('professor', p.id, p.nom)}</strong>
        <small>${[esc(l.slice(0, 2).join(', ')) + (l.length > 2 ? ` i ${l.length - 2} més` : ''), `${hhmm(p.ini)} – ${hhmm(p.fi)}`].filter(Boolean).join(' · ')}</small></span>
      <button type="button" class="btn btn-ghost" data-falta="${esc(p.id)}" aria-label="${esc(p.nom)}: ${esAvui ? 'falta avui' : 'faltarà'}">${esAvui ? 'Falta avui' : 'Faltarà'}</button></li>`;
  };
  const evs = properes(cal, 5);
  const filaEv = e => {
    const d = e.inici.slice(0, 10) < avui ? avui : e.inici.slice(0, 10);
    return `<li><span class="fila-t"><button type="button" class="lk" data-ev="${esc(e.id)}"><strong>${esc(e.titol)}</strong></button>
      <small>${[majuscula(nomDia(d)), e.totElDia || e.inici.slice(0, 10) < avui ? 'tot el dia' : hora(e.inici), esc((e.lloc || '').replace(/, Manacor$/, ''))].filter(Boolean).join(' · ')}</small></span></li>`;
  };
  const motiuTancat = M.noLectius.get(avui);
  const tornen = dia ? `Les classes ${esAvui ? 'comencen avui' : 'tornen ' + quin}, a les ${hhmm(primera)}.` : 'No hi ha classes en les properes setmanes.';

  const quantsProfs = () => { const n = profs.filter(alCentre).length; return n ? `${n} al centre` : plural(profs.length, 'professor/a', 'en total'); };
  main.innerHTML = `<div class="portada">${cap}
    <div class="pt-ks" data-pt-ks>${rajoles()}</div>
    <div class="pt-tancat" data-pt-tancat${obert(minAra()) ? ' hidden' : ''}><strong>Centre tancat${motiuTancat ? `: ${esc(motiuTancat)}` : ' ara'}.</strong> ${tornen}</div>
    <div class="pt-cos">
      <div class="pt-col">
        ${!dia ? '' : quadreBloc(esAvui ? 'Què hi ha a les aules' : `Què hi haurà a les aules ${quin}`, `<div data-pt-mapa>${mapa()}</div>`, { dreta: `<span class="pt-hora">
            <button type="button" class="btn btn-ghost" data-pt-ara hidden>Ara</button>
            <button type="button" class="pt-pas" data-pas="-30" aria-label="Mitja hora abans">${fletxa('M15 6l-6 6 6 6')}</button><b data-pt-etiq aria-live="polite"></b>
            <button type="button" class="pt-pas" data-pas="30" aria-label="Mitja hora després">${fletxa('M9 6l6 6-6 6')}</button></span>` })}
        ${quadreBloc('Properes activitats', evs.length ? `<ul class="files">${evs.map(filaEv).join('')}</ul>` : '<p class="muted">No hi ha activitats properes.</p>', { dreta: '<a href="#/calendari">Calendari</a>' })}
      </div>
      ${!dia ? '' : quadreBloc(esAvui ? 'Professorat d\'avui' : `Professorat ${/^[aeiou]/.test(quin) ? "d'" : 'de '}${quin}`, `<ul class="files">${profs.slice(0, MAX_PROFS).map(filaProf).join('')}</ul>
        ${profs.length > MAX_PROFS ? `<ul class="files" data-pt-resta hidden>${profs.slice(MAX_PROFS).map(filaProf).join('')}</ul><button type="button" class="btn btn-ghost pt-mes" data-pt-mes>Mostra'n ${profs.length - MAX_PROFS} més</button>` : ''}`,
        { dreta: `<small data-pt-nprofs>${quantsProfs()}</small>` })}
    </div></div>`;

  lligaCap();
  const pintaMapa = () => {
    if (!dia) return;
    $('[data-pt-mapa]', main).innerHTML = mapa();
    $('[data-pt-ks]', main).innerHTML = rajoles();
    $('[data-pt-etiq]', main).textContent = segueixAra ? `Ara · ${hhmm(t)}` : hhmm(t);
    $('[data-pt-ara]', main).hidden = segueixAra || !obert(minAra());
    $('[data-pas="-30"]', main).disabled = t <= primera;
    $('[data-pas="30"]', main).disabled = t + 15 >= darrera;
  };
  pintaMapa();
  // Si la pàgina queda oberta, l'hora i les aules es mantenen al dia
  const arrel = $('.portada', main);
  const rellotge = setInterval(() => {
    if (!document.body.contains(arrel)) return clearInterval(rellotge);
    const ara = minAra();
    // Canvi de dia, o ja han acabat les classes d'avui: tota la pàgina de nou
    if (isoDia(new Date()) !== avui || diaAMostrar(M) !== dia) { clearInterval(rellotge); return vistaPortadaAdmin(main, P); }
    $('[data-pt-rellotge]', main).textContent = rellotgeText();
    if (segueixAra) t = ara; else if (!$('[data-pt-tancat]', main).hidden && obert(ara)) { segueixAra = true; t = ara; }
    $('[data-pt-tancat]', main).hidden = obert(ara);
    if (dia) { $('[data-pt-nprofs]', main).textContent = quantsProfs(); pintaMapa(); }
  }, 60e3);

  main.onclick = e => {
    const f = e.target.closest('[data-falta]');
    if (f) return finestraSubstitucio(M, f.dataset.falta, dia);
    const pas = e.target.closest('[data-pas]');
    if (pas) {
      // De mitja en mitja hora en punt, sense sortir de l'horari del dia
      const n = Number(pas.dataset.pas), m = n > 0 ? Math.floor(t / 30) * 30 + 30 : Math.ceil(t / 30) * 30 - 30;
      t = Math.max(primera, Math.min(darrera - 15, m)); segueixAra = false;
      return pintaMapa();
    }
    if (e.target.closest('[data-pt-ara]')) { t = minAra(); segueixAra = true; return pintaMapa(); }
    const mes = e.target.closest('[data-pt-mes]');
    if (mes) { $('[data-pt-resta]', main).hidden = false; mes.remove(); return; }
    const s = e.target.closest('[data-ses]');
    if (s) { const x = totes.find(y => y.id === s.dataset.ses); if (x) obreSessio(x, x.tipus === 'nl' ? 'professor' : 'espai', M, dia); return; }
    const ev = e.target.closest('[data-ev]');
    if (ev) obreEsdeveniment(cal.tots.find(x => String(x.id) === ev.dataset.ev), cal, () => vistaPortadaAdmin(main, P));
  };
}

// Les xifres del curs (abans a la portada): matrícula, programes, grups i on som del curs
async function xifresDelCurs(centre, cal) {
  const [grups, esp, ens] = await Promise.all([dades('grups'), dades('especialitats'), dades('ensenyaments')]);
  const nProgrames = ens.families.reduce((s, f) => s + (f.programes || []).filter(p => !p.inactiu).length + Object.values(f.plans || {}).reduce((t, cs) => t + Object.keys(cs).length, 0), 0);
  let nLocals = 0;
  try { nLocals = (await baseAlumnes.tots()).filter(a => a.estat !== 'baixa').length; } catch { /* sense IndexedDB */ }
  const ocupacio = grups.grups.reduce((s, g) => s + g.alumnes, 0) / grups.grups.reduce((s, g) => s + g.places, 0);
  const max = Math.max(...centre.evolucioAlumnes.map(e => e.alumnes));
  const periodes = centre.periodesAvaluacio.filter(p => p.curs === centre.curs.nom);
  const xifra = (href, n, txt) => `<a class="pt-xifra" href="${href}" data-close><b>${n}</b><span>${txt}</span></a>`;
  const avui = new Date(); avui.setHours(0, 0, 0, 0);
  const dm = d => `${d.getDate()}/${d.getMonth() + 1}`;
  modal(`<div class="xc"><span class="eyebrow">Curs ${esc(centre.curs.nom)}</span><h2 style="margin:.2em 0 .7em">Xifres del curs</h2>
    <div class="pt-xifres">
      ${xifra('#/alumnat', centre.curs.alumnesActuals, `alumnes matriculats (Gwido)${nLocals ? ` · ${nLocals} a la base local` : ''}`)}
      ${xifra('#/ensenyaments', nProgrames, `programes i cursos · ${esp.especialitats.filter(e => !activitatDe(e.nom)).length} especialitats`)}
      ${xifra('#/grups', grups.grups.length, `grups · ${Math.round(ocupacio * 100)}% de places ocupades`)}
      ${xifra('#/calendari', cal.tots.filter(e => e.curs === centre.curs.nom).length, "activitats al calendari d'aquest curs")}
    </div>
    <section class="xc-sec"><h3>On som del curs</h3>
      <ul class="xc-tl">${periodes.map(p => {
        const ini = dataLocal(p.inici), fi = dataLocal(p.fi);
        const pct = Math.max(0, Math.min(1, (avui - ini) / (fi - ini)));
        const dies = Math.round((ini - avui) / 864e5);
        const [cls, estat] = avui > fi ? ['fet', 'Acabat'] : avui < ini ? ['ve', dies === 1 ? 'Demà' : `D'aquí ${dies} dies`] : ['ara', `En curs · ${Math.round(pct * 100)}%`];
        return `<li class="${cls}"><span class="xc-nom">${esc(p.nom)}</span><span class="xc-dates">${dm(ini)} – ${dm(fi)}</span><div class="bar"><i style="width:${pct * 100}%"></i></div><span class="xc-estat">${estat}</span></li>`;
      }).join('')}</ul></section>
    <section class="xc-sec"><h3>Evolució de la matrícula</h3>
      <div class="barres xc-barres" role="img" aria-label="Alumnes per curs, de ${centre.evolucioAlumnes[0].curs} a ${centre.evolucioAlumnes.at(-1).curs}">
        ${centre.evolucioAlumnes.map((e, i, a) => `<div class="barra${i === a.length - 1 ? ' actual' : ''}" title="${e.curs}: ${e.alumnes} alumnes">
          <strong>${e.alumnes}</strong><i style="height:calc((100% - 44px) * ${(e.alumnes / max).toFixed(3)})"></i><span>${e.curs.slice(2, 4)}-${e.curs.slice(7)}</span></div>`).join('')}
      </div></section></div>
    <div class="toolbar" style="margin:14px 0 0">
      <a class="btn btn-ghost btn-sm" href="https://conservatoridemanacor.gwido.cat/" target="_blank" rel="noopener">Gwido ↗</a>
      <a class="btn btn-ghost btn-sm" href="https://www3.caib.es/xestibback" target="_blank" rel="noopener">GestIB ↗</a>
      ${enllacosDrive(['arrel', 'centre', 'programacions', 'avaluacio'])}
    </div>
    <div class="actions"><button class="btn" data-close>Tanca</button></div>`);
}
