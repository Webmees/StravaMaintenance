#!/usr/bin/env python3
"""Bouwt public/ uit de bronbestanden van v2 plus client/. Gebruik: python3 build.py
Draai dit na elke wijziging in v2/src en commit public/ mee."""
import glob,os,shutil
root=os.path.dirname(os.path.abspath(__file__));v2=f'{root}/../v2'
read=lambda p:open(p,encoding='utf-8').read()
js='\n'.join([read(f'{root}/client/shim.js')]+[read(f) for f in sorted(glob.glob(f'{v2}/src/js/*.js'))]+[read(f'{root}/client/overrides.js')])
assert '</script' not in js
out=read(f'{v2}/src/index.template.html').replace('/*CSS*/',read(f'{v2}/src/css/app.css')).replace('/*JS*/',js)
os.makedirs(f'{root}/public',exist_ok=True)
open(f'{root}/public/index.html','w',encoding='utf-8').write(out)
for f in ('filante.jpg','rave.jpg'):shutil.copy(f'{v2}/assets/{f}',f'{root}/public/{f}')
shutil.copy(f'{root}/client/import.html',f'{root}/public/import.html')
