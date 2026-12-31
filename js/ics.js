// Generació de fitxers iCalendar (RFC 5545) i enllaços de Google Calendar
const TZ = 'Europe/Madrid';
const escICS = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

function plega(l) {
  const enc = new TextEncoder();
  if (enc.encode(l).length <= 75) return l;
  const out = [];
  let cur = '';
  for (const ch of l) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const compacta = iso => iso.replace(/[-:]/g, '').slice(0, 15);

export function generaICS(esdeveniments, nom = 'Conservatori de Manacor') {
  const ara = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Conservatori de Manacor//App//CA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escICS(nom)}`, `X-WR-TIMEZONE:${TZ}`,
    'BEGIN:VTIMEZONE', `TZID:${TZ}`,
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'END:VTIMEZONE'];
  for (const e of esdeveniments) {
    L.push('BEGIN:VEVENT', `UID:gwido-${e.id}@conservatorimanacor`, `DTSTAMP:${ara}`);
    if (e.totElDia) {
      L.push('DTSTART;VALUE=DATE:' + e.inici.slice(0, 10).replace(/-/g, ''), 'DTEND;VALUE=DATE:' + e.fi.slice(0, 10).replace(/-/g, ''));
    } else {
      L.push(`DTSTART;TZID=${TZ}:${compacta(e.inici)}`, `DTEND;TZID=${TZ}:${compacta(e.fi)}`);
    }
    if (e.rrule) L.push('RRULE:' + e.rrule);
    if (e.exdates?.length) L.push(`EXDATE;TZID=${TZ}:` + e.exdates.map(compacta).join(','));
    L.push('SUMMARY:' + escICS(e.titol));
    if (e.lloc) L.push('LOCATION:' + escICS(e.lloc));
    if (e.descripcio) L.push('DESCRIPTION:' + escICS(e.descripcio));
    if (e.categoriaNom) L.push('CATEGORIES:' + escICS(e.categoriaNom));
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(plega).join('\r\n') + '\r\n';
}

// Enllaç "Afegeix a Google Calendar" per a un esdeveniment
export function enllacGoogle(e) {
  const dates = e.totElDia
    ? `${e.inici.slice(0, 10).replace(/-/g, '')}/${e.fi.slice(0, 10).replace(/-/g, '')}`
    : `${compacta(e.inici)}/${compacta(e.fi)}`;
  const p = new URLSearchParams({ action: 'TEMPLATE', text: e.titol, dates, ctz: TZ });
  if (e.lloc) p.set('location', e.lloc);
  if (e.descripcio) p.set('details', e.descripcio.slice(0, 1500));
  return 'https://calendar.google.com/calendar/render?' + p;
}

// Enllaç per subscriure's a un .ics públic des de Google Calendar
export const subscripcioGoogle = urlIcs => 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(urlIcs.replace(/^https?:/, 'webcal:'));
