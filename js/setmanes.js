/* Sessions que no es fan cada setmana
 * ---------------------------------------------------------------
 * El Gwido diu «cada 4 setmanes» però no quines. Una sessió porta:
 *   s.cada  cada quantes setmanes es fa (1: totes)
 *   s.toca  un dia qualsevol (aaaa-mm-dd) d'una setmana que es fa, posat a «Edita»; buit si no se sap
 * Mentre no se sap, compta com si es fes cada setmana. Tot el que depèn de les setmanes passa per aquest fitxer. */
import { dataLocal, isoDia } from './util.js';

/* Si una vegada cau en dia no lectiu: 'es perd' (el cicle segueix el calendari) o 'passa' (es fa la setmana següent,
 * i les altres vegades no es mouen). És l'únic lloc on es decideix (amb 'passa', l'exportació al calendari
 * no sap moure aquella vegada: esdevenimentsICS, a horaris.js). */
const SI_ES_FESTIU = 'es perd';
export const TEXT_FESTIU = SI_ES_FESTIU === 'passa' ? 'Si cau en dia no lectiu, passa a la setmana següent.' : 'Si cau en dia no lectiu, aquella vegada no es fa.';

export const nCada = text => +(/(\d+)\s+setman/.exec(text || '')?.[1] || 1);
export const textCada = n => n > 1 ? `cada ${n} setmanes` : 'cada setmana';
export const senseSaber = s => s.cada > 1 && !s.toca;

// Número de setmana, de dilluns a diumenge, sense que hi compti el canvi d'hora
const setmana = iso => { const [a, m, d] = iso.split('-').map(Number); return Math.floor((Date.UTC(a, m - 1, d) / 864e5 + 3) / 7); };
const multiple = (n, de) => n % de === 0;
const fa = (iso, k) => { const d = dataLocal(iso); d.setDate(d.getDate() - 7 * k); return isoDia(d); };

// Aquella data és d'una setmana que toca? Els dies no lectius, qui ho crida ja els treu
export function tocaSetmana(s, iso, noLectius) {
  if (!(s.cada > 1) || !s.toca) return true;
  const n = setmana(iso) - setmana(s.toca);
  if (multiple(n, s.cada)) return true;
  if (SI_ES_FESTIU !== 'passa') return false;
  for (let k = 1; k < s.cada && noLectius?.has(fa(iso, k)); k++) if (multiple(n - k, s.cada)) return true;
  return false;
}
const mcd = (a, b) => b ? mcd(b, a % b) : a;
// Poden caure mai la mateixa setmana?
export function coincideixen(a, b) {
  if (!(a.cada > 1 && b.cada > 1 && a.toca && b.toca) || SI_ES_FESTIU === 'passa') return true;
  return multiple(setmana(a.toca) - setmana(b.toca), mcd(a.cada, b.cada));
}
// Sempre les mateixes setmanes?
export const mateixCicle = (a, b) => (a.cada || 1) === (b.cada || 1) && (!(a.cada > 1) || (!a.toca && !b.toca) || (!!a.toca && !!b.toca && coincideixen(a, b)));
