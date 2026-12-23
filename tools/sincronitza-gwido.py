#!/usr/bin/env python3
"""Sincronitza el calendari públic del Gwido del Conservatori de Manacor.

Descarrega els esdeveniments públics (no cal contrasenya), els classifica,
neteja les descripcions (cap nom d'alumne: vegeu sense_noms) i genera:

  data/esdeveniments.json   per a l'aplicació
  calendari.ics             tots els esdeveniments (subscripció Google Calendar)
  calendaris/<categoria>.ics un calendari per categoria (concerts, admissions…)

Ús:  python3 tools/sincronitza-gwido.py [--des 2023-09-01] [--fins 2028-08-31]
"""
import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ARREL = Path(__file__).resolve().parent.parent
GWIDO = "https://conservatoridemanacor.gwido.cat"
CALENDARIS = [2]  # calendari públic "Activitats"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
TZ = "Europe/Madrid"

# Ordre important: la primera regla que coincideix guanya.
CATEGORIES = [
    ("admissions", "Admissions i matrícula", r"matr[ií]cula|preinscripci|proves? d'acc[eé]s|admesos|adjudicaci|vacants|confirmaci[oó] de pla[cç]a|reclamacions|convocat[oò]ria extraordin|certificat"),
    ("avaluacions", "Avaluacions", r"avaluaci|recitals? 6|pre-recital|tribunal"),
    ("reunions", "Reunions", r"reuni[oó]|claustre|horaris|^(piano|piano complementari|viol[ií]|viola|violoncel|contrabaix|arpa|guitarra|flauta|flauta travessera|obo[eè]|clarinet|fagot|sax[oò]fon|trompa|trompeta|trombó|tuba|bombard[ií]|percussi[oó]|bateria|cant)\b[^-]*-\s*\S"),
    ("academic", "Curs acadèmic", r"inici (de )?classes|inici d'assajos|inici assajos|pianista acompanyant|publicaci[oó] horaris|graduaci"),
    ("formacio", "Classes magistrals i cursos", r"classes? magistrals?|masterclass|curs |taller|campus|aprendre a escoltar|audici[oó] comentada|confer[eè]ncia"),
    ("dansa", "Dansa", r"dansa|manacor ?balla|\bDA\b"),
    ("concerts", "Concerts i actuacions", r"concert|recital|audici[oó]|actuaci|jam|ensemble|banda|coral|orquestra|solistes|intercanvi|trobada"),
]
ALTRES = ("altres", "Altres")

# Privacitat: aquests fitxers són públics i no hi pot sortir el nom de cap alumne. Els programes de recitals, concerts,
# audicions i premis en porten, i el text no diu qui és alumne i qui és artista convidat: d'aquests actes només es
# publiquen títol, data, hora i lloc. També de qualsevol altre que tengui forma de programa (professor/a:, pianista…).
SENSE_PROGRAMA = {"concerts", "avaluacions"}
RE_PROGRAMA = re.compile(r"recital|audici[oó]|premis? |fi(nal)? de grau|graduaci|solistes?\b|professora?\s*:|pianista\s+acompanyant|alumn(e|a|es)\s*:", re.I)
RE_D_ALUMNES = re.compile(r"recitals? (de )?(6|fi)|pre-?recital|tribunal|audici[oó](?! comentada)|premis? (de )?fi|fi(nal)? de grau|graduaci|alumn|solistes", re.I)
# Al títol d'un acte d'alumnes, des del primer «Nom Llinatge» cap al final
RE_NOM = re.compile(r"(?:\s*[-–—:,(]|\s+(?:de|d'|amb|per|a)\b)?\s+(?!(?:Premis?|Concert|Recitals?|Audici[oó]|Fi|Final|Grau|CMM|E[EP]|PEI|M[uú]sica|Sala|Auditori|Conservatori|Convent|Escola|Esgl[eé]sia|Teatre|Banda|Coral|Orquestra)\b)[A-ZÀ-Ý][\w'’·]+\s+(?:(?:de|del|i|la)\s+)*[A-ZÀ-Ý][\w'’·]+.*$")


def sense_noms(titol, descripcio, cat):
    """(títol, descripció) que es poden publicar."""
    if cat in SENSE_PROGRAMA or RE_PROGRAMA.search(titol) or RE_PROGRAMA.search(descripcio):
        descripcio = ""
    if RE_D_ALUMNES.search(titol):
        titol = RE_NOM.sub("", titol).strip() or titol
    return titol, descripcio


# Professorat a partir de "Reunió horaris - Nom - Especialitat".
RE_REUNIO = re.compile(r"^Reuni[oó] horaris\s*-\s*(?P<nom>[^-]+?)\s*-\s*(?P<esp>.+?)$", re.I)


def baixa(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def text_quill(desc):
    """Les descripcions del Gwido són deltas de Quill en JSON: en treu el text pla."""
    if not desc:
        return ""
    try:
        ops = json.loads(desc).get("ops", [])
        txt = "".join(op.get("insert", "") for op in ops if isinstance(op.get("insert"), str))
    except (ValueError, AttributeError):
        txt = re.sub(r"<[^>]+>", " ", desc)
    return re.sub(r"\n{3,}", "\n\n", txt).strip()


def normalitza_lloc(lloc):
    l = (lloc or "").strip()
    if not l:
        return ""
    l = re.sub(r"Esgl[eè]sia", "Església", l, flags=re.I)
    if l.isupper():
        l = l.title().replace(" De ", " de ")
    fixos = {"Convent": "Convent de Manacor", "Fartàritx": "Església de Fartàritx",
             "Esglèsia de Fartàritx": "Església de Fartàritx", "Parròquia de Crist Rei": "Església de Crist Rei"}
    l = l.replace("Seu central", "Manacor")  # al Gwido la seu de Manacor es diu «Seu central»
    return fixos.get(l, l)


def categoria(titol):
    for clau, nom, patro in CATEGORIES:
        if re.search(patro, titol, re.I):
            return clau
    return ALTRES[0]


def curs_escolar(data_iso):
    d = dt.date.fromisoformat(data_iso[:10])
    any_ini = d.year if d.month >= 8 else d.year - 1
    return f"{any_ini}-{any_ini + 1}"


def esc_ics(s):
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def plega(linia):
    """Plega les línies a 75 octets (RFC 5545)."""
    b = linia.encode("utf-8")
    if len(b) <= 75:
        return linia
    trossos, actual = [], b""
    for ch in linia:
        c = ch.encode("utf-8")
        if len(actual) + len(c) > (75 if not trossos else 74):
            trossos.append(actual.decode("utf-8"))
            actual = b""
        actual += c
    trossos.append(actual.decode("utf-8"))
    return "\r\n ".join(trossos)


def ics(esdeveniments, nom):
    ara = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Conservatori de Manacor//Calendari//CA",
         "CALSCALE:GREGORIAN", "METHOD:PUBLISH", f"X-WR-CALNAME:{esc_ics(nom)}", f"X-WR-TIMEZONE:{TZ}",
         "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
         "BEGIN:VTIMEZONE", f"TZID:{TZ}",
         "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST",
         "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
         "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET",
         "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
         "END:VTIMEZONE"]
    for e in esdeveniments:
        L += ["BEGIN:VEVENT", f"UID:gwido-{e['id']}@conservatorimanacor", f"DTSTAMP:{ara}"]
        if e["totElDia"]:
            L.append("DTSTART;VALUE=DATE:" + e["inici"][:10].replace("-", ""))
            L.append("DTEND;VALUE=DATE:" + e["fi"][:10].replace("-", ""))
        else:
            f = lambda s: s.replace("-", "").replace(":", "")[:15]
            L.append(f"DTSTART;TZID={TZ}:{f(e['inici'])}")
            L.append(f"DTEND;TZID={TZ}:{f(e['fi'])}")
        L.append("SUMMARY:" + esc_ics(e["titol"]))
        if e["lloc"]:
            L.append("LOCATION:" + esc_ics(e["lloc"]))
        if e["descripcio"]:
            L.append("DESCRIPTION:" + esc_ics(e["descripcio"]))
        L.append("CATEGORIES:" + esc_ics(e["categoriaNom"]))
        L.append("END:VEVENT")
    L.append("END:VCALENDAR")
    return "\r\n".join(plega(l) for l in L) + "\r\n"


def main():
    ap = argparse.ArgumentParser()
    avui = dt.date.today()
    ap.add_argument("--des", default=f"{avui.year - 3}-09-01")
    ap.add_argument("--fins", default=f"{avui.year + 2}-08-31")
    a = ap.parse_args()

    q = urllib.parse.urlencode([("calendars[]", c) for c in CALENDARIS] + [("start", a.des), ("end", a.fins)])
    crus = baixa(f"{GWIDO}/calendari/public/events?{q}")
    festius = baixa(f"{GWIDO}/calendari/public/holidays?{q}")
    if not crus:
        sys.exit("El Gwido no ha tornat cap esdeveniment: no sobreescric res.")

    noms_cat = dict((c[0], c[1]) for c in CATEGORIES)
    noms_cat[ALTRES[0]] = ALTRES[1]
    esd = []
    for e in crus:
        titol = re.sub(r"\s+", " ", e["title"]).strip()
        inici, fi = e["start"], e.get("end") or e["start"]
        cat = categoria(titol)
        titol, descripcio = sense_noms(titol, text_quill(e.get("description")), cat)
        esd.append({
            "id": e["id"], "titol": titol, "inici": inici, "fi": fi, "totElDia": bool(e.get("allDay")),
            "lloc": normalitza_lloc(e.get("location")), "descripcio": descripcio,
            "categoria": cat, "categoriaNom": noms_cat[cat], "curs": curs_escolar(inici),
        })
    esd.sort(key=lambda x: x["inici"])

    # Períodes no lectius / setmanes especials (es mostren com a franges de fons)
    franges = {}
    for h in festius:
        if not h.get("title"):  # el Gwido marca els diumenges sense títol: no són festius
            continue
        franges.setdefault(h["title"], []).append(h["start"][:10])
    periodes_fons = []
    for titol, dies in franges.items():
        dies = sorted(set(dies))
        ini = prev = dies[0]
        for d in dies[1:] + [None]:
            if d and dt.date.fromisoformat(d) - dt.date.fromisoformat(prev) == dt.timedelta(days=1):
                prev = d
                continue
            periodes_fons.append({"titol": titol, "inici": ini, "fi": prev})
            if d:
                ini = prev = d

    # Professorat i especialitats detectats a les reunions d'horaris del curs més recent
    profes = {}
    cursos = sorted({x["curs"] for x in esd if RE_REUNIO.match(x["titol"])})
    if cursos:
        for x in esd:
            m = RE_REUNIO.match(x["titol"])
            if m and x["curs"] == cursos[-1]:
                nom = m["nom"].strip()
                esp = re.sub(r"\s+PEI$", "", m["esp"].strip())
                # Unifica variants d'un mateix nom ("Laia Queral" / "Laia Queralt")
                igual = next((n for n in profes if n.startswith(nom) or nom.startswith(n)), None)
                if igual and len(nom) > len(igual):
                    profes[nom] = profes.pop(igual)
                    igual = nom
                profes.setdefault(igual or nom, set()).add(esp)

    sortida = {
        "font": f"{GWIDO}/calendari/public/calendars?calendars%5B%5D=2",
        "actualitzat": dt.datetime.now().isoformat(timespec="minutes"),
        "categories": [{"clau": c[0], "nom": c[1]} for c in CATEGORIES] + [{"clau": ALTRES[0], "nom": ALTRES[1]}],
        "esdeveniments": esd,
        "franges": periodes_fons,
        "professoratDetectat": {"curs": cursos[-1] if cursos else None,
                                 "professors": [{"nom": n, "especialitats": sorted(e)} for n, e in sorted(profes.items())]},
    }
    (ARREL / "data").mkdir(exist_ok=True)
    resum = {c["clau"]: sum(1 for x in esd if x["categoria"] == c["clau"]) for c in sortida["categories"]}
    print(f"{len(esd)} esdeveniments ({a.des} → {a.fins}) · {len(periodes_fons)} franges · {len(profes)} professors detectats")
    print("  " + ", ".join(f"{k}: {v}" for k, v in resum.items()))
    # Si res no ha canviat, no toquem cap fitxer (així no hi ha commits buits cada dia)
    anterior = ARREL / "data/esdeveniments.json"
    if anterior.exists():
        try:
            vell = json.loads(anterior.read_text(encoding="utf-8"))
            vell.pop("actualitzat", None)
            if vell == {k: v for k, v in sortida.items() if k != "actualitzat"}:
                print("Cap canvi respecte de la darrera sincronització.")
                return
        except ValueError:
            pass
    (ARREL / "data/esdeveniments.json").write_text(json.dumps(sortida, ensure_ascii=False, indent=1), encoding="utf-8")
    (ARREL / "calendari.ics").write_text(ics(esd, "Conservatori de Manacor"), encoding="utf-8", newline="")
    dcal = ARREL / "calendaris"
    dcal.mkdir(exist_ok=True)
    for c in sortida["categories"]:
        sub = [x for x in esd if x["categoria"] == c["clau"]]
        (dcal / f"{c['clau']}.ics").write_text(ics(sub, f"Conservatori de Manacor · {c['nom']}"), encoding="utf-8", newline="")
    print("Fitxers actualitzats.")


if __name__ == "__main__":
    main()
