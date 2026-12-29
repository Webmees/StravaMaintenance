#!/usr/bin/env python3
"""Bouwt dist/index.html uit src/. Gebruik: python3 build.py"""
import glob,os,re
root=os.path.dirname(os.path.abspath(__file__))
css=open(f'{root}/src/css/app.css').read()
js='\n'.join(open(f).read() for f in sorted(glob.glob(f'{root}/src/js/*.js')))
assert '</script' not in js
tpl=open(f'{root}/src/index.template.html').read()
out=tpl.replace('/*CSS*/',css).replace('/*JS*/',js)
os.makedirs(f'{root}/dist',exist_ok=True)
open(f'{root}/dist/index.html','w').write(out)
print('dist/index.html',len(out),'bytes')
