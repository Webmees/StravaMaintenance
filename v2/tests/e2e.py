"""Playwright e2e tegen de mock. Gebruik: python3 tests/e2e.py [pad-naar-index.html]"""
import asyncio,sys,os,shutil
from playwright.async_api import async_playwright
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out='/tmp/v2shots';os.makedirs(out,exist_ok=True)
for f in ('filante.jpg','rave.jpg'):shutil.copy(f'{root}/assets/{f}',f'{root}/dist/{f}')
target=sys.argv[1] if len(sys.argv)>1 else f'{root}/dist/index.html'
fails=[]
def check(c,msg):
    print(('OK  ' if c else 'FAIL'),msg)
    if not c:fails.append(msg)
async def newpage(b,vp,mock=True,extra=''):
    ctx=await b.new_context(viewport=vp,locale='nl-NL')
    await ctx.add_init_script(path=f'{root}/tests/mock.js')
    pg=await ctx.new_page();errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'fonts.g' not in m.text and 'Failed to load resource' not in m.text else None)
    await pg.goto('file://'+target);await pg.wait_for_timeout(900)
    return ctx,pg,errs
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        for name,vp in [('phone',{'width':390,'height':844}),('desk',{'width':1280,'height':900})]:
            ctx,pg,errs=await newpage(b,vp)
            tag=os.path.basename(os.path.dirname(target))
            await pg.screenshot(path=f'{out}/{tag}-{name}-1.png',full_page=True)
            sw=await pg.evaluate('document.documentElement.scrollWidth');check(sw<=vp['width'],f'{name}: geen horizontaal scrollen ({sw})')
            await pg.get_by_text('Bekijk fiets').nth(1).click();await pg.wait_for_timeout(400)
            await pg.screenshot(path=f'{out}/{tag}-{name}-2.png',full_page=True)
            first=await pg.locator('.item').first.inner_text()
            await pg.locator('.item').first.click();await pg.wait_for_timeout(300)
            await pg.screenshot(path=f'{out}/{tag}-{name}-3.png',full_page=True)
            sw=await pg.evaluate('document.documentElement.scrollWidth');check(sw<=vp['width'],f'{name}: onderdeel past ({sw})')
            # terug met actief invoerveld (mobiel)
            if name=='phone':
                await pg.locator('details summary').first.click()
                await pg.get_by_label('Merk en model').focus()
                await pg.locator('.back').click();await pg.wait_for_timeout(300)
                check(await pg.locator('.item').count()>0,'phone: terugpijl werkt met actief veld')
                await pg.locator('.item').first.click();await pg.wait_for_timeout(200)
            await pg.locator('details summary').first.click()
            await pg.get_by_label('Merk en model').fill('Shimano CN-M8100 12-speed')
            await pg.get_by_label('Prijs (€)',exact=True).fill('39.95')
            await pg.get_by_label('Winkel of link').fill('https://www.futurumshop.nl/x')
            await pg.get_by_label('Laatst gevonden prijs elders (€)').fill('29.5')
            await pg.get_by_label('Link winkel laatst gevonden prijs').fill('https://www.mantel.com/x')
            await pg.get_by_text('Wijzigingen opslaan').click();await pg.wait_for_timeout(500)
            txt=await pg.locator('.buy').inner_text()
            check('€' in txt and 'Laatst gevonden' in txt,f'{name}: kopen-blok toont prijzen')
            hrefs=await pg.locator('.buy a').evaluate_all('a=>a.map(x=>x.href)')
            check(any('mantel' in h for h in hrefs) and any('google' in h for h in hrefs),f'{name}: links')
            # onderhoud noteren
            await pg.locator('summary:text-is("Aanpassen")').click()
            await pg.get_by_label('Wat is er gedaan?').fill('Test');await pg.get_by_text('Onderhoud door mijzelf').click();await pg.wait_for_timeout(400)
            check('Test' in await pg.locator('.entry').first.inner_text(),f'{name}: onderhoud in logboek')
            await pg.locator('.entry .chip:text-is("Wijzig")').first.click();await pg.wait_for_timeout(200)
            await pg.screenshot(path=f'{out}/{tag}-{name}-edit.png',full_page=True)
            await pg.locator('.entry input[type=text]').fill('Aangepast');await pg.locator('.entry select').select_option('specialist')
            await pg.locator('.entry .btn.main').click();await pg.wait_for_timeout(400)
            e=await pg.locator('.entry').first.inner_text()
            check('Aangepast' in e and 'specialist' in e,f'{name}: onderhoud aangepast')
            await pg.locator('.entry .chip:text-is("Wijzig")').first.click();await pg.locator('.entry .btn:text-is("Verwijderen")').click();await pg.locator('.entry .btn:text-is("Tik nogmaals om te verwijderen")').click();await pg.wait_for_timeout(400)
            check('Aangepast' not in await pg.locator('#view').inner_text(),f'{name}: onderhoud verwijderd')
            await pg.screenshot(path=f'{out}/{tag}-{name}-4.png',full_page=True)
            # terug naar fietslijst
            if name=='phone':
                await pg.locator('.back').click();await pg.wait_for_timeout(300)
            for label in ('Prijsoverzicht','Onderhoud','Ritten met deze fiets'):
                s=pg.locator(f'summary:text-is("{label}")')
                if await s.count():await s.first.click();await pg.wait_for_timeout(300)
            await pg.screenshot(path=f'{out}/{tag}-{name}-5.png',full_page=True)
            cheap=await pg.locator('.prc .cheap').count()
            check(cheap>=1,f'{name}: goedkopere prijs rood ({cheap})')
            # jaar en aantal chips
            yr=await pg.locator('.chip.on').all_inner_texts()
            import datetime
            check(str(datetime.date.today().year) in ' '.join(yr),f'{name}: huidig jaar gekozen')
            # regenkilometers bij de ritten volgen het gekozen jaar (de proefritten zijn uit 2026)
            await pg.locator('.chip:text-is("2026")').first.click();await pg.wait_for_timeout(600)
            txt=await pg.locator('details:has(summary:text-is("Ritten met deze fiets"))').last.inner_text()
            check('km in de regen in 2026' in txt,f'{name}: regen per jaar bij ritten')
            check('🌧' in txt,f'{name}: regenwolkje bij natte rit')
            check(not errs,f'{name}: geen fouten {errs}')
            await ctx.close()
        # foto-popup
        ctx,pg,errs=await newpage(b,{'width':1280,'height':900})
        await pg.locator('.hero.photo').first.click();await pg.wait_for_timeout(200)
        check(await pg.locator('#lightbox').count()==1,'popup opent')
        await pg.mouse.click(5,5);await pg.wait_for_timeout(200)
        check(await pg.locator('#lightbox').count()==0,'popup sluit naast foto')
        await pg.locator('.hero.photo').first.click();await pg.keyboard.press('Escape');await pg.wait_for_timeout(150)
        check(await pg.locator('#lightbox').count()==0,'popup sluit met Escape')
        # prijscontrole
        await pg.get_by_text('Controleer prijzen nu').click();await pg.wait_for_timeout(800)
        st=await pg.evaluate('JSON.stringify(Object.values(window.__store).map(d=>[d.bprice,d.bshop]))')
        check('print' not in st,'prijscontrole weigert printlink')
        check('Prijzen gecontroleerd' in await pg.locator('#view').inner_text(),'prijscontrole melding')
        # agenda: twee schermen, een schrijver
        await ctx.close()
        # twee pagina's in een context delen geen store; test de lease logica op een pagina met 'andere' schrijver
        ctx,pg,errs=await newpage(b,{'width':1280,'height':900})
        await pg.evaluate("window.__store._cal={on:true};S.calCfg={on:true};window.__store._lease={by:'ander',until:Date.now()+60000}")
        await pg.evaluate("syncAll(true)");await pg.wait_for_timeout(2500)
        creates=await pg.evaluate("(window.__log||[]).filter(x=>x.startsWith('create_event')).length")
        check(creates==0,f'agenda: geen schrijven als een ander scherm de lease heeft ({creates})')
        await pg.evaluate("window.__store._lease={by:'ander',until:Date.now()-1000}")
        await pg.evaluate("S.lastSync=0;syncAll(true)");await pg.wait_for_timeout(3500)
        creates=await pg.evaluate("(window.__log||[]).filter(x=>x.startsWith('create_event')).length")
        n=await pg.evaluate("S.parts.filter(p=>S.bikes.some(b=>b.id===p.bike)).length")
        calcount=await pg.evaluate("Object.values(window.__store).filter(d=>d.cal).length")
        check(creates==calcount and creates>0,f'agenda: precies een afspraak per onderdeel ({creates} van {calcount})')
        await pg.evaluate("S.lastSync=0;syncAll(true)");await pg.wait_for_timeout(3500)
        c2=await pg.evaluate("(window.__log||[]).filter(x=>x.startsWith('create_event')).length")
        check(c2==creates,'agenda: tweede ronde maakt geen dubbelen')
        check(not errs,f'agenda: geen fouten {errs}')
        await ctx.close()
        await b.close()
    print('FAILS',fails);sys.exit(1 if fails else 0)
asyncio.run(main())
