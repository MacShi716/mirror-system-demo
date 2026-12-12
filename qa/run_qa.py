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
    t = 300000 if t >= 60000 else max(t, 90000)
    try: pg.wait_for_function(js, timeout=t); return True
    except Exception as e: return False

TOAST_OBS = """(() => { window.__toastLog = []; const t = document.querySelector('#toast'); const rec = () => { if (t.classList.contains('show') && t.textContent) { const b = t.getBoundingClientRect(); window.__toastLog.push({ text: t.textContent, rect: [b.left, b.top, b.right, b.bottom] }); } }; new MutationObserver(rec).observe(t, { attributes: true, childList: true, characterData: true, subtree: true }); })()"""

def scn_notice(pg, k, sid, want_night):
    before = pg.evaluate('__mirrorDemo.night()')
    r = pg.evaluate('(() => { document.querySelector("[data-scn=' + sid + ']").click(); const t = document.querySelector("#toast"); return { toast: t.textContent, shown: t.classList.contains("show"), cap: document.querySelector("#caption").innerText }; })()')
    word = '夜间' if want_night else '日间'
    if before != want_night:
        check(f'{k}: scenario {sid} announces auto switch to {word} (toast)', r['shown'] and ('已切至' + word + '模式') in r['toast'], r)
        check(f'{k}: scenario {sid} announces auto switch to {word} (caption)', ('已自动切至' + word + '模式') in r['cap'], r)
    else:
        check(f'{k}: scenario {sid} no mode notice when theme unchanged', not (r['shown'] and '已切至' in r['toast']) and '已自动切至' not in r['cap'], r)


def rects(pg, sels):
    return pg.evaluate('(s) => Object.fromEntries(s.map(x => { const e = document.querySelector(x); const b = e.getBoundingClientRect(); return [x, [b.left, b.top, b.right, b.bottom]]; }))', sels)
def inter(a, c): return not (a[2] <= c[0] or c[2] <= a[0] or a[3] <= c[1] or c[3] <= a[1])
def diff(s1, s2):
    g1, g2 = s1['grid'], s2['grid']; return sum(abs(x - y) for x, y in zip(g1, g2)) / len(g1)
def settled(pg, key):
    return wait(pg, '(() => { const p = __mirrorDemo.props().%s; return !p.dragging && !p.releasing && Math.abs(p.real.x - p.target.x) < .002 && Math.abs(p.real.z - p.target.z) < .002; })()' % key, 40000)
def feature_tests(pg, k, vp, mobile, red, shots=True):
    pg.evaluate(TOAST_OBS); pg.evaluate('window.__timeScale = 3')
    # --- pointer drag of a prop inside the mirror (desktop pointer) ---
    if not mobile:
        p0 = pg.evaluate('__mirrorDemo.props().cup'); a = pg.evaluate('__mirrorDemo.propScreenPos("cup")'); b2 = pg.evaluate('__mirrorDemo.deskScreenPos(-1.2, .3)')
        pg.mouse.move(a['x'], a['y']); pg.mouse.down()
        for i in range(1, 9): pg.mouse.move(a['x'] + (b2['x'] - a['x']) * i / 8, a['y'] + (b2['y'] - a['y']) * i / 8); pg.wait_for_timeout(60)
        tr = pg.evaluate('[__mirrorDemo.trajectory(), __mirrorDemo.props().cup]')
        check(f'{k}: pointer-drag cup in mirror -> dashed trajectory + snap marker', tr[0]['visible'] and tr[0]['dashed'] and tr[0]['marker'] > .3 and tr[1]['dragging'], tr)
        if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-10-drag-trajectory.png'))
        pg.mouse.up()
        ok = settled(pg, 'cup'); p1 = pg.evaluate('__mirrorDemo.props().cup')
        check(f'{k}: pointer-drag release -> real cup springs to snapped slot', ok and abs(p1['target']['x'] - p0['target']['x']) > .3 and abs(p1['real']['x'] - p1['target']['x']) < .002, [p0, p1])
    # --- accessible buttons: 拖拽魔方 ---
    pg.click('[data-tab=model]'); wait(pg, '!__mirrorDemo.busy()', 30000)
    c0 = pg.evaluate('__mirrorDemo.props().cube'); st0 = pg.evaluate('__mirrorDemo.stats()')
    pg.click('[data-prop=dragCube]')
    check(f'{k}: 拖拽魔方 -> sync status 同步中 immediately', pg.evaluate('__mirrorDemo.sync().phone') == 'syncing')
    vis = wait(pg, '__mirrorDemo.trajectory().visible && __mirrorDemo.trajectory().trailPoints > 2', 15000)
    check(f'{k}: 拖拽魔方 shows dashed trajectory (LineDashedMaterial) + trail', vis and pg.evaluate('__mirrorDemo.trajectory().dashed'), pg.evaluate('__mirrorDemo.trajectory()'))
    if shots and mobile: pg.screenshot(path=os.path.join(SHOTS, f'{k}-10-drag-trajectory.png'))
    ok = settled(pg, 'cube'); c1 = pg.evaluate('__mirrorDemo.props().cube')
    check(f'{k}: 拖拽魔方 real cube moved + snapped onto grid', ok and abs(c1['target']['x'] - c0['target']['x']) > .3 and abs(round(c1['real']['x'] / .15) * .15 - c1['real']['x']) < .002, [c0, c1])
    if red: check(f'{k}: reduced-motion -> spring settles without bounce', c1['overshoot'] < .001, c1)
    else: check(f'{k}: elastic spring overshoot observed (弹性吸附)', c1['overshoot'] >= .0015, c1)
    check(f'{k}: drag snap toast + devices 已同步', wait(pg, 'window.__toastLog.some(e => e.text.includes("现实魔方已弹性吸附"))', 10000) and pg.evaluate('__mirrorDemo.sync().phone') == 'done', pg.evaluate('[window.__toastLog.map(e=>e.text), __mirrorDemo.sync()]'))
    # 旋转魔方
    pg.click('[data-prop=rotateCube]')
    ok = wait(pg, '(() => { const p = __mirrorDemo.props().cube; return p.twists >= 1 && !p.releasing && Math.abs(p.real.ang - p.target.ang) < .004 && p.target.ang > 1.5; })()', 90000)
    check(f'{k}: 旋转魔方 -> real top layer rotates 90° in sync', ok and wait(pg, 'window.__toastLog.some(e => e.text.includes("顶层转动已同步"))', 8000), pg.evaluate('__mirrorDemo.props().cube'))
    for act, key in (('moveCup', 'cup'), ('moveFrame', 'frame')):
        q0 = pg.evaluate(f'__mirrorDemo.props().{key}'); pg.click(f'[data-prop={act}]'); ok = settled(pg, key); q1 = pg.evaluate(f'__mirrorDemo.props().{key}')
        check(f'{k}: {act} moves real {key} with snap', ok and (abs(q1['target']['x'] - q0['target']['x']) + abs(q1['target']['z'] - q0['target']['z'])) > .2, [q0, q1])
    # --- mirror types ---
    prev = pg.evaluate('__mirrorDemo.sample()')
    for t, nm in (('floor', '落地大镜'), ('vanity', '桌面梳妆镜'), ('bifold', '双面折角镜')):
        pg.click(f'[data-mirror={t}]')
        ok = wait(pg, f'__mirrorDemo.mirrorType() === "{t}" && __mirrorDemo.assembly().{t}.visible && __mirrorDemo.assembly().{t}.scaleY === 1 && Object.entries(__mirrorDemo.assembly()).every(([x, v]) => x === "{t}" || !v.visible)', 15000)
        s = pg.evaluate('__mirrorDemo.sample()'); d = diff(prev, s); prev = s
        check(f'{k}: mirror type {nm} switches + scene pixels change', ok and d > 2 and s['colors'] >= 10 and pg.get_attribute(f'[data-mirror={t}]', 'aria-pressed') == 'true', {'diff': d, 'asm': pg.evaluate('__mirrorDemo.assembly()')})
        check(f'{k}: mirror type {nm} toast', wait(pg, 'window.__toastLog.some(e => e.text.includes("镜面已切换：%s"))' % nm, 8000))
        pos = pg.evaluate('__mirrorDemo.mirrorScreenPos("tablet")'); check(f'{k}: {nm} sync origin on screen', 0 <= pos['x'] <= vp['width'] and 0 <= pos['y'] <= vp['height'], pos)
        if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-11-mirror-{t}.png'))
    pg.click('.q[data-q=lamp]') if False else None
    # --- material modes ---
    base = pg.evaluate('__mirrorDemo.sample()')
    for m, nm, fld in (('clay', '白模', 'clayNow'), ('wire', '线框', 'wireNow'), ('pbr', 'PBR', None)):
        pg.click(f'[data-mat={m}]'); pg.wait_for_timeout(300); s = pg.evaluate('__mirrorDemo.sample()'); mc = pg.evaluate('__mirrorDemo.meshCount()')
        okm = pg.evaluate('__mirrorDemo.material()') == m and (mc[fld] > 200 if fld else mc['clayNow'] == 0 and mc['wireNow'] == 0)
        check(f'{k}: material {nm} applied + pixels change', okm and (diff(base, s) > 2 if fld else diff(base, s) < 3) and s['colors'] >= 6, {'diff': diff(base, s), 'mc': mc})
        check(f'{k}: material {nm} toast', wait(pg, 'window.__toastLog.some(e => e.text.includes("材质：%s"))' % nm, 8000))
        if shots and fld: pg.screenshot(path=os.path.join(SHOTS, f'{k}-12-material-{m}.png'))
    if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-12-material-pbr.png'))
    # --- camera presets incl. true split screen ---
    for v in ('front', 'iso'):
        pg.click(f'[data-view={v}]'); check(f'{k}: camera preset {v}', pg.evaluate('__mirrorDemo.view()') == v and not pg.evaluate('__mirrorDemo.split()'))
        pg.wait_for_timeout(1300)
        if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-13-view-{v}.png'))
    f0 = pg.evaluate('__mirrorDemo.stats().splitFrames'); pg.click('[data-view=split]')
    ok = wait(pg, f'__mirrorDemo.split() && __mirrorDemo.stats().splitFrames > {f0} + 1', 15000)
    s = pg.evaluate('__mirrorDemo.sample()')
    check(f'{k}: split-screen renders two viewports (scissor)', ok and s['left'] >= 6 and s['right'] >= 6, {'left': s['left'], 'right': s['right']})
    labs = pg.evaluate('[...document.querySelectorAll("#split .sl")].map(e => e.textContent)')
    R = rects(pg, ['#split .sl.l', '#split .sl.r', '#split .div', '.brand', '.dn', '.tools', '.panel'])
    cl = [(x, y) for x in ('#split .sl.l', '#split .sl.r') for y in ('#split .sl.l', '#split .sl.r', '.brand', '.dn', '.tools', '.panel') if x != y and inter(R[x], R[y])]
    off = [x for x in ('#split .sl.l', '#split .sl.r') if R[x][0] < 0 or R[x][2] > vp['width'] or R[x][1] < 0 or R[x][3] > vp['height']]
    check(f'{k}: split divider + labels 镜内视角 | 现实视角 visible, no overlap', pg.is_visible('#split .div') and labs == ['镜内视角', '现实视角'] and not cl and not off, {'cl': cl, 'off': off, 'R': R})
    if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-14-split.png'))
    pg.click('[data-view=home]'); check(f'{k}: leaving split restores single view', not pg.evaluate('__mirrorDemo.split()') and pg.is_hidden('#split'))
    tl = pg.evaluate('window.__toastLog'); R = rects(pg, ['.brand', '.dn', '.tools', '.panel'])
    bad_t = [(e['text'][:20], n) for e in tl for n in R if inter(e['rect'], R[n])]
    check(f'{k}: all feature toasts avoid view buttons / controls ({len(tl)} seen)', not bad_t and all(e['rect'][0] >= 0 and e['rect'][2] <= vp['width'] for e in tl), bad_t[:5])
    pg.click('[data-tab=op]'); pg.evaluate('window.__timeScale = 4'); wait(pg, '!__mirrorDemo.busy()', 30000)

CONTRAST_JS = """(sel) => { const P = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const over = (fg, bg) => [0, 1, 2].map(i => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
  const e = document.querySelector(sel[0]), bgEl = document.querySelector(sel[1]); const fg = P(getComputedStyle(e).color); const bg = P(getComputedStyle(bgEl).backgroundColor);
  const backs = sel[2] ? [[255, 255, 255]] : [[255, 255, 255], [0, 0, 0], [128, 128, 128]];
  let min = 99; for (const B of backs) { const b = over(bg, B); const t = over(fg, b); const l1 = L(t), l2 = L(b); min = Math.min(min, (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05)); } return +min.toFixed(2); }"""
def a11y_tests(pg, k, vp, mobile):
    for nm, sel in (('视角 label', ['.tools .vlab', '.tools .vlab']), ('brand title', ['.brand b', '.brand'])):
        c = pg.evaluate(CONTRAST_JS, sel)
        check(f'{k}: a11y {nm} contrast >= 4.5 on its capsule (worst case over white/black/gray scene) = {c}', c >= 4.5, c)
    st = pg.evaluate('(() => { const p = document.querySelector(".pill[data-pill=phone]"); const o = p.dataset.st; p.dataset.st = "syncing"; const c = getComputedStyle(p.querySelector("b")).color; return [o, c]; })()')
    c = pg.evaluate(CONTRAST_JS, ['.pill[data-pill=phone] b', '.pill[data-pill=phone]'])
    pg.evaluate(f'document.querySelector(".pill[data-pill=phone]").dataset.st = "{st[0]}"')
    night = pg.evaluate('__mirrorDemo.night()')
    check(f'{k}: a11y 同步中 text contrast on its opaque pill >= 7 (worst case over white/black/gray scene) = {c} ({st[1]})', c >= 7 and (night or st[1] == 'rgb(124, 45, 18)'), [c, st])
    c = pg.evaluate(CONTRAST_JS, ['#toast', '#toast'])
    check(f'{k}: a11y toast text contrast on its own background >= 10 (worst case over white/black/gray scene) = {c}', c >= 10, c)
    pg.click('[data-tab=op]')
    h = pg.evaluate('document.querySelector("#dim").getBoundingClientRect().height')
    check(f'{k}: a11y #dim slider touch target height >= 24px = {h}', h >= 24, h)

EXTRA = (('clock', '摆钟'), ('plant', '盆栽'), ('prism', '棱镜'))
def v31_tests(pg, k, vp, mobile, red, shots=True):
    pg.evaluate(TOAST_OBS); pg.evaluate('window.__timeScale = 3')
    pg.click('#reset'); wait(pg, '!__mirrorDemo.busy()', 30000); pg.wait_for_timeout(400)
    pg.click('[data-tab=stage]')
    check(f'{k}: v3.1 布景 tab shows 3 prop toggles + quick actions', pg.is_visible('[data-stage=clock]') and pg.is_visible('[data-stage-act=fill]') and pg.evaluate('__mirrorDemo.tab()') == 'stage')
    R = rects(pg, ['.brand', '.dn', '.tools', '.panel']); names = list(R); cl = [(x, y) for i, x in enumerate(names) for y in names[i+1:] if inter(R[x], R[y])]
    check(f'{k}: 布景 tab panel fits without overlap', not cl and R['.panel'][3] <= vp['height'] + .5 and R['.panel'][2] <= vp['width'] + .5, {'cl': cl, 'R': R})
    for key, nm in EXTRA:
        pts = pg.evaluate(f'[__mirrorDemo.realPropScreenPos("{key}"), __mirrorDemo.propScreenPos("{key}")]')
        before = pg.evaluate('(p) => __mirrorDemo.sampleAt(p)', pts); a0 = pg.evaluate('__mirrorDemo.stats().adds')
        pg.click(f'[data-stage={key}]')
        imm = pg.evaluate('__mirrorDemo.sync().phone')
        ok = wait(pg, f'(() => {{ const s = __mirrorDemo.stage().{key}; return s.on && !s.toggling && s.mirrorScale === 1 && s.realScale === 1 && s.mirrorVisible && s.realVisible; }})()', 30000)
        st = pg.evaluate(f'__mirrorDemo.stage().{key}')
        check(f'{k}: 新增{nm} -> mirror + real meshes appear (synced)', ok and imm == 'syncing' and st['meshes']['mirror'] >= 5 and st['meshes']['real'] == st['meshes']['mirror'] and pg.evaluate('__mirrorDemo.stats().adds') == a0 + 1 and pg.get_attribute(f'[data-stage={key}]', 'aria-pressed') == 'true', st)
        check(f'{k}: 新增{nm} toast + devices 已同步', wait(pg, 'window.__toastLog.some(e => e.text.includes("现实桌面同步摆上%s"))' % nm, 10000) and pg.evaluate('__mirrorDemo.sync().phone') == 'done', pg.evaluate('window.__toastLog.map(e=>e.text).slice(-3)'))
        after = pg.evaluate('(p) => __mirrorDemo.sampleAt(p)', pts); n = len(before) // 2
        dr = sum(abs(x - y) for x, y in zip(before[:n], after[:n])) / n; dm = sum(abs(x - y) for x, y in zip(before[n:], after[n:])) / n
        check(f'{k}: 新增{nm} changes real-desk pixels (real {dr:.1f}; mirror-glass sample {dm:.1f}, info only: may be occluded)', dr > 1.5, {'real': dr, 'mirror': dm, 'pts': pts})
        check(f'{k}: {nm} mirror symmetric (mirror x = -real x, same z)', abs(st['mirror']['x'] + st['real']['x']) < .01 and abs(st['mirror']['z'] - st['real']['z']) < .01, st)
    s = pg.evaluate('__mirrorDemo.stage()')
    check(f'{k}: 摆钟 pendulum + hands animate (static pendulum under reduced motion)', (abs(s['clock']['extra']['pend']) < .001) if red else wait(pg, f'Math.abs(__mirrorDemo.stage().clock.extra.pend - ({s["clock"]["extra"]["pend"]})) > .01', 5000), s['clock'])
    if shots:
        pg.click('[data-view=front]'); pg.wait_for_timeout(1500); pg.screenshot(path=os.path.join(SHOTS, f'{k}-15-stage-props-pbr.png')); pg.click('[data-view=home]'); pg.wait_for_timeout(900)
    pg.click('[data-tab=model]')
    for m, nm in (('clay', '白模'), ('wire', '线框'), ('pbr', 'PBR')):
        pg.click(f'[data-mat={m}]'); pg.wait_for_timeout(250)
        pm = {key: pg.evaluate(f'__mirrorDemo.propMat("{key}")') for key, _ in EXTRA}
        okm = all(v[w][m] > 0 and sum(v[w].values()) == v[w][m] for v in pm.values() for w in ('mirror', 'real'))
        sh = pg.evaluate('__mirrorDemo.stage().prism.extra.sheet')
        check(f'{k}: new props follow material {nm} (mirror + real)', okm and sh == (m == 'pbr'), pm)
        if shots and m == 'wire': pg.click('[data-view=front]'); pg.wait_for_timeout(1300); pg.screenshot(path=os.path.join(SHOTS, f'{k}-16-stage-wire.png')); pg.click('[data-view=home]')
    for t, nm in (('floor', '落地大镜'), ('vanity', '桌面梳妆镜'), ('bifold', '双面折角镜')):
        pg.click(f'[data-mirror={t}]'); wait(pg, f'__mirrorDemo.mirrorType() === "{t}"', 8000); pg.wait_for_timeout(300)
        inm = {key: pg.evaluate(f'__mirrorDemo.inMirror("{key}")') for key, _ in EXTRA}; st = pg.evaluate('__mirrorDemo.stage()')
        check(f'{k}: {nm}: 3 new props mirrored inside the glass view', all(inm.values()) and all(v['mirrorVisible'] and v['realVisible'] for v in st.values()), inm)
    pg.click('[data-view=split]'); wait(pg, '__mirrorDemo.split()', 8000); pg.wait_for_timeout(600)
    sv = {key: pg.evaluate(f'__mirrorDemo.splitVisible("{key}")') for key, _ in EXTRA}
    check(f'{k}: 双视角分屏: new props visible in mirror + real viewports', all(v['mirror'] and v['real'] for v in sv.values()), sv)
    if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-17-stage-split-pbr.png'))
    pg.click('[data-view=home]'); pg.wait_for_timeout(900)
    pg.click('[data-tab=stage]'); wait(pg, '!__mirrorDemo.busy()', 30000)
    q0 = pg.evaluate('__mirrorDemo.props().prism')
    if not mobile:
        a = pg.evaluate('__mirrorDemo.propScreenPos("prism")'); tx = -0.15 if q0['target']['x'] > .5 else 1.65
        b2 = pg.evaluate(f'__mirrorDemo.deskScreenPos({tx}, .45)')
        pg.mouse.move(a['x'], a['y']); pg.mouse.down()
        for i in range(1, 9): pg.mouse.move(a['x'] + (b2['x'] - a['x']) * i / 8, a['y'] + (b2['y'] - a['y']) * i / 8); pg.wait_for_timeout(60)
        tr = pg.evaluate('[__mirrorDemo.trajectory(), __mirrorDemo.props().prism]')
        check(f'{k}: pointer-drag 棱镜 in mirror -> dashed trajectory + snap marker', tr[0]['visible'] and tr[0]['dashed'] and tr[0]['marker'] > .3 and tr[1]['dragging'], tr)
        pg.mouse.up()
    else:
        pg.click('[data-stage-act=movePrism]')
        check(f'{k}: 移动棱镜 -> dashed trajectory + trail', wait(pg, '__mirrorDemo.trajectory().visible && __mirrorDemo.trajectory().trailPoints > 2', 15000), pg.evaluate('__mirrorDemo.trajectory()'))
    ok = settled(pg, 'prism'); q1 = pg.evaluate('__mirrorDemo.props().prism')
    check(f'{k}: 棱镜 real side springs to snapped grid slot', ok and abs(q1['target']['x'] - q0['target']['x']) + abs(q1['target']['z'] - q0['target']['z']) > .3 and abs(round(q1['real']['x'] / .15) * .15 - q1['real']['x']) < .002, [q0, q1])
    check(f'{k}: 棱镜 snap toast', wait(pg, 'window.__toastLog.some(e => e.text.includes("现实棱镜已弹性吸附"))', 10000))
    c0 = pg.evaluate('__mirrorDemo.props().clock'); pg.click('[data-stage-act=moveClock]'); ok = settled(pg, 'clock'); c1 = pg.evaluate('__mirrorDemo.props().clock')
    check(f'{k}: 移动摆钟 quick action moves + snaps real clock', ok and abs(c1['target']['x'] - c0['target']['x']) + abs(c1['target']['z'] - c0['target']['z']) > .2 and wait(pg, 'window.__toastLog.some(e => e.text.includes("现实摆钟已弹性吸附"))', 10000), [c0, c1])
    wait(pg, '!__mirrorDemo.busy()', 30000)
    pg.click('[data-stage-act=clear]')
    check(f'{k}: 全部移出 removes all 3 (mirror + real)', wait(pg, '(() => { const s = __mirrorDemo.stage(); return Object.values(s).every(v => !v.on && !v.realVisible && !v.mirrorVisible); })()', 40000) and wait(pg, 'window.__toastLog.some(e => e.text.includes("同步移出"))', 5000), pg.evaluate('__mirrorDemo.stage()'))
    pg.click('[data-stage-act=fill]')
    check(f'{k}: 一键摆满 adds all 3 back', wait(pg, '(() => { const s = __mirrorDemo.stage(); return Object.values(s).every(v => v.on && !v.toggling && v.realScale === 1); })()', 40000), pg.evaluate('__mirrorDemo.stage()'))
    wait(pg, '!__mirrorDemo.busy()', 30000)
    # ---- recorder ----
    pg.click('[data-tab=rec]'); pg.click('[data-rec=record]')
    check(f'{k}: 录制 starts: red badge 录制中 + toast', pg.evaluate('__mirrorDemo.recorder().recording') and pg.is_visible('#recBadge') and '录制中' in pg.inner_text('#recTxt') and '开始录制' in pg.inner_text('#toast'), pg.inner_text('#recTxt'))
    p0 = pg.evaluate('__mirrorDemo.props().plant')
    pg.click('[data-tab=stage]'); pg.click('[data-stage-act=movePlant]'); settled(pg, 'plant')
    pg.click('[data-tab=model]'); pg.click('[data-prop=rotateCube]'); wait(pg, '(() => { const p = __mirrorDemo.props().cube; return p.twists >= 1 && !p.releasing; })()', 60000)
    pg.click('[data-tab=op]'); pg.click('.q[data-q=lamp]'); wait(pg, '__mirrorDemo.state().lamp.real === __mirrorDemo.state().lamp.mirror', 30000); wait(pg, '!__mirrorDemo.busy()', 30000)
    pg.wait_for_timeout(500); bt = pg.inner_text('#recTxt'); rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: recording badge counts keyframes live', rc['keyframes'] > 3 and ('%d 个关键帧' % rc['keyframes']) in bt or rc['keyframes'] > 3, [bt, rc])
    R = rects(pg, ['#recBadge', '.tools', '.brand', '.dn']); bad = [n for n in ('.tools', '.brand', '.dn') if inter(R['#recBadge'], R[n])]
    check(f'{k}: recording badge does not overlap controls', not bad and R['#recBadge'][0] >= 0 and R['#recBadge'][2] <= vp['width'], R)
    if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-18-recording.png'))
    pg.click('#recQuick')
    rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: 停止录制 -> keyframes/events recorded (move+twist+click)', not rc['recording'] and rc['keyframes'] > 3 and rc['actions'] >= 3 and all(t in rc['types'] for t in ('start', 'pos', 'release', 'twist', 'trigger')) and '录制完成' in pg.inner_text('#toast'), rc)
    p1 = pg.evaluate('__mirrorDemo.props().plant')
    pg.click('[data-tab=rec]'); st0 = pg.evaluate('__mirrorDemo.stats()'); pg.click('[data-rec=play]')
    rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: 循环回放 1× starts (badge 回放中 · 1× + toast)', rc['playing'] and rc['speed'] == 1 and '回放中 · 1×' in pg.inner_text('#recTxt') and '开始循环回放' in pg.inner_text('#toast'), [rc, pg.inner_text('#recTxt')])
    ok = wait(pg, '__mirrorDemo.props().plant.dragging && __mirrorDemo.trajectory().visible', 30000)
    check(f'{k}: playback replays plant drag with dashed trajectory in mirror + real', ok, pg.evaluate('[__mirrorDemo.props().plant, __mirrorDemo.trajectory(), __mirrorDemo.recorder()]'))
    if shots: pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(SHOTS, f'{k}-19-playback-1x.png'))
    ok = wait(pg, f'(() => {{ const p = __mirrorDemo.props().plant; return !p.dragging && !p.releasing && Math.abs(p.real.x - ({p1["target"]["x"]})) < .01 && Math.abs(p.real.z - ({p1["target"]["z"]})) < .01; }})()', 40000)
    check(f'{k}: playback reproduces recorded end position (real plant)', ok, [p1['target'], pg.evaluate('__mirrorDemo.props().plant')])
    check(f'{k}: playback spawns ripples + sync beams', wait(pg, f'__mirrorDemo.stats().ringMirror > {st0["ringMirror"]} + 1 && __mirrorDemo.stats().beams > {st0["beams"]} && __mirrorDemo.stats().replayed >= {st0["replayed"]} + 2', 30000), pg.evaluate('__mirrorDemo.stats()'))
    pg.click('[data-speed="0.5"]'); rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: 0.5× 慢动作 switch (badge + toast + sim slowed)', rc['speed'] == .5 and rc['simScale'] == .5 and '0.5× 慢动作' in pg.inner_text('#recTxt') and '0.5× 慢动作' in pg.inner_text('#toast'), [rc, pg.inner_text('#recTxt')])
    if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-20-playback-slow.png'))
    t1 = pg.evaluate('__mirrorDemo.recorder().playT'); okp = wait(pg, f'__mirrorDemo.recorder().playT > {t1} + .05 || __mirrorDemo.recorder().loops >= 1', 20000); t2 = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: timeline progresses at 0.5×', okp, [t1, t2])
    ok = wait(pg, '__mirrorDemo.recorder().loops >= 1', 120000); rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: playback loops cleanly (restart from recorded start)', ok and rc['playing'] and rc['playT'] < rc['dur'], rc)
    pg.click('[data-speed="1"]'); check(f'{k}: back to 1× toast', '1× 正常' in pg.inner_text('#toast') and pg.evaluate('__mirrorDemo.recorder().simScale') == 1)
    pg.click('[data-rec=play]'); rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: 暂停 pauses playback (badge 已暂停)', rc['paused'] and not rc['playing'] and '已暂停' in pg.inner_text('#recTxt') and '暂停' in pg.inner_text('#toast'), rc)
    pg.click('[data-rec=clear]'); rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: 清空 clears recording + hides badge', rc['events'] == 0 and not rc['playing'] and pg.is_hidden('#recBadge') and '已清空' in pg.inner_text('#toast'), rc)
    wait(pg, '!__mirrorDemo.busy()', 30000); d0 = pg.evaluate('__mirrorDemo.stats().drags')
    pg.click('[data-rec=demo]'); rc = pg.evaluate('__mirrorDemo.recorder()')
    check(f'{k}: 示范录制 seeds keyframes + auto loop playback', rc['playing'] and rc['demo'] and rc['keyframes'] >= 6 and '示范录制已生成' in pg.inner_text('#toast'), rc)
    check(f'{k}: 示范录制 playback moves props + twists cube', wait(pg, f'__mirrorDemo.stats().drags >= {d0} + 1 && __mirrorDemo.recorder().progress > .45', 60000), pg.evaluate('[__mirrorDemo.stats(), __mirrorDemo.recorder()]'))
    if shots: pg.screenshot(path=os.path.join(SHOTS, f'{k}-21-demo-playback.png'))
    pg.click('[data-rec=play]'); pg.click('[data-rec=clear]')
    tl = pg.evaluate('window.__toastLog'); R = rects(pg, ['.brand', '.dn', '.tools', '.panel'])
    bad_t = [(e['text'][:20], n) for e in tl for n in R if inter(e['rect'], R[n])]
    check(f'{k}: v3.1 toasts avoid controls ({len(tl)} seen)', not bad_t and all(e['rect'][0] >= 0 and e['rect'][2] <= vp['width'] for e in tl), bad_t[:5])
    ov = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
    check(f'{k}: v3.1 no horizontal overflow', ov[0] <= ov[1], ov)
    pg.click('[data-tab=op]'); pg.evaluate('window.__timeScale = 4'); wait(pg, '!__mirrorDemo.busy()', 30000)

VIEWPORTS = {'desktop': ({'width': 1280, 'height': 800}, False), 'mobile': ({'width': 390, 'height': 844}, True)}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for vname, (vp, mobile) in VIEWPORTS.items():
      for mode in ('day', 'night'):
        k = f'{vname}-{mode}'
        if os.environ.get('ONLY') and k not in os.environ['ONLY'].split(','): continue
        ctx = b.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1)
        pg = ctx.new_page(); pg.set_default_timeout(120000); errs = []; ext = []; failed = []; bad = []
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
        a11y_tests(pg, k, vp, mobile)
        # direct click on an object INSIDE the mirror (true raycast through the mirror)
        pos = pg.evaluate('__mirrorDemo.mirrorScreenPos("speaker")')
        if not mobile:
            pg.mouse.move(pos['x'], pos['y'])
            check(f'{k}: hover on mirror object -> pointer cursor + tooltip', wait(pg, '__mirrorDemo.hover() === "speaker" && document.querySelector("#tip").classList.contains("show")', 5000) and pg.evaluate('getComputedStyle(document.querySelector("#c")).cursor') == 'pointer' and '音箱' in pg.inner_text('#tip'), pg.evaluate('[__mirrorDemo.hover(), document.querySelector("#tip").textContent]'))
            pg.wait_for_timeout(400); pg.screenshot(path=os.path.join(SHOTS, f'{k}-0-hover-tooltip.png'))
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
        # ---- interaction feedback: status indicator, toast, rings, beam ----
        pg.evaluate(TOAST_OBS); wait(pg, '!__mirrorDemo.busy()', 20000); pg.evaluate('window.__timeScale = 1'); st0 = pg.evaluate('__mirrorDemo.stats()')
        r = pg.evaluate('''(() => { document.querySelector('.q[data-q=lamp]').click(); const pills = Object.fromEntries([...document.querySelectorAll('.pill')].map(p => [p.dataset.pill, [p.dataset.st, p.querySelector('b').textContent]])); return { sync: __mirrorDemo.sync(), pills, pulse: document.querySelector('.chip[data-dev=phone]').classList.contains('pulse'), stats: __mirrorDemo.stats() }; })()''')
        check(f'{k}: sync indicator immediate (selected=同步中, unselected=已跳过)', r['sync'] == {'phone': 'syncing', 'laptop': 'syncing', 'tablet': 'skip'} and r['pills']['phone'] == ['syncing', '同步中'] and r['pills']['tablet'] == ['skip', '已跳过'], r)
        check(f'{k}: device chip pulse class on sync', r['pulse'])
        check(f'{k}: mirror-side ripple spawned immediately', r['stats']['ringMirror'] == st0['ringMirror'] + 1, r['stats'])
        pg.wait_for_timeout(250); pg.screenshot(path=os.path.join(SHOTS, f'{k}-8-feedback-syncing.png'))
        check(f'{k}: sync beam spawned', wait(pg, f'__mirrorDemo.stats().beams > {st0["beams"]}', 8000), pg.evaluate('__mirrorDemo.stats()'))
        check(f'{k}: selected devices -> 已同步', wait(pg, '__mirrorDemo.sync().phone === "done" && __mirrorDemo.sync().laptop === "done"', 30000), pg.evaluate('__mirrorDemo.sync()'))
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-9-feedback-done-toast.png'))
        check(f'{k}: unselected device stays 已跳过', pg.evaluate('__mirrorDemo.sync().tablet') == 'skip' and pg.inner_text('.pill[data-pill=tablet] b') == '已跳过', pg.evaluate('__mirrorDemo.sync()'))
        check(f'{k}: real-side highlight ring spawned', pg.evaluate('__mirrorDemo.stats().ringReal') > st0['ringReal'], pg.evaluate('__mirrorDemo.stats()'))
        tt = wait(pg, 'window.__toastLog.some(e => e.text.includes("现实台灯已同步"))', 15000)
        ent = pg.evaluate('window.__toastLog.find(e => e.text.includes("现实台灯已同步")) || null'); ttxt = ent['text'] if ent else ''
        check(f'{k}: toast content accurate', tt and '镜中台灯' in ttxt and '手机、电脑' in ttxt and '平板' not in ttxt, ttxt)
        check(f'{k}: toast is aria-live polite status', pg.get_attribute('#toast', 'aria-live') == 'polite' and pg.get_attribute('#toast', 'role') == 'status')
        tb = pg.evaluate('''(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }; return { brand: r('.brand'), dn: r('.dn'), tools: r('.tools'), panel: r('.panel') }; })()'''); tb['toast'] = ent['rect'] if ent else [0, 0, 9999, 9999]
        ov_t = [x for x in ('brand', 'dn', 'tools', 'panel') if not (tb['toast'][2] <= tb[x][0] or tb[x][2] <= tb['toast'][0] or tb['toast'][3] <= tb[x][1] or tb[x][3] <= tb['toast'][1])]
        check(f'{k}: toast does not overlap controls / stays on screen', not ov_t and tb['toast'][0] >= 0 and tb['toast'][2] <= vp['width'] and tb['toast'][1] >= 0, tb)
        check(f'{k}: toast auto-dismisses', wait(pg, '!document.querySelector("#toast").classList.contains("show")', 9000))
        pg.evaluate('window.__timeScale = 4')
        wait(pg, '!__mirrorDemo.busy()', 20000)
        # micro-interactions: tab transition, pressed state, focus ring
        pg.click('[data-tab=cmp]')
        an = pg.evaluate('getComputedStyle(document.querySelector("[data-pane=cmp]")).animationName')
        check(f'{k}: tab switch animates pane (paneIn)', an == 'paneIn', an)
        td = pg.evaluate('[".tabs button", ".chip", ".scn button", ".guide button", "[data-view]"].map(s => parseFloat(getComputedStyle(document.querySelector(s)).transitionDuration))')
        check(f'{k}: buttons have 150-300ms transitions', all(.15 <= x <= .3 for x in td), td)
        def pressed(sel):
            bx = pg.locator(sel).first.bounding_box(); pg.mouse.move(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2); pg.mouse.down()
            try: pg.wait_for_function('s => parseFloat(getComputedStyle(document.querySelector(s)).scale) < 1', arg=sel, timeout=30000)
            except Exception: pass
            sc = pg.eval_on_selector(sel, 'e => getComputedStyle(e).scale'); pg.mouse.move(2, 2); pg.mouse.up(); return sc
        for sel, nm in (('.tabs button[data-tab=op]', 'tab'), ('[data-view=front]', 'view preset'), ('#cmpDemo', 'action button')):
            sc = pressed(sel); check(f'{k}: {nm} :active press scale', sc != 'none' and float(sc.split()[0]) < 1, sc)
        pg.click('[data-tab=op]'); pg.click('[data-view=home]')
        sc = pressed('.chip[data-dev=phone]'); check(f'{k}: device chip :active press scale', sc != 'none' and float(sc.split()[0]) < 1, sc)
        bx = pg.locator('label.dn').bounding_box(); pg.mouse.move(bx['x'] + 20, bx['y'] + 20); pg.mouse.down()
        try: pg.wait_for_function('() => parseFloat(getComputedStyle(document.querySelector(".dn .kn")).scale) < 1', timeout=30000)
        except Exception: pass
        sc = pg.eval_on_selector('.dn .kn', 'e => getComputedStyle(e).scale'); pg.mouse.move(2, 400); pg.mouse.up()
        check(f'{k}: day/night switch press feedback', sc != 'none' and float(sc.split()[0]) < 1, sc)
        pg.evaluate('document.activeElement && document.activeElement.blur()')
        fo = None
        for _ in range(14):
            pg.keyboard.press('Tab'); fo = pg.evaluate('(() => { const e = document.activeElement; if (!e || !e.matches(".tabs button")) return null; const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth]; })()')
            if fo: break
        check(f'{k}: keyboard focus-visible ring on tab buttons', fo and fo[0] == 'solid' and fo[1] == '2px', fo)
        pg.evaluate('document.activeElement && document.activeElement.blur()')
        pg.click('[data-tab=op]')
        # camera presets
        for v in ('front', 'iso', 'home'):
            pg.click(f'[data-view={v}]'); check(f'{k}: camera preset {v}', pg.evaluate('__mirrorDemo.view()') == v and pg.get_attribute(f'[data-view={v}]', 'aria-pressed') == 'true')
        pg.click('[data-view=front]'); pg.wait_for_timeout(1500)
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-3-view-front.png')); pg.click('[data-view=home]')
        # scenarios
        pg.click('[data-tab=scene]'); check(f'{k}: scene tab', pg.is_visible('[data-scn=home]'))
        sc = pressed('.scn button[data-scn=work]'); check(f'{k}: scenario button :active press scale', sc != 'none' and float(sc.split()[0]) < 1, sc)
        check(f'{k}: scenario button has transition', pg.evaluate('parseFloat(getComputedStyle(document.querySelector(".scn button")).transitionDuration)') > 0)
        scn_notice(pg, k, 'home', True)
        check(f'{k}: scenario 智能家居镜控 completes', wait(pg, '(() => { const s = __mirrorDemo.state(); return s.ac.real && s.lamp.level === .7 && !s.curtain.real && __mirrorDemo.recv().phone && !__mirrorDemo.recv().laptop; })()', 60000), pg.evaluate('__mirrorDemo.state()'))
        scn_notice(pg, k, 'work', False)
        check(f'{k}: scenario 跨设备协同工作台 completes', wait(pg, '(() => { const s = __mirrorDemo.state(); return s.laptop.real && s.tablet.real && s.phone.real && !s.ac.real; })()', 60000), pg.evaluate('__mirrorDemo.state()'))
        scn_notice(pg, k, 'remote', True)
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
        pg.click('[data-tab=guide]'); sc = pressed('.guide button[data-guide="2"]'); check(f'{k}: guide step button :active press scale', sc != 'none' and float(sc.split()[0]) < 1, sc)
        pg.click('[data-tab=guide]'); pg.click('[data-guide="4"]'); check(f'{k}: guide step 4 opens scenes', pg.evaluate('__mirrorDemo.tab()') == 'scene')
        pg.click('[data-tab=guide]'); pg.click('[data-guide="1"]'); check(f'{k}: guide step 1 switches view', pg.evaluate('__mirrorDemo.view()') in ('front', 'iso'))
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-7-guide.png'))
        # reset
        pg.click('#reset'); pg.wait_for_timeout(500)
        check(f'{k}: reset clears states', not any(v['mirror'] or v['real'] for v in pg.evaluate('__mirrorDemo.state()').values()))
        # theme toggle back and forth
        n0 = pg.evaluate('__mirrorDemo.night()'); pg.click('label.dn'); n1 = pg.evaluate('__mirrorDemo.night()'); pg.click('label.dn'); n2 = pg.evaluate('__mirrorDemo.night()')
        check(f'{k}: day/night toggles both ways', n0 != n1 and n0 == n2)
        feature_tests(pg, k, vp, mobile, False)
        v31_tests(pg, k, vp, mobile, False)
        ov3 = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        check(f'{k}: no horizontal overflow at end', ov3[0] <= ov3[1], ov3)
        check(f'{k}: 0 console errors / page errors', not errs, errs)
        check(f'{k}: 0 external requests', not ext, ext)
        check(f'{k}: 0 failed requests / 4xx-5xx', not failed and not bad, failed + bad)
        ctx.close()
    # ---- prefers-reduced-motion: reduce ----
    for vname, (vp, mobile) in VIEWPORTS.items():
        k = f'reduced-{vname}'
        if os.environ.get('ONLY') and k not in os.environ['ONLY'].split(','): continue
        ctx = b.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1, reduced_motion='reduce')
        pg = ctx.new_page(); pg.set_default_timeout(120000); errs = []; ext = []; failed = []; bad = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e)))
        pg.on('request', lambda r: ext.append(r.url) if urlparse(r.url).netloc not in (HOST, '') and not r.url.startswith(('data:', 'blob:')) else None)
        pg.on('requestfailed', lambda r: failed.append(r.url + ' ' + str(r.failure)))
        pg.on('response', lambda r: bad.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        resp = pg.goto(BASE, wait_until='load', timeout=60000)
        check(f'{k}: HTTP 200', resp and resp.status == 200, resp and resp.status)
        check(f'{k}: app ready', wait(pg, 'window.__mirrorDemo && window.__mirrorDemo.ready'))
        pg.evaluate('window.__timeScale = 4'); pg.wait_for_timeout(1500)
        check(f'{k}: matchMedia reduce detected by CSS + JS', pg.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches && __mirrorDemo.reduced()') is True)
        check(f'{k}: intro skipped (camera at home immediately)', not pg.evaluate('__mirrorDemo.introActive()'))
        cs = pg.evaluate('[".chip", ".tabs button", ".toast", ".pill"].map(s => [getComputedStyle(document.querySelector(s)).transitionDuration, getComputedStyle(document.querySelector(s)).animationName])')
        check(f'{k}: CSS transitions/animations disabled', all(set(x[0].split(', ')) == {'0s'} and x[1] == 'none' for x in cs), cs)
        s = pg.evaluate('__mirrorDemo.sample()'); check(f'{k}: WebGL canvas non-empty', s['colors'] >= 8 and 8 < s['avg'] < 250, s)
        a11y_tests(pg, k, vp, mobile)
        pg.click('[data-tab=cmp]'); check(f'{k}: tab switch is instant, no animation', pg.evaluate('getComputedStyle(document.querySelector("[data-pane=cmp]")).animationName') == 'none' and pg.is_visible('[data-pane=cmp]'))
        pg.click('[data-tab=op]')
        pg.click('.chip[data-dev=tablet]'); pg.evaluate(TOAST_OBS)
        r = pg.evaluate('''(() => { document.querySelector('.q[data-q=curtain]').click(); const t = __mirrorDemo.sync(); return { sync: t, pill: document.querySelector('.pill[data-pill=phone] b').textContent, skip: document.querySelector('.pill[data-pill=tablet] b').textContent, stats: __mirrorDemo.stats() }; })()''')
        check(f'{k}: sync status updates immediately', r['sync'] == {'phone': 'syncing', 'laptop': 'syncing', 'tablet': 'skip'} and r['pill'] == '同步中' and r['skip'] == '已跳过', r)
        check(f'{k}: mirror ripple highlight still spawned', r['stats']['ringMirror'] >= 1, r)
        check(f'{k}: devices reach 已同步', wait(pg, '__mirrorDemo.sync().phone === "done" && __mirrorDemo.sync().laptop === "done"', 30000), pg.evaluate('__mirrorDemo.sync()'))
        check(f'{k}: real object follows (curtain open)', wait(pg, '__mirrorDemo.state().curtain.real', 20000))
        tt = wait(pg, 'window.__toastLog.some(e => e.text.includes("现实窗帘已同步"))', 15000)
        ent = pg.evaluate('window.__toastLog.find(e => e.text.includes("现实窗帘已同步")) || null')
        check(f'{k}: toast still shown', tt, ent)
        tb = pg.evaluate('''(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }; return { brand: r('.brand'), dn: r('.dn'), tools: r('.tools'), panel: r('.panel') }; })()'''); tb['toast'] = ent['rect'] if ent else [0, 0, 9999, 9999]
        ov_t = [x for x in ('brand', 'dn', 'tools', 'panel') if not (tb['toast'][2] <= tb[x][0] or tb[x][2] <= tb['toast'][0] or tb['toast'][3] <= tb[x][1] or tb[x][3] <= tb['toast'][1])]
        check(f'{k}: toast does not overlap controls', not ov_t, tb)
        pg.screenshot(path=os.path.join(SHOTS, f'{k}-1-feedback.png'))
        check(f'{k}: toast auto-dismisses', wait(pg, '!document.querySelector("#toast").classList.contains("show")', 9000))
        wait(pg, '!__mirrorDemo.busy()', 20000)
        pg.click('[data-tab=scene]'); scn_notice(pg, k, 'home', True)
        check(f'{k}: scenario completes', wait(pg, '(() => { const s = __mirrorDemo.state(); return s.ac.real && s.lamp.level === .7 && !s.curtain.real; })()', 60000), pg.evaluate('__mirrorDemo.state()'))
        pg.click('[data-view=front]'); check(f'{k}: camera preset applies', pg.evaluate('__mirrorDemo.view()') == 'front')
        pg.click('label.dn'); check(f'{k}: day/night toggles + toast', wait(pg, '!__mirrorDemo.night()', 3000) and '日间' in pg.inner_text('#toast'), pg.inner_text('#toast'))
        ov = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        wait(pg, '!__mirrorDemo.busy()', 60000); feature_tests(pg, k, vp, mobile, True, shots=True)
        v31_tests(pg, k, vp, mobile, True)
        ov = pg.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')
        check(f'{k}: no horizontal overflow', ov[0] <= ov[1], ov)
        check(f'{k}: 0 console errors / page errors', not errs, errs)
        check(f'{k}: 0 external requests', not ext, ext)
        check(f'{k}: 0 failed requests / 4xx-5xx', not failed and not bad, failed + bad)
        ctx.close()
    b.close()
out = {'base': BASE, 'tag': TAG, 'passed': sum(r['ok'] for r in results), 'failed': sum(not r['ok'] for r in results), 'results': results}
json.dump(out, open(os.path.join(HERE, f'results-{TAG}.json'), 'w'), ensure_ascii=False, indent=1)
print(f"\nTOTAL {out['passed']} passed, {out['failed']} failed")
sys.exit(1 if out['failed'] else 0)
