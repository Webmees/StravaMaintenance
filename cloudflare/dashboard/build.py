#!/usr/bin/env python3
"""Bouwt public/dashboard/ uit dashboard/source.html (de pagina uit Claude) plus de eigen gegevenslaag.
Gebruik: python3 dashboard/build.py   (vanuit de map cloudflare, of ergens anders)."""
import glob,json,os,re,shutil,subprocess
here=os.path.dirname(os.path.abspath(__file__));out=os.path.join(here,'..','public','dashboard')
read=lambda p:open(p,encoding='utf-8').read()
src=read(f'{here}/source.html')
src=re.sub(r'<meta name="dash-[^"]*"[^>]*>\n?','',src)
src=src.replace('/_blob/285875b87c01867ba63d004c96f91f59','assets/alpe-dhuez-bord.jpg')
# Aanpassingen voor Cloudflare: vermogensrecords per fiets (de Worker rekent die zelf uit). Elke vervanging moet kloppen,
# anders stopt het bouwen en weet je dat de Claude-pagina is veranderd.
def vervang(tekst,oud,nieuw):
    assert tekst.count(oud)==1,'niet gevonden in de pagina: '+oud[:60]
    return tekst.replace(oud,nieuw)
src=vervang(src,'data-draw="pw-Ride"','data-draw="pw-Filante"')
src=vervang(src,'data-draw="pw-GravelRide"','data-draw="pw-Rave"')
src=vervang(src,'id="c-power-weg"','id="c-power-filante"')
src=vervang(src,'id="c-power-gravel"','id="c-power-rave"')
src=vervang(src,"sport: e.sport, type: e.best_effort_type","sport: e.sport, fiets: e.gear || null, type: e.best_effort_type")
src=vervang(src,"for (const [sport, label] of [['Ride', 'weg'], ['GravelRide', 'gravel']]) {","for (const [sport, label] of [['Filante', 'Filante'], ['Rave', 'Rave']]) {")
src=vervang(src,"rows = d.filter(r => r.sport === sport && r.watt != null)","rows = d.filter(r => r.fiets === sport && r.watt != null)")
assert '/_blob/' not in src,'er staat nog een Claude-adres in de pagina'
ds={os.path.basename(f)[:-5]:json.load(open(f,encoding='utf-8')) for f in sorted(glob.glob(f'{here}/datasets/*.json'))}
shim=read(f'{here}/shim.js').replace('DATASETS[',  'DATASETS[')
meta=json.load(open(f'{here}/meta.json',encoding='utf-8'))
data='const DATASETS='+json.dumps(ds,ensure_ascii=False)+';\n'
assert '</script' not in shim and '</script' not in data
page=f'''<!doctype html>
<html lang="{meta.get('lang','nl')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{meta['title']}</title>
<style>
{read(f'{here}/host.css')}</style>
<script src="d3.min.js"></script>
<script>
{data}{shim}</script>
</head>
<body>
<div id="dash-msg" hidden></div>
{src}
</body>
</html>
'''
os.makedirs(f'{out}/assets',exist_ok=True)
open(f'{out}/index.html','w',encoding='utf-8').write(page)
shutil.copy(f'{here}/alpe-dhuez-bord.jpg',f'{out}/assets/alpe-dhuez-bord.jpg')
if not os.path.exists(f'{out}/d3.min.js'):
    shutil.copy(f'{here}/d3.min.js',f'{out}/d3.min.js')
print('gebouwd:',f'{out}/index.html',len(page),'bytes')
