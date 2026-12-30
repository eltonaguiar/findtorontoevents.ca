"""Fork the fps-v5 prototypes into mobile (touch) versions.

Per game the look path differs, so each fork gets the minimal patch that
lets a synthetic mousemove drive the camera:

- prototype-krunker.html / prototype-realistic.html : PointerLockControls
  swallows mousemove unless isLocked, so the fork exposes the camera
  (window.__cam) and the touch layer rotates it directly.
- prototype-tactical.html : the engine's own mousemove returns early when
  !this.isLocked, and firing requires document.pointerLockElement - the fork
  accepts window.__touchLook for both.

Movement and action buttons replay KeyboardEvent / MouseEvent, so the games'
own input pipelines do the work. Run with the fps-v5 dir as cwd.
"""
import re

GAMES = ["prototype-krunker.html", "prototype-realistic.html", "prototype-tactical.html"]

CSS = """
<style>
  #touch-layer { display: none; position: fixed; inset: 0; z-index: 9000; pointer-events: none; }
  body.touch-mode #touch-layer { display: block; }
  #tl-look { position: absolute; inset: 0 0 33% 0; pointer-events: auto; touch-action: none; }
  #tl-stick { position: absolute; left: 18px; bottom: 74px; width: 132px; height: 132px; border-radius: 50%;
              background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.18); pointer-events: auto; touch-action: none; }
  #tl-knob { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%;
             background: rgba(120,200,255,0.35); border: 1px solid rgba(120,200,255,0.6); }
  .tl-btn { position: absolute; pointer-events: auto; width: 58px; height: 58px; border-radius: 50%;
            background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.25); color: #cfe8ff;
            font: 600 10px/58px system-ui, sans-serif; text-align: center; user-select: none; touch-action: none; }
  .tl-btn.on { background: rgba(120,200,255,0.35); }
  #tl-fire  { right: 22px; bottom: 92px; width: 74px; height: 74px; font-size: 12px; line-height: 74px; }
  #tl-ads   { right: 106px; bottom: 168px; }
  #tl-jump  { right: 26px; bottom: 180px; }
  #tl-reload{ right: 108px; bottom: 92px; }
  #tl-gren  { right: 26px; bottom: 262px; }
  #tl-crouch{ left: 164px; bottom: 90px; }
  #tl-sprint{ left: 164px; bottom: 160px; }
</style>
"""

LAYER_HTML = """
<div id="touch-layer">
  <div id="tl-look"></div>
  <div id="tl-stick"><div id="tl-knob"></div></div>
  <div class="tl-btn" id="tl-fire">FIRE</div>
  <div class="tl-btn" id="tl-ads">ADS</div>
  <div class="tl-btn" id="tl-jump">JUMP</div>
  <div class="tl-btn" id="tl-reload">RLD</div>
  <div class="tl-btn" id="tl-gren">Nade</div>
  <div class="tl-btn" id="tl-crouch">CROUCH</div>
  <div class="tl-btn" id="tl-sprint">SPRINT</div>
</div>
"""


def layer_js(look_mode):
    look = ""
    if look_mode == "camera":
        look = """
  var cam = window.__cam;
  look.addEventListener('touchmove', function(ev) {
    if (!last || !cam) return;
    var t = ev.touches[0];
    var d = MC.touchToLook(t.clientX - last.x, t.clientY - last.y, 1);
    cam.rotation.y += d.yaw * 2.2;
    cam.rotation.x = Math.max(-1.45, Math.min(1.45, cam.rotation.x + d.pitch * 2.2));
    last = { x: t.clientX, y: t.clientY };
    ev.preventDefault();
  }, { passive: false });"""
    else:
        look = """
  look.addEventListener('touchmove', function(ev) {
    if (!last) return;
    var t = ev.touches[0];
    var d = MC.touchToLook(t.clientX - last.x, t.clientY - last.y, 1.2);
    last = { x: t.clientX, y: t.clientY };
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: -d.yaw, movementY: -d.pitch }));
    ev.preventDefault();
  }, { passive: false });"""
    return """
<script>
(function() {
  var MC = window.MobileControls;
  if (!MC) return;
  if (MC.isTouchDevice(navigator)) document.body.classList.add('touch-mode');
  window.__touchLook = true;

  function key(code, down) {
    document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: code, key: code, bubbles: true }));
  }
  function mouse(button, down) {
    // Dispatch on the canvas when there is one: these games listen there,
    // and the event still bubbles up to document listeners.
    var ev = new MouseEvent(down ? 'mousedown' : 'mouseup', { button: button, bubbles: true });
    var c = document.querySelector('canvas');
    (c || document).dispatchEvent(ev);
  }

  var stick = document.getElementById('tl-stick'), knob = document.getElementById('tl-knob');
  var held = [];
  function stickMove(ev) {
    var r = stick.getBoundingClientRect();
    var t = ev.touches[0] || ev;
    var dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    knob.style.transform = 'translate(' + dx * 0.6 + 'px,' + dy * 0.6 + 'px)';
    var codes = MC.moveToKeyCodes(MC.joystickToMove(dx, dy, r.width / 2));
    held.forEach(function(c) { if (codes.indexOf(c) < 0) key(c, false); });
    codes.forEach(function(c) { if (held.indexOf(c) < 0) key(c, true); });
    held = codes;
    ev.preventDefault();
  }
  stick.addEventListener('touchstart', stickMove, { passive: false });
  stick.addEventListener('touchmove', stickMove, { passive: false });
  stick.addEventListener('touchend', function() { held.forEach(function(c) { key(c, false); }); held = []; knob.style.transform = ''; }, { passive: true });

  var look = document.getElementById('tl-look'), last = null;
  look.addEventListener('touchstart', function(ev) { var t = ev.touches[0]; last = { x: t.clientX, y: t.clientY }; }, { passive: true });
  look.addEventListener('touchend', function() { last = null; }, { passive: true });""" + look + """

  function bind(id, name) {
    var el = document.getElementById(id), a = MC.buttonAction(name);
    if (!a) return;
    el.addEventListener('touchstart', function(ev) { el.classList.add('on'); a.kind === 'mouse' ? mouse(a.code === 'Ads' ? 2 : 0, true) : key(a.code, true); ev.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', function() { el.classList.remove('on'); a.kind === 'mouse' ? mouse(a.code === 'Ads' ? 2 : 0, false) : key(a.code, false); }, { passive: true });
    el.addEventListener('touchcancel', function() { el.classList.remove('on'); }, { passive: true });
  }
  bind('tl-fire', 'fire'); bind('tl-ads', 'ads'); bind('tl-jump', 'jump'); bind('tl-reload', 'reload');
  bind('tl-gren', 'grenade'); bind('tl-crouch', 'crouch'); bind('tl-sprint', 'sprint');
})();
</script>
"""


def build(name):
    src = open(name, encoding="utf-8").read()
    if name == "prototype-tactical.html":
        old = "if (!this.isLocked) return;"
        assert src.count(old) == 1, f"{name}: look gate x{src.count(old)}"
        src = src.replace(old, "if (!this.isLocked && !window.__touchLook) return;")
        old = "if (e.button === 0 && document.pointerLockElement) firing = true"
        assert src.count(old) == 1, f"{name}: fire gate x{src.count(old)}"
        src = src.replace(old, "if (e.button === 0 && (document.pointerLockElement || window.__touchLook)) firing = true")
        look_mode = "events"
    else:
        old = "const controls = new PointerLockControls(camera, document.body);"
        assert src.count(old) == 1, f"{name}: controls x{src.count(old)}"
        src = src.replace(old, old + "\nwindow.__cam = camera; // mobile fork: touch look rotates the camera directly")
        look_mode = "camera"
    head = re.search(r'<script[^>]*src="[^"]*mobile-controls', src)
    if not head:
        anchor = re.search(r'<script[^>]*type="importmap"[^>]*>.*?</script>', src, re.S)
        assert anchor, f"{name}: no importmap anchor"
        src = src.replace(anchor.group(0), '<script src="../mobile-controls.js"></script>\n' + anchor.group(0))
    assert "</body>" in src
    src = src.replace("</body>", CSS + LAYER_HTML + layer_js(look_mode) + "\n</body>")
    out = name.replace(".html", "-mobile.html")
    open(out, "w", encoding="utf-8").write(src)
    print("wrote", out, len(src), "bytes, look:", look_mode)


for g in GAMES:
    build(g)
