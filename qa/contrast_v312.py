# v3.1.2 rendered-pixel contrast + split-highlight + overflow probe (desktop/mobile x day/night)
import os, sys, io, json, statistics
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://127.0.0.1:8765/')
OUT = os.environ.get('OUT', '/tmp/contrast_v312'); os.makedirs(OUT, exist_ok=True)
R = []
def check(n, ok, d=''):
    R.append({'name': n, 'ok': bool(ok), 'detail': d}); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  ' + json.dumps(d, ensure_ascii=False)[:300]), flush=True)
def lin(v):
    v /= 255; return v / 12.92 if v <= .03928 else ((v + .055) / 1.055) ** 2.4
def L(c): return .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2])
def cr(a, b):
    la, lb = L(a), L(b); return (max(la, lb) + .05) / (min(la, lb) + .05)
def rgb(s):
    import re; m = [float(x) for x in re.findall(r'[\d.]+', s)]; return m[:3]
def measure(pg, sel, label, need, bgsel=None, inset=2, retrig=None, _try=0):
    """hide text of sel, screenshot its box, contrast of computed text color vs every rendered background pixel"""
    info = pg.evaluate('''([s]) => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); const c = getComputedStyle(e).color; e.dataset.oc = e.style.color; e.style.color = 'transparent'; e.querySelectorAll('*').forEach(x => { x.dataset.oc = x.style.color; x.style.color = 'transparent'; }); return { c, r: [r.x, r.y, r.width, r.height], op: getComputedStyle(e).opacity, rad: Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, r.height / 2) }; }''', [sel])
    x, y, w, h = info['r']; ix = max(inset, info['rad']); clip = {'x': x + ix, 'y': y + inset, 'width': max(1, w - 2 * ix), 'height': max(1, h - 2 * inset)}  # skip rounded corners + 1px border
    png = pg.screenshot(clip=clip, animations='disabled')
    pg.evaluate('''([s]) => { const e = document.querySelector(s); e.style.color = e.dataset.oc || ''; e.querySelectorAll('*').forEach(x => x.style.color = x.dataset.oc || ''); }''', [sel])
    if sel == '#toast' and not pg.evaluate('document.querySelector("#toast").classList.contains("show")') and _try < 3:
        print('  toast began hiding during capture -> retrigger', flush=True)
        if retrig: retrig()
        toast_ready(pg); return measure(pg, sel, label, need, bgsel, inset, retrig, _try + 1)
    im = Image.open(io.BytesIO(png)).convert('RGB'); px = list(im.get_flattened_data()) if hasattr(im, 'get_flattened_data') else list(im.getdata()); fg = rgb(info['c'])
    cs = sorted(cr(fg, p) for p in px); mn, p5, med = cs[0], cs[len(cs) // 20], cs[len(cs) // 2]
    check(f'{label}: rendered contrast min {mn:.2f} / p5 {p5:.2f} / median {med:.2f} (fg {info["c"]}) >= {need}', mn >= need, {'min': mn, 'p5': p5, 'med': med, 'fg': info['c'], 'op': info['op']})
    return round(mn, 2), round(p5, 2), round(med, 2)
def setnight(pg, want):
    if pg.evaluate('__mirrorDemo.night()') != want: pg.click('label.dn'); pg.wait_for_function(f'__mirrorDemo.night() === {str(want).lower()}'); pg.wait_for_timeout(500)
def toast_ready(pg, text=None):
    js = '(t) => { const e = document.querySelector("#toast"); return e.classList.contains("show") && getComputedStyle(e).opacity === "1" && (!t || e.textContent.includes(t)); }'
    pg.wait_for_function(js, arg=text, timeout=20000); pg.wait_for_timeout(250)
NUM = {}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    origin = urlparse(BASE).netloc
    for dev, vp, mob in (('desktop', {'width': 1280, 'height': 800}, False), ('mobile', {'width': 390, 'height': 844}, True)):
        for night in (False, True):
            k = f'{dev}-{"night" if night else "day"}'
            ctx = b.new_context(viewport=vp, is_mobile=mob, has_touch=mob, device_scale_factor=2 if mob else 1)
            pg = ctx.new_page(); pg.set_default_timeout(120000); errs, ext, bad = [], [], []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e)))
            pg.on('request', lambda r: ext.append(r.url) if urlparse(r.url).netloc not in (origin, '') and not r.url.startswith('data:') and not r.url.startswith('blob:') else None)
            pg.on('requestfailed', lambda r: bad.append(r.url)); pg.on('response', lambda r: bad.append(f'{r.status} {r.url}') if r.status >= 400 else None)
            pg.goto(BASE + '?t=' + str(os.getpid()), wait_until='load'); pg.wait_for_function('window.__mirrorDemo && window.__mirrorDemo.ready'); pg.evaluate('__mirrorDemo.skipIntro()'); pg.wait_for_timeout(800)
            setnight(pg, night); n = NUM.setdefault(k, {})
            # real flow: lamp -> pills go syncing; capture real computed colour while syncing
            pg.click('[data-tab=op]'); pg.click('[data-q=lamp]')
            pg.wait_for_function('!!document.querySelector(".pill[data-st=syncing]")', timeout=20000)
            real = pg.evaluate('(() => { const p = document.querySelector(".pill[data-st=syncing]"); return [getComputedStyle(p.querySelector("b")).color, getComputedStyle(p).backgroundColor]; })()')
            check(f'{k}: real lamp flow reaches 同步中, colours {real}', (night and real[0] == 'rgb(255, 180, 84)') or (not night and real[0] == 'rgb(124, 45, 18)'), real)
            toast_ready(pg); n['toast'] = measure(pg, '#toast', f'{k}: Toast (lamp)', 10, inset=3, retrig=lambda: pg.click('[data-view=iso]'))
            if not mob or True:
                pg.wait_for_function('!document.querySelector(".pill[data-st=syncing]")', timeout=30000)
            # force 同步中 on the phone pill (same CSS) and sample over the live 3D background
            pg.evaluate('document.querySelector(".pill[data-pill=phone]").dataset.st = "syncing"'); pg.wait_for_timeout(350)
            n['syncing'] = measure(pg, '.pill[data-pill=phone] b', f'{k}: 同步中 pill text', 7, inset=0)
            pg.evaluate('document.querySelector(".pill[data-pill=phone]").dataset.st = "done"')
            n['vlab'] = measure(pg, '.tools .vlab', f'{k}: 视角 label capsule', 4.5, inset=3)
            n['brand'] = measure(pg, '.brand b', f'{k}: brand title', 4.5, inset=0)
            h = pg.evaluate('document.querySelector("#dim").getBoundingClientRect().height'); n['dim'] = h
            small = pg.evaluate('[...document.querySelectorAll("button,input,label.dn,select")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== "hidden" && r.height < 24; }).map(e => e.outerHTML.slice(0, 60))')
            check(f'{k}: #dim height {h}px == 28 and visible controls < 24px: {len(small)}', h >= 28 and not small, small)
            # auto day/night scenario toast
            pg.click('[data-tab=scene]'); pg.click('[data-scn=home]' if not night else '[data-scn=work]')
            toast_ready(pg, '场景自动切换')
            tr = pg.evaluate('(() => { const r = document.querySelector("#toast").getBoundingClientRect(); return [r.top, r.left, r.right, r.bottom]; })()')
            flipped = pg.evaluate('__mirrorDemo.night()')
            check(f'{k}: scenario auto-switched to {"night" if flipped else "day"}', flipped != night, flipped)
            n['toast_auto'] = measure(pg, '#toast', f'{k}: Toast (场景自动切{"夜间" if flipped else "日间"})', 10, inset=3)
            if mob: pg.screenshot(path=os.path.join(OUT, f'{k}-auto-toast.png'))
            if mob: check(f'{k}: mobile Toast top == 100px, rect {tr}', abs(tr[0] - 100) < 1, tr)
            setnight(pg, night)
            # split highlight
            pg.click('[data-view=split]'); pg.wait_for_timeout(800); pg.mouse.move(2, 2); pg.wait_for_timeout(400)
            st = pg.evaluate('[...document.querySelectorAll("[data-view]")].map(b => [b.dataset.view, b.getAttribute("aria-pressed"), getComputedStyle(b).backgroundColor])')
            ok = pg.evaluate('__mirrorDemo.split()') and [s[0] for s in st if s[1] == 'true'] == ['split'] and st[3][2] == ('rgb(102, 224, 255)' if night else 'rgb(26, 166, 201)')
            check(f'{k}: split active -> only 双视角分屏 pressed + highlighted', ok, st)
            if dev == 'desktop': pg.screenshot(path=os.path.join(OUT, f'{k}-split.png'))
            pg.click('[data-view=home]'); pg.wait_for_timeout(600)
            st2 = pg.evaluate('[...document.querySelectorAll("[data-view]")].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.view)')
            check(f'{k}: back to 全景 -> only 全景 pressed', st2 == ['home'] and not pg.evaluate('__mirrorDemo.split()'), st2)
            # overflow on every tab
            ov = []
            for t in ('op', 'model', 'stage', 'rec', 'scene', 'cmp', 'guide'):
                pg.click(f'[data-tab={t}]'); pg.wait_for_timeout(150)
                d = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
                if d[0] > d[1]: ov.append([t, d])
            check(f'{k}: 0 horizontal overflow over 7 tabs', not ov, ov)
            check(f'{k}: 0 console/page errors', not errs, errs); check(f'{k}: 0 external requests', not ext, ext); check(f'{k}: 0 failed / >=400 requests', not bad, bad)
            ctx.close()
    b.close()
json.dump({'results': R, 'numbers': NUM}, open(os.path.join(OUT, 'results.json'), 'w'), ensure_ascii=False, indent=1)
print('NUMBERS', json.dumps(NUM)); print('TOTAL', sum(r['ok'] for r in R), 'passed', sum(not r['ok'] for r in R), 'failed')
