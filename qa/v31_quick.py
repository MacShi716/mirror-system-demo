import os, sys, json, re
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'run_qa.py')).read()
head = src[:src.index('\nVIEWPORTS =')]
os.environ.setdefault('TAG', 'v31quick')
exec(compile(head, 'run_qa_head', 'exec'))
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for k, vp, mobile, red in [x for x in [('desktop', {'width': 1280, 'height': 800}, False, False), ('mobile', {'width': 390, 'height': 844}, True, False), ('reduced-mobile', {'width': 390, 'height': 844}, True, True)] if x[0] in os.environ.get('ONLY', 'desktop,mobile')]:
        ctx = b.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1, reduced_motion='reduce' if red else 'no-preference')
        pg = ctx.new_page(); pg.set_default_timeout(120000); errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e)))
        pg.goto(BASE, wait_until='load'); wait(pg, 'window.__mirrorDemo && window.__mirrorDemo.ready'); pg.evaluate('window.__timeScale = 4; __mirrorDemo.skipIntro()'); pg.wait_for_timeout(1000)
        try: v31_tests(pg, k, vp, mobile, red)
        except Exception as e: check(f'{k}: exception', False, repr(e))
        check(f'{k}: 0 errors', not errs, errs); ctx.close()
    b.close()
print('TOTAL', sum(r['ok'] for r in results), 'passed', sum(not r['ok'] for r in results), 'failed')
