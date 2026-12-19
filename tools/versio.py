"""Posa un número de versió als fitxers CSS i JS d'index.html perquè els
navegadors no mostrin una versió antiga desada a la memòria cau."""
import hashlib, json, pathlib, re
arrel = pathlib.Path(__file__).resolve().parent.parent
idx = arrel / 'index.html'
html = idx.read_text()
v = lambda p: hashlib.sha1((arrel / p).read_bytes()).hexdigest()[:8]
for css in ('app', 'tema'):
    html = re.sub(rf'href="css/{css}\.css(\?v=\w+)?"', f'href="css/{css}.css?v={v(f"css/{css}.css")}"', html)
mapa = {f'./js/{f.name}': f'./js/{f.name}?v={v("js/" + f.name)}' for f in sorted((arrel / 'js').glob('*.js'))}
bloc = '<script type="importmap" data-versio>' + json.dumps({'imports': mapa}) + '</script>'
html = re.sub(r'\s*<script type="importmap" data-versio>.*?</script>', '', html, flags=re.S)
html = re.sub(r'<script type="module" src="js/app\.js(\?v=\w+)?"></script>', bloc + f'\n  <script type="module" src="js/app.js?v={v("js/app.js")}"></script>', html)
idx.write_text(html)
print('Versions actualitzades')
