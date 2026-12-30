"""Build vr/game-arena/fps-arena-mobile.html from fps-arena.html.

The fork is a thin delta:
  1. the look handler's pointer-lock gate also accepts window.__touchLook,
  2. mobile-controls.js is loaded,
  3. a touch overlay (joystick + look pad + buttons) is injected before </body>.
Everything else - the whole game - stays byte-identical to the PC build.
"""
BASE = "C:/Users/zerou/tmp/agy_vet_20261225/repo/vr/game-arena"
src = open(f"{BASE}/fps-arena.html", encoding="utf-8").read()

gate_old = "if (!state.gameStarted || state.paused || !document.pointerLockElement) return;"
gate_new = "if (!state.gameStarted || state.paused || (!document.pointerLockElement && !window.__touchLook)) return;"
assert src.count(gate_old) == 1, f"gate found {src.count(gate_old)} times"
src = src.replace(gate_old, gate_new)

head_anchor = "<script src=\"https://cdn.socket.io/4.7.4/socket.io.min.js\"></script>"
assert src.count(head_anchor) == 1
src = src.replace(head_anchor, head_anchor + "\n<script src=\"mobile-controls.js\"></script>")

LAYER = r"""
<!-- ===== MOBILE TOUCH LAYER (fork delta: added on top of the PC build) ===== -->
<style>
  #touch-layer { display: none; position: fixed; inset: 0; z-index: 600; pointer-events: none; }
  body.touch-mode #touch-layer { display: block; }
  body.touch-mode #crosshair { display: block; }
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
<script>
(function() {
  var MC = window.MobileControls;
  if (!MC) return;
  if (MC.isTouchDevice(navigator)) document.body.classList.add('touch-mode');
  window.__touchLook = true;  // opens the look gate in the fork

  function key(code, down) {
    var ev = new KeyboardEvent(down ? 'keydown' : 'keyup', { code: code, key: code, bubbles: true });
    document.dispatchEvent(ev);
  }
  function mouse(button, down) {
    // Dispatch on the canvas when there is one: two fps-v5 games listen there
    // (not on document), and the event still bubbles up to document listeners.
    var ev = new MouseEvent(down ? 'mousedown' : 'mouseup', { button: button, bubbles: true });
    var c = document.querySelector('canvas');
    (c || document).dispatchEvent(ev);
  }

  // ---- joystick -> WASD ----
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
  stick.addEventListener('touchend', function() {
    held.forEach(function(c) { key(c, false); }); held = [];
    knob.style.transform = ''; }, { passive: true });

  // ---- look pad -> synthetic mousemove (gate opened by __touchLook) ----
  var look = document.getElementById('tl-look'), last = null;
  look.addEventListener('touchstart', function(ev) { var t = ev.touches[0]; last = { x: t.clientX, y: t.clientY }; }, { passive: true });
  look.addEventListener('touchmove', function(ev) {
    if (!last) return;
    var t = ev.touches[0];
    var d = MC.touchToLook(t.clientX - last.x, t.clientY - last.y, 1.2);
    last = { x: t.clientX, y: t.clientY };
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, movementX: -d.yaw, movementY: -d.pitch }));
    ev.preventDefault();
  }, { passive: false });
  look.addEventListener('touchend', function() { last = null; }, { passive: true });

  // ---- buttons ----
  function bind(id, name) {
    var el = document.getElementById(id), a = MC.buttonAction(name);
    if (!a) return;
    function down(ev) { el.classList.add('on'); a.kind === 'mouse' ? mouse(a.code === 'Ads' ? 2 : 0, true) : key(a.code, true); ev.preventDefault(); }
    function up() { el.classList.remove('on'); a.kind === 'mouse' ? mouse(a.code === 'Ads' ? 2 : 0, false) : key(a.code, false); }
    el.addEventListener('touchstart', down, { passive: false });
    el.addEventListener('touchend', up, { passive: true });
    el.addEventListener('touchcancel', up, { passive: true });
  }
  bind('tl-fire', 'fire'); bind('tl-ads', 'ads'); bind('tl-jump', 'jump'); bind('tl-reload', 'reload');
  bind('tl-gren', 'grenade'); bind('tl-crouch', 'crouch'); bind('tl-sprint', 'sprint');
})();
</script>
"""

anchor = "</body>"
assert src.count(anchor) == 1
src = src.replace(anchor, LAYER + "\n</body>")
open(f"{BASE}/fps-arena-mobile.html", "w", encoding="utf-8", newline="").write(src)
print("wrote fps-arena-mobile.html:", len(src), "bytes")
