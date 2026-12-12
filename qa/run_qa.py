#!/usr/bin/env python3
"""Automated QA for the 纯粹镜像系统 concept prototype.
Usage: python3 run_qa.py            # serves ./.. locally
       BASE=https://x/ python3 run_qa.py   # tests a live URL
Writes qa/results.json and screenshots into qa/shots/."""
import http.server, socketserver, threading, functools, json, os, sys, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
BASE = os.environ.get('BASE')
TAG = os.environ.get('TAG', 'live' if BASE else 'local')
SHOTS = os.path.join(HERE, 'shots', TAG); os.makedirs(SHOTS, exist_ok=True)
if not BASE:
    H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT); H.log_message = lambda *a, **k: None
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    BASE = f'http://127.0.0.1:{srv.server_address[1]}/'
HOST = urlparse(BASE).netloc
results = []
def check(name, ok, detail=''):
    results.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:300]}); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  -> ' + str(detail)[:300]), flush=True)

def wait(pg, js, t=40000):
    try: pg.wait_for_function(js, timeout=t); return True
    except Exception as e: return False

VIEWPORTS = {'desktop': ({'width': 1280, 'height': 800}, False), 'mobile': ({'width': 390, 'height': 844}, True)}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for vname, (vp, mobile) in VIEWPORTS.items():
      for mode in ('day', 'night'):
        k = f'{vname}-{mode}'
        ctx = b.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1)
        pg = ctx.new_page(); errs = []; ext = []; failed = []; bad = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e)))
        pg.on('request', lambda r: ext.append(r.url) if urlparse(r.url).netloc not in (HOST, '') and not r.url.startswith(('data:', 'blob:')) else None)
        pg.on('requestfailed', lambda r: failed.append(r.url + ' ' + str(r.failure)))
        pg.on('response', lambda r: bad.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        resp = pg.goto(BASE, wait_until='load', timeout=60000)
        check(f'{k}: HTTP 200', resp and resp.status == 200, resp and resp.status)
        check(f'{k}: app ready', wait(pg, 'window.__mirrorDemo && window.__mirrorDemo.ready'))
        pg.evaluate('window.__timeScale = 4; __mirrorDemo.skipIntro()')
        pg.wait_for_timeout(1200)
        if mode == 'night':
            pg.click('label.dn'); check(f'{k}: night toggle', wait(pg, '__mirrorDemo.night() && document.body.classList.contains("night")', 5000))
        else:
            check(f'{k}: starts in day mode', not pg.evaluate('__mirrorDemo.night()'))
        pg.wait_for_timeout(800)
        s = pg.evaluate('__mirrorDemo.sample()')
        check(f'{k}: WebGL canvas non-empty', s['colors'] >= 8 and 8 < s['avg'] < 250, s)
        ov = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth, document.body.scrollWidth]')
        check(f'{k}: no horizontal overflow', ov[0] <= ov[1] and ov[2] <= ov[1], ov)
        boxes = pg.evaluate('''(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }; return { brand: r('.brand'), dn: r('.dn'), tools: r('.tools'), panel: r('.panel') }; })()''')
        def inter(a, c): return not (a[2] <= c[0] or c[2] <= a[0] or a[3] <= c[1] or c[3] <= a[1])
        names = list(boxes); clashes = [(x, y) for i, x in enumerate(names) for y in names[i+1:] if inter(boxes[x], boxes[y])]
        offscreen = [n for n, bx in boxes.items() if bx[0] < 0 or bx[2] > vp['width'] + .5 or bx[3] > vp['height'] + .5]
        check(f'{k}: UI blocks do not overlap / stay on screen', not clashes and not offscreen, {'clash': clashes, 'off': offscreen, 'boxes': boxes})
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-1-initial.png'))
        # direct click on an object INSIDE the mirror (true raycast through the mirror)
        pos = pg.evaluate('__mirrorDemo.mirrorScreenPos("speaker")')
        if mobile: pg.touchscreen.tap(pos['x'], pos['y'])
        else: pg.mouse.click(pos['x'], pos['y'])
        check(f'{k}: click inside mirror -> mirror speaker on', wait(pg, '__mirrorDemo.state().speaker.mirror', 5000), pg.evaluate('__mirrorDemo.state().speaker'))
        check(f'{k}: ...then real speaker follows', wait(pg, '__mirrorDemo.state().speaker.real'), pg.evaluate('__mirrorDemo.state().speaker'))
        for key in ('lamp', 'curtain', 'ac'):
            pg.click(f'.q[data-q={key}]')
            check(f'{k}: {key} syncs mirror->real', wait(pg, f'(() => {{ const s = __mirrorDemo.state().{key}; return s.mirror && s.real && s.realVisual > .5; }})()'), pg.evaluate(f'__mirrorDemo.state().{key}'))
        check(f'{k}: device screens got lamp/ac layers', wait(pg, '(() => { const s = __mirrorDemo.screens(); return s.phone.lamp > .5 && s.laptop.ac > .5; })()'), pg.evaluate('__mirrorDemo.screens()'))
        wait(pg, '!__mirrorDemo.busy()', 20000)
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-2-after-sync.png'))
        # dimmer
        pg.eval_on_selector('#dim', 'e => { e.value = 50; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); }')
        check(f'{k}: dimmer sets lamp to 50%', wait(pg, '__mirrorDemo.state().lamp.level === .5 && Math.abs(__mirrorDemo.state().lamp.realVisual - .5) < .1'), pg.evaluate('__mirrorDemo.state().lamp'))
        # device switcher: deselect tablet, tap tablet in mirror -> real tablet must NOT wake
        pg.click('.chip[data-dev=tablet]')
        check(f'{k}: device switcher toggles', pg.get_attribute('.chip[data-dev=tablet]', 'aria-pressed') == 'false' and not pg.evaluate('__mirrorDemo.recv().tablet'))
        pg.click('.q[data-q=tablet]'); pg.wait_for_timeout(300)
        wait(pg, '!__mirrorDemo.busy()', 20000)
        st = pg.evaluate('__mirrorDemo.state().tablet')
        check(f'{k}: unselected device stays unchanged', st['mirror'] and not st['real'], st)
        pg.click('.q[data-q=phone]')
        check(f'{k}: selected device (phone) syncs', wait(pg, '__mirrorDemo.state().phone.real'), pg.evaluate('__mirrorDemo.state().phone'))
        wait(pg, '!__mirrorDemo.busy()', 20000)
        # camera presets
        for v in ('mirror', 'real', 'home'):
            pg.click(f'[data-view={v}]'); check(f'{k}: camera preset {v}', pg.evaluate('__mirrorDemo.view()') == v and pg.get_attribute(f'[data-view={v}]', 'aria-pressed') == 'true')
        pg.click('[data-view=mirror]'); pg.wait_for_timeout(1500)
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-3-view-mirror.png')); pg.click('[data-view=home]')
        # scenarios
        pg.click('[data-tab=scene]'); check(f'{k}: scene tab', pg.is_visible('[data-scn=home]'))
        pg.click('[data-scn=home]')
        check(f'{k}: scenario 智能家居镜控 completes', wait(pg, '(() => { const s = __mirrorDemo.state(); return s.ac.real && s.lamp.level === .7 && !s.curtain.real && __mirrorDemo.recv().phone && !__mirrorDemo.recv().laptop; })()', 60000), pg.evaluate('__mirrorDemo.state()'))
        pg.click('[data-scn=work]')
        check(f'{k}: scenario 跨设备协同工作台 completes', wait(pg, '(() => { const s = __mirrorDemo.state(); return s.laptop.real && s.tablet.real && s.phone.real && !s.ac.real; })()', 60000), pg.evaluate('__mirrorDemo.state()'))
        pg.click('[data-scn=remote]')
        check(f'{k}: scenario 远程空间同步 completes', wait(pg, '(() => { const s = __mirrorDemo.state(); return s.lamp.real && s.speaker.real && s.curtain.real; })()', 60000), pg.evaluate('__mirrorDemo.state()'))
        check(f'{k}: scenario label shown', '概念示意（未上线收费' in pg.inner_text('[data-pane=scene]'))
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-4-scenario.png'))
        # restore theme expected for this run (scenarios change day/night)
        if pg.evaluate('__mirrorDemo.night()') != (mode == 'night'): pg.click('label.dn')
        # comparison
        pg.click('[data-tab=cmp]')
        for c, word in (('cast', '屏幕 → 屏幕'), ('site', '服务器 → 服务器'), ('mirror', '镜中 → 现实')):
            pg.click(f'[data-cmp={c}]'); check(f'{k}: comparison {c}', word in pg.inner_text('#cmpCard'))
        pg.click('[data-cmp=cast]'); before = pg.evaluate('__mirrorDemo.state().lamp.real'); pg.click('#cmpDemo'); pg.wait_for_timeout(1500)
        check(f'{k}: cast demo leaves real lamp alone', pg.evaluate('__mirrorDemo.state().lamp.real') == before)
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-5-compare-tab.png'))
        pg.click('#cmpOpen'); check(f'{k}: comparison sheet opens', pg.is_visible('#cmpSheet') and pg.locator('#cmpCards .card').count() == 3)
        ov2 = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        check(f'{k}: no overflow with sheet open', ov2[0] <= ov2[1], ov2)
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-6-compare-sheet.png'))
        pg.click('#cmpClose'); check(f'{k}: comparison sheet closes', not pg.is_visible('#cmpSheet'))
        # guide
        pg.click('[data-tab=guide]'); pg.click('[data-guide="4"]'); check(f'{k}: guide step 4 opens scenes', pg.evaluate('__mirrorDemo.tab()') == 'scene')
        pg.click('[data-tab=guide]'); pg.click('[data-guide="1"]'); check(f'{k}: guide step 1 switches view', pg.evaluate('__mirrorDemo.view()') in ('mirror', 'real'))
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-7-guide.png'))
        # reset
        pg.click('#reset'); pg.wait_for_timeout(500)
        check(f'{k}: reset clears states', not any(v['mirror'] or v['real'] for v in pg.evaluate('__mirrorDemo.state()').values()))
        # theme toggle back and forth
        n0 = pg.evaluate('__mirrorDemo.night()'); pg.click('label.dn'); n1 = pg.evaluate('__mirrorDemo.night()'); pg.click('label.dn'); n2 = pg.evaluate('__mirrorDemo.night()')
        check(f'{k}: day/night toggles both ways', n0 != n1 and n0 == n2)
        ov3 = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        check(f'{k}: no horizontal overflow at end', ov3[0] <= ov3[1], ov3)
        check(f'{k}: 0 console errors / page errors', not errs, errs)
        check(f'{k}: 0 external requests', not ext, ext)
        check(f'{k}: 0 failed requests / 4xx-5xx', not failed and not bad, failed + bad)
        ctx.close()
    b.close()
out = {'base': BASE, 'tag': TAG, 'passed': sum(r['ok'] for r in results), 'failed': sum(not r['ok'] for r in results), 'results': results}
json.dump(out, open(os.path.join(HERE, f'results-{TAG}.json'), 'w'), ensure_ascii=False, indent=1)
print(f"\nTOTAL {out['passed']} passed, {out['failed']} failed")
sys.exit(1 if out['failed'] else 0)
