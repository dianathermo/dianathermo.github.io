// =====================================================================
//  Interfata termostat - servita de ESPHome ca /0.js (web_server js_include)
//  Vorbeste cu placa prin SSE (/events) si REST (POST /<domain>/<Nume>/...).
//  Fara resurse externe: merge si fara internet / prin WireGuard.
// =====================================================================

// Doua moduri:
//  - local:   servita de placa (/0.js), vorbeste prin SSE /events + REST
//  - distanta: pagina de pe GitHub Pages defineste window.THERMO_MQTT = {host, port}; vorbeste prin
//              MQTT peste WSS cu HiveMQ Cloud (topicuri termostat/<domain>/<object_id>/state|command)
const MQTT_CFG = window.THERMO_MQTT || null;
const MODE = MQTT_CFG ? "mqtt" : "local";
const PREFIX = "termostat";

// "sensor/Temperatura camera" si "sensor/temperatura_camera" -> aceeasi cheie (object_id ESPHome)
const slug = (n) => n.toLowerCase().replace(/ /g, "_").replace(/[^a-z0-9_-]/g, "_");
const norm = (k) => { const i = k.indexOf("/"); return i < 0 ? k : k.slice(0, i) + "/" + slug(k.slice(i + 1)); };
const keyed = () => new Proxy({}, {
  get: (t, k) => (typeof k === "string" ? t[norm(k)] : t[k]),
  set: (t, k, v) => { t[typeof k === "string" ? norm(k) : k] = v; return true; },
  deleteProperty: (t, k) => { delete t[typeof k === "string" ? norm(k) : k]; return true; },
});
const S = keyed();        // starea entitatilor: "domain/Nume" -> {value, state, option, min_value, ...}
const pending = keyed();  // numere modificate local, inca netrimise / neconfirmate
let mq = null;            // clientul MQTT (modul distanta)

// trimite dupa 500 ms de liniste; ignora ecoul placii inca 1,5 s ca valoarea sa nu sara inapoi
function debounced(id, send) {
  clearTimeout(pending[id]);
  const tok = setTimeout(() => {
    send();
    setTimeout(() => { if (pending[id] === tok) delete pending[id]; }, 1500);
  }, 500);
  pending[id] = tok;
}

// ------------------------------------------------------------- REST
const enc = encodeURIComponent;
const post = (path) => fetch(path, { method: "POST", body: "" }).catch(() => toast("Nu am putut trimite comanda"));
// in modul distanta comenzile pleaca pe termostat/<domain>/<object_id>/command
const cmd = (domain, name, payload) => {
  if (!mq || !mq.connected) { toast("Nu sunt conectat la server"); return Promise.resolve(); }
  mq.publish(`${PREFIX}/${domain}/${slug(name)}/command`, String(payload), { qos: 1 });
  return Promise.resolve({ ok: true });
};
const remote = MODE === "mqtt";
const setNumber = (name, v) => (remote ? cmd("number", name, v) : post(`/number/${enc(name)}/set?value=${v}`));
const setSelect = (name, o) => (remote ? cmd("select", name, o) : post(`/select/${enc(name)}/set?option=${enc(o)}`));
const press = (name) => (remote ? cmd("button", name, "PRESS") : post(`/button/${enc(name)}/press`));
const setSwitch = (name, on) => (remote ? cmd("switch", name, on ? "ON" : "OFF") : post(`/switch/${enc(name)}/${on ? "turn_on" : "turn_off"}`));
const setText = (name, v) => (remote ? cmd("text", name, v) : post(`/text/${enc(name)}/set?value=${enc(v)}`));

// ------------------------------------------------------------- utilitare
const $ = (sel, root = document) => root.querySelector(sel);
const val = (id) => (S[id] ? S[id].value : undefined);
const num = (id) => { const v = val(id); return v === null || v === undefined || v === "" ? NaN : Number(v); };
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString("ro-RO", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–");
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (v !== false && v !== undefined) el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
};
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

// ------------------------------------------------------------- stil
document.head.append(h("meta", { name: "viewport", content: "width=device-width,initial-scale=1,viewport-fit=cover" }));
document.head.append(h("meta", { name: "theme-color", content: "#14161c" }));
document.title = "Termostat";
document.head.append(h("style", {}, `
:root{--bg:#f3f1ee;--card:#fff;--ink:#1d1f24;--mute:#7a7d86;--line:#e5e2dd;--heat:#ff7a2f;--heat2:#ffb259;--cool:#3b9dff;--ok:#2fbf71;--bad:#e5484d;--track:#d6d0c7;--shadow:0 1px 2px rgba(0,0,0,.05),0 8px 24px rgba(0,0,0,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#14161c;--card:#1d2028;--ink:#eef0f4;--mute:#8d93a1;--line:#2a2e38;--track:#41475a;--shadow:0 1px 2px rgba(0,0,0,.3),0 8px 24px rgba(0,0,0,.25)}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
esp-app{display:none}
main{max-width:520px;margin:0 auto;padding:12px 16px 40px}
header{display:flex;align-items:center;justify-content:space-between;padding:6px 2px 4px}
header h1{font-size:20px;margin:0;font-weight:650;letter-spacing:-.01em}
.pills{display:flex;gap:6px}
.pill{font-size:12px;padding:3px 9px;border-radius:99px;background:var(--card);color:var(--mute);box-shadow:var(--shadow);display:flex;align-items:center;gap:5px}
.dot{width:7px;height:7px;border-radius:50%;background:var(--mute)}
.dot.on{background:var(--ok)}.dot.off{background:var(--bad)}
.card{background:var(--card);border-radius:20px;box-shadow:var(--shadow);padding:16px}
.dialwrap{position:relative;margin:8px auto 0;width:100%;max-width:360px;aspect-ratio:1}
.dialwrap>svg{width:100%;height:100%;touch-action:none;user-select:none}
.tick{stroke:var(--track);stroke-width:3;stroke-linecap:round;transition:stroke .5s}
.tick.hot{stroke:var(--heat)}.tick.cold{stroke:var(--cool)}
.knob{fill:var(--card);stroke:var(--ink);stroke-width:3;cursor:grab;transition:transform .15s}
.knob.drag{cursor:grabbing}
.roommark{fill:var(--ink)}
.glow{opacity:0;transition:opacity .8s}
.heating .glow{opacity:1;animation:breathe 3s ease-in-out infinite}
@keyframes breathe{0%,100%{opacity:.45}50%{opacity:1}}
.center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.center .lbl{font-size:13px;color:var(--mute);letter-spacing:.04em;text-transform:uppercase}
.center .big{font-size:clamp(54px,17vw,76px);font-weight:300;letter-spacing:-.04em;line-height:1;font-variant-numeric:tabular-nums}
.center .big sup{font-size:.38em;font-weight:400;vertical-align:.95em;margin-left:2px}
.center .sub{font-size:13px;color:var(--mute);margin-top:4px}
.target{margin-top:12px;display:flex;align-items:center;gap:6px;font-size:15px;padding:5px 12px;border-radius:99px;background:var(--bg);font-variant-numeric:tabular-nums}
.heating .target{background:linear-gradient(90deg,var(--heat),var(--heat2));color:#fff}
.flame{width:16px;height:16px;display:none}
.heating .flame{display:block;animation:flick 1.2s ease-in-out infinite;transform-origin:50% 90%}
@keyframes flick{0%,100%{transform:scale(1) rotate(-2deg)}50%{transform:scale(1.12) rotate(3deg)}}
.pm{position:absolute;bottom:6%;width:52px;height:52px;border-radius:50%;border:0;background:var(--bg);color:var(--ink);font-size:26px;cursor:pointer;box-shadow:var(--shadow)}
.pm:active{transform:scale(.94)}
.pm.minus{left:12%}.pm.plus{right:12%}
.status{text-align:center;margin-top:2px;font-size:14px;color:var(--mute);min-height:20px}
.status b{color:var(--ink);font-weight:600}
.seg{display:flex;background:var(--bg);border-radius:14px;padding:4px;margin-top:14px}
.seg button{flex:1;border:0;background:transparent;color:var(--mute);padding:9px 0;border-radius:10px;font:inherit;font-weight:550;cursor:pointer;transition:.2s}
.seg button.act{background:var(--ink);color:var(--card);box-shadow:var(--shadow)}
.boost{margin-top:10px;width:100%;border:0;border-radius:14px;padding:11px;font:inherit;font-weight:600;cursor:pointer;background:var(--bg);color:var(--ink)}
.boost.on{background:linear-gradient(90deg,var(--heat),var(--heat2));color:#fff}
.row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.tile{background:var(--card);border-radius:18px;box-shadow:var(--shadow);padding:12px 14px;position:relative}
.tile .k{font-size:12px;color:var(--mute);text-transform:uppercase;letter-spacing:.04em}
.tile .v{font-size:26px;font-weight:500;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.tile .v small{font-size:14px;color:var(--mute);font-weight:400}
.tile .x{font-size:12px;color:var(--mute)}
.tile.wide{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between}
.flow{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;grid-column:1/-1}
.swap{width:40px;height:40px;border-radius:50%;border:0;background:var(--card);color:var(--ink);box-shadow:var(--shadow);font-size:18px;cursor:pointer}
.swap:active{transform:rotate(180deg);transition:transform .3s}
.bar{position:relative;height:26px;border-radius:8px;background:var(--bg);overflow:hidden;margin-top:8px}
.bar i{position:absolute;top:0;bottom:0;background:linear-gradient(90deg,var(--heat),var(--heat2));opacity:.85;border-radius:6px}
.bar .now{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--ink);border-radius:2px}
.hours{display:flex;justify-content:space-between;font-size:11px;color:var(--mute);margin-top:3px}
h2{font-size:13px;color:var(--mute);text-transform:uppercase;letter-spacing:.06em;margin:22px 4px 8px;font-weight:600}
details{background:var(--card);border-radius:16px;box-shadow:var(--shadow);margin-top:8px;overflow:hidden}
summary{list-style:none;padding:14px 16px;font-weight:600;cursor:pointer;display:flex;justify-content:space-between;align-items:center}
summary::-webkit-details-marker{display:none}
summary::after{content:"›";font-size:22px;color:var(--mute);transition:transform .2s}
details[open] summary::after{transform:rotate(90deg)}
.body{padding:0 16px 14px}
.f{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid var(--line)}
.f:first-child{border-top:0}
.f .n{flex:1}.f .n small{display:block;color:var(--mute);font-size:12px}
.step{display:flex;align-items:center;gap:4px}
.step button{width:34px;height:34px;border-radius:10px;border:0;background:var(--bg);color:var(--ink);font-size:18px;cursor:pointer}
.step span{min-width:64px;text-align:center;font-variant-numeric:tabular-nums}
select,input[type=text],input[type=password],input[type=time]{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:8px 10px;max-width:100%}
select{max-width:210px}
input[type=time]{width:104px}
.btn{border:0;border-radius:12px;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer;background:var(--bg);color:var(--ink)}
.btn.pri{background:var(--ink);color:var(--card)}.btn.danger{background:var(--bad);color:#fff}
.tog{position:relative;width:48px;height:28px;border-radius:99px;background:var(--track);border:0;cursor:pointer;transition:.2s}
.tog::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:.2s;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.tog.on{background:var(--ok)}.tog.on::after{left:23px}
.tog:disabled{opacity:.4}
.list{font-size:13px;color:var(--mute)}
.list div{padding:6px 0;border-top:1px dashed var(--line)}
.list div:first-child{border-top:0}
.pg{display:grid;grid-template-columns:auto 1fr auto auto;gap:6px 8px;align-items:center}
.pg .t{font-size:13px;color:var(--mute)}
.chart{position:relative;margin-top:6px}
.chart svg{width:100%;height:auto;display:block;touch-action:pan-y}
.chart .ax{fill:var(--mute);font-size:14px}
.chart .grid{stroke:var(--line);stroke-width:1}
.chart .ln{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.chart .cur{stroke:var(--mute);stroke-width:1;stroke-dasharray:3 3}
.tip{position:absolute;top:0;font-size:12px;background:var(--ink);color:var(--card);padding:4px 8px;border-radius:8px;pointer-events:none;white-space:nowrap;transform:translateX(-50%);display:none;z-index:2}
.legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--mute);margin-top:4px}
.legend i{display:inline-block;width:10px;height:3px;border-radius:2px;margin-right:4px;vertical-align:middle}
.rng{display:flex;gap:4px}
.rng button{border:0;background:var(--bg);color:var(--mute);font:inherit;font-size:12px;padding:4px 9px;border-radius:8px;cursor:pointer}
.rng button.act{background:var(--ink);color:var(--card)}
#login{position:fixed;inset:0;background:var(--bg);display:none;align-items:center;justify-content:center;z-index:20;padding:16px}
#login.show{display:flex}
#login .card{width:100%;max-width:360px;display:flex;flex-direction:column;gap:10px}
#login h2{margin:0 0 6px;color:var(--ink);text-transform:none;letter-spacing:0;font-size:22px}
#login input[type=text],#login input[type=password]{width:100%;padding:12px}
#login .err{color:var(--bad);font-size:13px;min-height:18px}
#banner{display:none;background:var(--bad);color:#fff;border-radius:12px;padding:8px 12px;font-size:13px;margin-top:8px}
#banner.show{display:block}
.pill.btnpill{cursor:pointer;border:0;font:inherit;font-size:12px}
#toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,40px);opacity:0;background:var(--ink);color:var(--card);padding:10px 16px;border-radius:12px;font-size:14px;transition:.3s;pointer-events:none;z-index:9}
#toast.show{transform:translate(-50%,0);opacity:1}
.offline main{opacity:.55}
`));

// ------------------------------------------------------------- cadran
const DIAL = { cx: 150, cy: 150, r: 128, ticks: 72, a0: -135, a1: 135 };
const polar = (a, r) => {
  const t = (a * Math.PI) / 180;
  return [DIAL.cx + r * Math.sin(t), DIAL.cy - r * Math.cos(t)];
};
const SVGNS = "http://www.w3.org/2000/svg";
const sv = (tag, attrs = {}) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

// ce setpoint regleaza cadranul, in functie de mod / perioada
function activeSetpoint() {
  const mode = val("select/Mod");
  const per = val("text_sensor/Perioada") || "";
  if (mode === "Manual") return { name: "Temp Manual", label: "Manual" };
  if (mode === "Oprit") return { name: "Temp Antiinghet", label: "Antiîngheț" };
  if (mode === "Service") return null;
  if (per.startsWith("Eco")) return { name: "Temp Eco", label: "Eco" };
  return { name: "Temp Confort", label: per === "Boost" ? "Boost" : "Confort" };
}

let dragVal = null;      // valoarea in timpul tragerii (inainte de trimitere)
const dialEls = {};

function buildDial() {
  const svg = sv("svg", { viewBox: "0 0 300 300" });
  const defs = sv("defs");
  defs.innerHTML = `<radialGradient id="g"><stop offset="55%" stop-color="#ff7a2f" stop-opacity="0"/><stop offset="80%" stop-color="#ff7a2f" stop-opacity=".22"/><stop offset="100%" stop-color="#ff7a2f" stop-opacity="0"/></radialGradient>`;
  svg.append(defs);
  svg.append(sv("circle", { class: "glow", cx: 150, cy: 150, r: 148, fill: "url(#g)" }));
  dialEls.ticks = [];
  for (let i = 0; i < DIAL.ticks; i++) {
    const a = DIAL.a0 + ((DIAL.a1 - DIAL.a0) * i) / (DIAL.ticks - 1);
    const [x1, y1] = polar(a, DIAL.r - 12);
    const [x2, y2] = polar(a, DIAL.r + (i % 6 === 0 ? 4 : 0));
    const t = sv("line", { class: "tick", x1, y1, x2, y2 });
    svg.append(t);
    dialEls.ticks.push({ el: t, a });
  }
  dialEls.room = sv("circle", { class: "roommark", r: 4 });
  dialEls.knob = sv("circle", { class: "knob", r: 13 });
  svg.append(dialEls.room, dialEls.knob);

  // tragere pe cadran pentru setpoint
  const toVal = (ev) => {
    const box = svg.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * 300 - DIAL.cx;
    const y = ((ev.clientY - box.top) / box.height) * 300 - DIAL.cy;
    let a = (Math.atan2(x, -y) * 180) / Math.PI;
    a = Math.max(DIAL.a0, Math.min(DIAL.a1, a));
    const sp = activeSetpoint(); if (!sp) return null;
    const n = S[`number/${sp.name}`]; if (!n) return null;
    const v = n.min_value + ((a - DIAL.a0) / (DIAL.a1 - DIAL.a0)) * (n.max_value - n.min_value);
    return Math.round(v / n.step) * n.step;
  };
  let dragging = false;
  svg.addEventListener("pointerdown", (ev) => {
    const box = svg.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * 300 - DIAL.cx;
    const y = ((ev.clientY - box.top) / box.height) * 300 - DIAL.cy;
    if (Math.hypot(x, y) < DIAL.r - 40) return;   // doar pe inel
    dragging = true; svg.setPointerCapture(ev.pointerId);
    dialEls.knob.classList.add("drag");
    dragVal = toVal(ev); render();
  });
  svg.addEventListener("pointermove", (ev) => { if (dragging) { dragVal = toVal(ev); render(); } });
  const end = () => {
    if (!dragging) return;
    dragging = false; dialEls.knob.classList.remove("drag");
    const sp = activeSetpoint();
    if (sp && dragVal !== null) { commitSetpoint(sp.name, dragVal); }
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  return svg;
}

function commitSetpoint(name, v) {
  const id = `number/${name}`;
  const n = S[id]; if (!n) return;
  v = Math.max(n.min_value, Math.min(n.max_value, v));
  v = Number(v.toFixed(2));
  dragVal = v; n.value = v; render();
  debounced(id, () => { setNumber(name, v); dragVal = null; });
}

const valToAngle = (v, n) => DIAL.a0 + ((v - n.min_value) / (n.max_value - n.min_value)) * (DIAL.a1 - DIAL.a0);

// animatie lina a temperaturii din centru
let shownRoom = NaN, lastRoom = NaN, roomAnim;
function animateRoom(target) {
  if (!Number.isFinite(target)) { shownRoom = lastRoom = NaN; $("#roomv").textContent = "–"; return; }
  if (target === lastRoom) return;            // animatia porneste doar la o valoare noua
  lastRoom = target;
  if (!Number.isFinite(shownRoom)) { shownRoom = target; $("#roomv").textContent = fmt(target); return; }
  cancelAnimationFrame(roomAnim);
  const from = shownRoom, t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - k, 3);
    shownRoom = from + (target - from) * e;
    $("#roomv").textContent = fmt(shownRoom);
    if (k < 1) roomAnim = requestAnimationFrame(step);
  };
  roomAnim = requestAnimationFrame(step);
}

// ------------------------------------------------------------- pagina
function stepper(name, unit = "", d = 1) {
  const id = `number/${name}`;
  const span = h("span", { "data-num": id, "data-d": d, "data-u": unit }, "–");
  const bump = (dir) => {
    const n = S[id]; if (!n) return;
    const v = Math.max(n.min_value, Math.min(n.max_value, Number(n.value) + dir * n.step));
    n.value = Number(v.toFixed(2)); render();
    debounced(id, () => setNumber(name, n.value));
  };
  return h("div", { class: "step" }, h("button", { onclick: () => bump(-1) }, "−"), span, h("button", { onclick: () => bump(1) }, "+"));
}
const field = (label, hint, control) => h("div", { class: "f" }, h("div", { class: "n" }, label, hint ? h("small", {}, hint) : null), control);

function selectBox(name, decorate) {
  const sel = h("select", { "data-sel": `select/${name}`, onchange: (e) => setSelect(name, e.target.value) });
  sel._decorate = decorate;
  return sel;
}

// un interval de program: start/stop ca ore (entitatile sunt minute de la miezul noptii)
function progRow(label, prefix) {
  const t = (suffix) => h("input", {
    type: "time", step: 300, "data-time": `number/${prefix} ${suffix}`,
    onchange: (e) => {
      const [hh, mm] = e.target.value.split(":").map(Number);
      if (Number.isFinite(hh)) setNumber(`${prefix} ${suffix}`, hh * 60 + (mm || 0));
    },
  });
  const off = h("button", {
    class: "btn", title: "Dezactivează intervalul",
    onclick: () => { const s = num(`number/${prefix} start`); setNumber(`${prefix} stop`, Number.isFinite(s) ? s : 0); },
  }, "✕");
  return [h("span", { class: "t" }, label), h("div", { class: "step" }, t("start"), "–", t("stop")), off, h("span")];
}

function build() {
  document.body.append(h("main", {},
    h("header", {},
      h("h1", {}, "Termostat"),
      h("div", { class: "pills" },
        h("span", { class: "pill", title: "Legătura cu placa" }, h("i", { class: "dot", id: "link" }), "Live"),
        h("span", { class: "pill", title: "WireGuard" }, h("i", { class: "dot", id: "wg" }), "VPN"),
        remote ? h("button", { class: "pill btnpill", onclick: logout }, "Ieșire") : null)),
    h("div", { id: "banner" }, "Termostatul nu e conectat la internet acum – vezi ultimele valori primite."),

    h("section", { class: "card", id: "hero" },
      h("div", { class: "dialwrap" },
        buildDial(),
        h("div", { class: "center" },
          h("div", { class: "lbl" }, "Cameră"),
          h("div", { class: "big" }, h("span", { id: "roomv" }, "–"), h("sup", {}, "°")),
          h("div", { class: "sub", id: "roomsub" }, ""),
          h("div", { class: "target" },
            (() => { const s = sv("svg", { class: "flame", viewBox: "0 0 24 24" }); s.innerHTML = '<path fill="currentColor" d="M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 1-3.5S9 11 11 11c0-4 1-9 1-9z"/>'; return s; })(),
            h("span", { id: "tlabel" }, "Țintă"), h("b", { id: "tval" }, "–"))),
        h("button", { class: "pm minus", "aria-label": "Mai rece", onclick: () => nudge(-1) }, "−"),
        h("button", { class: "pm plus", "aria-label": "Mai cald", onclick: () => nudge(1) }, "+")),
      h("div", { class: "status", id: "status" }),
      h("div", { class: "seg", id: "modes" },
        ...["Program", "Manual", "Oprit"].map((m) => h("button", { "data-mode": m, onclick: () => setSelect("Mod", m) }, m))),
      h("button", { class: "boost", id: "boost", onclick: () => press(val("sensor/Boost ramas") > 0 ? "Anuleaza boost" : "Boost") }, "Boost")),

    h("div", { class: "row" },
      h("div", { class: "flow" },
        h("div", { class: "tile" }, h("div", { class: "k" }, "Tur"), h("div", { class: "v", id: "tur" }, "–"), h("div", { class: "x" }, "plecare spre calorifere")),
        h("button", { class: "swap", title: "Inversează tur cu retur", onclick: () => { press("Inverseaza tur retur"); toast("Am inversat turul cu returul"); } }, "⇄"),
        h("div", { class: "tile" }, h("div", { class: "k" }, "Retur"), h("div", { class: "v", id: "retur" }, "–"), h("div", { class: "x" }, "întoarcere"))),
      h("div", { class: "tile" }, h("div", { class: "k" }, "Afară"), h("div", { class: "v", id: "outv" }, "–"), h("div", { class: "x", id: "outx" }, "")),
      h("div", { class: "tile" }, h("div", { class: "k" }, "Diferență ΔT"), h("div", { class: "v", id: "dt" }, "–"), h("div", { class: "x" }, "tur − retur")),
      h("div", { class: "tile wide" },
        h("div", {}, h("div", { class: "k" }, "Centrala azi"), h("div", { class: "x", id: "burner" }, "")),
        h("div", { class: "v", id: "today" }, "–")),
      h("div", { class: "tile wide" },
        h("div", { style: "flex:1" },
          h("div", { class: "k" }, "Programul de azi"),
          h("div", { class: "bar", id: "bar" }),
          h("div", { class: "hours" }, ...["00", "06", "12", "18", "24"].map((t) => h("span", {}, t))))),
      h("div", { class: "tile", style: "grid-column:1/-1" },
        h("div", { style: "display:flex;justify-content:space-between;align-items:center" },
          h("div", { class: "k" }, "Istoric"),
          h("div", { class: "rng", id: "rng" }, ...[6, 24, 48].map((hr) => h("button", { "data-h": hr, onclick: () => { histHours = hr; drawHistory(); } }, `${hr} h`)))),
        h("div", { id: "histmsg", class: "x" }),
        h("div", { class: "chart", id: "ch1" }),
        h("div", { class: "legend" }, h("span", {}, h("i", { style: "background:var(--ink)" }), "cameră"), h("span", {}, h("i", { style: "background:var(--heat)" }), "țintă"), h("span", {}, h("i", { style: "background:var(--heat2);height:8px;opacity:.5" }), "centrala pornită")),
        h("div", { class: "chart", id: "ch2" }),
        h("div", { class: "legend" }, h("span", {}, h("i", { style: "background:#e5484d" }), "tur"), h("span", {}, h("i", { style: "background:var(--cool)" }), "retur")),
        h("div", { class: "chart", id: "ch3" }),
        h("div", { class: "legend" }, h("span", {}, h("i", { style: "background:#8e6cf0" }), "afară")))),

    h("h2", {}, "Setări"),
    h("details", {}, h("summary", {}, "Temperaturi"), h("div", { class: "body" },
      field("Confort", "când ești acasă", stepper("Temp Confort", "°")),
      field("Eco", "noaptea / plecat", stepper("Temp Eco", "°")),
      field("Manual", "în modul Manual", stepper("Temp Manual", "°")),
      field("Antiîngheț", "în modul Oprit", stepper("Temp Antiinghet", "°")))),
    h("details", {}, h("summary", {}, "Program"), h("div", { class: "body" },
      h("div", { class: "list", style: "margin-bottom:8px" }, "Intervale de Confort; în rest e Eco. ✕ dezactivează un interval."),
      h("div", { class: "pg" },
        h("b", { style: "grid-column:1/-1" }, "Luni – Vineri"), ...progRow("1", "LV P1"), ...progRow("2", "LV P2"),
        h("b", { style: "grid-column:1/-1;margin-top:8px" }, "Sâmbătă – Duminică"), ...progRow("1", "SD P1"), ...progRow("2", "SD P2")))),
    h("details", {}, h("summary", {}, "Reglaj fin și protecții"), h("div", { class: "body" },
      field("Pornește sub țintă cu", "histerezis jos", stepper("Histerezis jos", "°")),
      field("Oprește peste țintă cu", "histerezis sus", stepper("Histerezis sus", "°")),
      field("Timp minim pornit", null, stepper("Timp minim pornit", " min", 0)),
      field("Timp minim oprit", null, stepper("Timp minim oprit", " min", 0)),
      field("Durată boost", null, stepper("Durata boost", " min", 0)),
      field("Senzor pierdut după", "fără citiri de la Xiaomi", stepper("Timeout senzor", " min", 0)),
      field("Calibrare senzor cameră", "se adaugă la citire", stepper("Calibrare senzor", "°")))),
    h("details", {}, h("summary", {}, "Senzori"), h("div", { class: "body" },
      field("Senzor cameră", h("span", { id: "roominfo" }), selectBox("Senzor camera", xiaomiLabel)),
      field("Senzor exterior", h("span", { id: "outinfo" }), selectBox("Senzor exterior", xiaomiLabel)),
      field("Senzor tur", null, selectBox("Senzor tur")),
      field("Senzor retur", null, selectBox("Senzor retur")),
      h("div", { class: "f" },
        h("button", { class: "btn", onclick: () => { press("Cauta DS18B20"); toast("Caut senzorii DS18B20…"); } }, "Caută DS18B20"),
        h("button", { class: "btn", onclick: () => press("Inverseaza tur retur") }, "Inversează tur/retur")),
      h("div", { class: "list", id: "xlist" }))),
    h("details", {}, h("summary", {}, "Wi-Fi"), h("div", { class: "body" },
      field("Conectat", h("span", { id: "wifiinfo" }), h("span")),
      field("Rețele ținute minte", h("span", { id: "savednets" }),
        h("button", { class: "btn", onclick: () => confirm("Uit rețeaua de rezervă?") && press("Uita reteaua de rezerva") }, "Uită rezerva")),
      h("div", { class: "list", style: "padding:6px 0 10px" },
        "Dacă rețeaua activă nu merge 3 minute, termostatul încearcă rezerva (și tot așa, pe rând). După ce îl muți pe altă rețea, îl găsești la: ",
        h("b", {}, "http://172.27.66.5"), " (prin WireGuard, de oriunde), ", h("b", {}, "http://termostat.local"),
        " sau IP-ul nou, publicat și pe MQTT la termostat/sensor/ip/state."),
      field("Rețea", "din ultima scanare sau scrisă de mână",
        h("span", {}, h("input", { type: "text", id: "ssid", list: "nets", placeholder: "nume rețea", autocomplete: "off" }), h("datalist", { id: "nets" }))),
      field("Parolă", null, h("input", { type: "password", id: "wpass", placeholder: "parola Wi-Fi" })),
      h("div", { class: "f" },
        h("span", { class: "list" }, "Dacă datele sunt greșite, după ~1 min pornește hotspotul „Termostat Setup”."),
        h("button", { class: "btn pri", onclick: applyWifi }, "Conectează")),
      h("div", { class: "list", id: "netlist" }))),
    h("details", { ontoggle: (e) => e.target.open && loadMqtt(), style: remote ? "display:none" : "" }, h("summary", {}, "MQTT (InfluxDB / Grafana)"), h("div", { class: "body" },
      field("Stare", h("span", { id: "mqttinfo" }), h("i", { class: "dot", id: "mqttdot" })),
      field("Broker", "prin WireGuard: 172.27.66.1", h("input", { type: "text", id: "mq_broker", placeholder: "din firmware", autocomplete: "off" })),
      field("Port", null, h("input", { type: "text", id: "mq_port", inputmode: "numeric", style: "width:90px", value: "1883" })),
      field("Utilizator", null, h("input", { type: "text", id: "mq_user", autocomplete: "off" })),
      field("Parolă", null, h("input", { type: "password", id: "mq_pass", autocomplete: "new-password" })),
      h("div", { class: "f" },
        h("button", { class: "btn", onclick: resetMqtt }, "Setările din firmware"),
        h("button", { class: "btn pri", onclick: saveMqtt }, "Salvează și repornește")))),
    h("details", {}, h("summary", {}, "Sistem"), h("div", { class: "body" },
      field("VPN (WireGuard)", null, h("span", { id: "wgtxt" }, "–")),
      field("Pornit de", null, h("span", { id: "uptime" }, "–")),
      field("Motiv ultim restart", null, h("span", { id: "reset" }, "–")),
      field("Mod Service", "comanzi releul de mână (test)", h("button", { class: "tog", id: "svc", onclick: () => setSelect("Mod", val("select/Mod") === "Service" ? "Program" : "Service") })),
      field("Releu centrală", "merge doar în Service", h("button", { class: "tog", id: "relay", onclick: () => setSwitch("Releu", !val("switch/Releu")) })),
      h("div", { class: "f" },
        h("button", { class: "btn", onclick: () => confirm("Repornești termostatul?") && press("Restart") }, "Repornește"),
        h("button", { class: "btn danger", onclick: () => confirm("Reset la fabrică: se șterg Wi-Fi-ul și TOATE setările. Sigur?") && confirm("Ultima confirmare: resetez?") && press("Reset fabrica") }, "Reset fabrică")))),
    h("div", { id: "toast" })));
  if (remote) document.body.append(buildLogin());
}

// ------------------------------------------------------------- modul distanta (MQTT / HiveMQ)
// limitele numerelor (prin MQTT vine doar valoarea); trebuie tinute la zi cu termostat.yaml
const NUM_META = {
  "Temp Confort": [10, 28, 0.5], "Temp Eco": [10, 28, 0.5], "Temp Manual": [10, 28, 0.5], "Temp Antiinghet": [0, 12, 0.5],
  "Histerezis jos": [0.1, 2, 0.1], "Histerezis sus": [0, 2, 0.1], "Timp minim pornit": [0, 30, 1], "Timp minim oprit": [0, 30, 1],
  "Timeout senzor": [5, 60, 1], "Calibrare senzor": [-3, 3, 0.1], "Durata boost": [15, 240, 15],
};
for (const g of ["LV", "SD"]) for (const p of ["P1", "P2"]) for (const s of ["start", "stop"]) NUM_META[`${g} ${p} ${s}`] = [0, 1440, 5];
const MODE_OPTIONS = ["Program", "Manual", "Oprit", "Service"];
const TEXT_SENSORS = new Set(["Stare", "Perioada", "IP", "Adrese DS18B20", "Senzori Xiaomi auziti", "Retele WiFi",
  "Motiv restart", "WiFi conectat la", "Retele salvate"].map(slug));

// listele select-urilor de senzori (pagina locala le primeste de la placa; prin MQTT le refacem)
function optionsFor(id, e) {
  let o = [NONE];
  if (id === norm("select/Mod")) return MODE_OPTIONS;
  if (id === norm("select/Senzor camera") || id === norm("select/Senzor exterior")) o = o.concat(Object.keys(xiaomiMap()));
  else if (id === norm("select/Senzor tur") || id === norm("select/Senzor retur"))
    o = o.concat(String(val("text_sensor/Adrese DS18B20") || "").split(" ").filter((a) => a.startsWith("0x")));
  if (e && e.value && !o.includes(e.value)) o.push(e.value);
  return o;
}
const NONE = "(niciunul)";

function buildLogin() {
  const saved = (() => { try { return JSON.parse(localStorage.getItem("thermo_login") || "null"); } catch { return null; } })();
  const user = h("input", { type: "text", placeholder: "utilizator", autocomplete: "username", autocapitalize: "none", value: saved ? saved.u : "" });
  const pass = h("input", { type: "password", placeholder: "parolă", autocomplete: "current-password" });
  const keep = h("input", { type: "checkbox", checked: true });
  const err = h("div", { class: "err" });
  const go = (u, p, remember) => {
    err.textContent = "Mă conectez…";
    connectMqtt(u, p, (ok, msg) => {
      if (ok) {
        $("#login").classList.remove("show");
        try { remember ? localStorage.setItem("thermo_login", JSON.stringify({ u, p })) : localStorage.removeItem("thermo_login"); } catch { /* fara stocare */ }
      } else err.textContent = msg;
    });
  };
  const form = h("form", { class: "card", onsubmit: (e) => { e.preventDefault(); go(user.value.trim(), pass.value, keep.checked); } },
    h("h2", {}, "Termostat"),
    h("div", { class: "list" }, "Intră cu utilizatorul și parola primite."),
    user, pass,
    h("label", { class: "list", style: "display:flex;gap:8px;align-items:center" }, keep, "Ține-mă minte pe acest telefon"),
    h("button", { class: "btn pri", type: "submit" }, "Intră"), err);
  const box = h("div", { id: "login", class: "show" }, form);
  if (saved && saved.p) setTimeout(() => go(saved.u, saved.p, true), 0);
  return box;
}

function logout() {
  try { localStorage.removeItem("thermo_login"); } catch { /* fara stocare */ }
  if (mq) mq.end(true);
  location.reload();
}

// MQTT peste WSS. done(ok, mesaj) se cheama o singura data, la prima conectare reusita sau la esec.
function connectMqtt(user, password, done) {
  if (mq) mq.end(true);
  let first = true;
  const finish = (ok, msg) => { if (first) { first = false; done(ok, msg); } };
  mq = window.mqtt.connect(`${MQTT_CFG.scheme || "wss"}://${MQTT_CFG.host}:${MQTT_CFG.port || 8884}/mqtt`, {
    username: user, password, clientId: `tel-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 5000, connectTimeout: 15000, clean: true,
  });
  mq.on("connect", () => {
    $("#link").className = "dot on"; document.body.classList.remove("offline");
    mq.subscribe([`${PREFIX}/+/+/state`, `${PREFIX}/status`, `${PREFIX}/history/csv`], { qos: 0 });
    finish(true);
    loadHistory();
  });
  mq.on("error", (e) => {
    const auth = /auth|not authorized|bad user/i.test(String(e && e.message));
    finish(false, auth ? "Utilizator sau parolă greșită." : "Nu mă pot conecta la server. Verifică internetul.");
    if (auth) mq.end(true);
  });
  mq.on("close", () => { $("#link").className = "dot off"; });
  mq.on("offline", () => { document.body.classList.add("offline"); });
  mq.on("message", onMqttMessage);
}

function onMqttMessage(topic, buf) {
  const p = buf.toString();
  if (topic === `${PREFIX}/status`) { $("#banner").classList.toggle("show", p !== "online"); return; }
  if (topic === `${PREFIX}/history/csv`) { onHistoryChunk(p); return; }
  const parts = topic.split("/");          // termostat/<domain>/<object_id>/state
  if (parts.length !== 4) return;
  // ESPHome publica senzorii de text tot sub "sensor/"; ii mutam la text_sensor ca in pagina locala
  const domain = parts[1] === "sensor" && TEXT_SENSORS.has(parts[2]) ? "text_sensor" : parts[1];
  const id = `${domain}/${parts[2]}`;
  if (pending[id]) return;
  let value = p;
  if (domain === "binary_sensor" || domain === "switch") value = p === "ON";
  else if (domain === "sensor" || domain === "number") value = p === "nan" || p === "" ? null : Number(p);
  S[id] = Object.assign(S[id] || {}, { domain, value, state: p });
  schedule();
}

// istoricul prin MQTT: cerem cu un id, placa raspunde in bucati "<id> <i> <n>\n<csv>"
let histReq = null;
function requestHistoryMqtt() {
  if (!mq || !mq.connected) return;
  histReq = { id: Math.random().toString(36).slice(2, 10), parts: [], n: 0, got: 0 };
  mq.publish(`${PREFIX}/history/get`, histReq.id, { qos: 0 });
  const id = histReq.id;
  setTimeout(() => { if (histReq && histReq.id === id && histReq.got < histReq.n) { histReq = null; drawHistory(); } }, 15000);
}
function onHistoryChunk(p) {
  const nl = p.indexOf("\n");
  const [id, i, n] = p.slice(0, nl).split(" ");
  if (!histReq || id !== histReq.id) return;
  histReq.n = Number(n);
  if (histReq.parts[i] === undefined) { histReq.parts[i] = p.slice(nl + 1); histReq.got++; }
  if (histReq.got === histReq.n) { parseHistory(histReq.parts.join("")); histReq = null; drawHistory(); }
}

function nudge(dir) {
  const sp = activeSetpoint(); if (!sp) return;
  const n = S[`number/${sp.name}`]; if (!n) return;
  commitSetpoint(sp.name, (dragVal ?? Number(n.value)) + dir * n.step);
}

function applyWifi() {
  const ssid = $("#ssid").value.trim(), pass = $("#wpass").value;
  if (!ssid) return toast("Scrie numele rețelei");
  if (!confirm(`Mă mut pe rețeaua „${ssid}”? Pagina se va deconecta.`)) return;
  setText("WiFi nume", ssid).then(() => setText("WiFi parola", pass)).then(() => press("Aplica WiFi"));
  $("#wpass").value = "";
  toast("Mă conectez la noua rețea…");
}

// setarile brokerului: GET/POST /mqtt-config (parola nu se citeste niciodata inapoi)
let mqttHasPass = false;
async function loadMqtt() {
  try {
    const c = await (await fetch("/mqtt-config", { cache: "no-store" })).json();
    $("#mq_broker").value = c.broker; $("#mq_port").value = c.port; $("#mq_user").value = c.user;
    mqttHasPass = c.has_pass;
    $("#mq_pass").placeholder = c.has_pass ? "neschimbată" : "";
    $("#mq_broker").placeholder = c.source === "firmware" ? "din firmware (secrets.yaml)" : "";
  } catch { toast("Nu am putut citi setările MQTT"); }
}
function saveMqtt() {
  const broker = $("#mq_broker").value.trim(), port = $("#mq_port").value.trim(), user = $("#mq_user").value.trim(), pass = $("#mq_pass").value;
  if (!broker) return toast("Scrie adresa brokerului");
  if (!confirm(`Salvez brokerul ${broker}:${port} și repornesc termostatul (~20 s)?`)) return;
  const keep = !pass && mqttHasPass ? "&keep_pass=1" : "";
  post(`/mqtt-config?broker=${enc(broker)}&port=${enc(port)}&user=${enc(user)}&pass=${enc(pass)}${keep}`);
  $("#mq_pass").value = "";
  toast("Salvat. Termostatul repornește…");
}
function resetMqtt() {
  if (!confirm("Revin la brokerul din firmware și repornesc?")) return;
  post("/mqtt-config?reset=1");
  toast("Repornesc cu setările din firmware…");
}

// "A4:C1:38:07:AA:5E: 25.1°C 43% bat 72%, -78 dBm (pvvx) | ..." -> {mac: text}
function xiaomiMap() {
  const m = {};
  for (const part of String(val("text_sensor/Senzori Xiaomi auziti") || "").split(" | ")) {
    const i = part.indexOf(": ");
    if (i > 0) m[part.slice(0, i)] = part.slice(i + 2);
  }
  return m;
}
function xiaomiLabel(opt) {
  const info = xiaomiMap()[opt];
  if (!info) return opt;
  const t = info.match(/^(-?[\d.]+)°C/);
  return t ? `${opt.slice(9)} · ${fmt(Number(t[1]))}°` : `${opt.slice(9)} · fără date`;
}

// ------------------------------------------------------------- randare
function render() {
  const heating = val("binary_sensor/Centrala") === true;
  $("#hero").classList.toggle("heating", heating);

  // centru
  animateRoom(num("sensor/Temperatura camera"));
  const hum = num("sensor/Umiditate"), bat = num("sensor/Baterie senzor");
  $("#roomsub").textContent = [Number.isFinite(hum) ? `${fmt(hum, 0)}% umiditate` : null, Number.isFinite(bat) ? `baterie ${fmt(bat, 0)}%` : null].filter(Boolean).join(" · ");

  const sp = activeSetpoint();
  const n = sp ? S[`number/${sp.name}`] : null;
  const tv = dragVal ?? (n ? Number(n.value) : num("sensor/Temperatura tinta"));
  $("#tlabel").textContent = sp ? sp.label : "Service";
  $("#tval").textContent = sp ? `${fmt(tv)}°` : "";

  // inel (fara valoare inca -> fara buton pe inel)
  if (n && Number.isFinite(tv)) {
    const ta = valToAngle(tv, n);
    const room = num("sensor/Temperatura camera");
    const ra = Number.isFinite(room) ? valToAngle(Math.max(n.min_value, Math.min(n.max_value, room)), n) : null;
    for (const t of dialEls.ticks) {
      const lo = Math.min(ta, ra ?? ta), hi = Math.max(ta, ra ?? ta);
      const inside = ra !== null && t.a >= lo && t.a <= hi;
      t.el.classList.toggle("hot", inside && ta > ra);
      t.el.classList.toggle("cold", inside && ta <= ra);
    }
    const [kx, ky] = polar(ta, DIAL.r - 6);
    dialEls.knob.setAttribute("cx", kx); dialEls.knob.setAttribute("cy", ky);
    dialEls.knob.style.display = "";
    if (ra !== null) { const [rx, ry] = polar(ra, DIAL.r - 22); dialEls.room.setAttribute("cx", rx); dialEls.room.setAttribute("cy", ry); dialEls.room.style.display = ""; }
    else dialEls.room.style.display = "none";
  } else {
    dialEls.knob.style.display = "none";
    for (const t of dialEls.ticks) t.el.classList.remove("hot", "cold");
  }

  // stare
  const st = val("text_sensor/Stare") || "";
  const friendly = {
    "Incalzeste": "Încălzește", "In asteptare": "În așteptare", "Senzor pierdut - oprit": "Senzorul din cameră nu răspunde – centrala oprită",
    "Incalzeste (timp minim)": "Încălzește (timp minim pornit)", "Asteapta (timp minim oprit)": "Așteaptă (timp minim oprit)",
    "Service - releu pornit": "Service – releu pornit", "Service - releu oprit": "Service – releu oprit",
  }[st] || st;
  $("#status").innerHTML = "";
  $("#status").append(h("b", {}, friendly), val("text_sensor/Perioada") ? ` · ${String(val("text_sensor/Perioada")).replace("Antiinghet", "Antiîngheț").replace("fara ora", "fără oră")}` : "");

  // moduri + boost
  const mode = val("select/Mod");
  for (const b of $("#modes").children) b.classList.toggle("act", b.dataset.mode === mode);
  const left = num("sensor/Boost ramas");
  const boost = $("#boost");
  boost.classList.toggle("on", left > 0);
  boost.textContent = left > 0 ? `Boost activ · încă ${fmt(left, 0)} min (oprește)` : `Boost ${fmt(num("number/Durata boost"), 0)} min`;

  // tur / retur
  const tile = (id, v, d = 1) => { $(id).innerHTML = ""; $(id).append(fmt(v, d), h("small", {}, Number.isFinite(v) ? " °C" : "")); };
  tile("#tur", num("sensor/Tur")); tile("#retur", num("sensor/Retur")); tile("#dt", num("sensor/Delta T"));
  tile("#outv", num("sensor/Temperatura exterioara"));
  const oh = num("sensor/Umiditate exterior"), ob = num("sensor/Baterie exterior");
  $("#outx").textContent = val("select/Senzor exterior") && val("select/Senzor exterior") !== "(niciunul)"
    ? [Number.isFinite(oh) ? `${fmt(oh, 0)}% umiditate` : null, Number.isFinite(ob) ? `baterie ${fmt(ob, 0)}%` : null].filter(Boolean).join(" · ") || "aștept citirea"
    : "alege senzorul în Setări → Senzori";
  const today = num("sensor/Functionare azi");
  $("#today").innerHTML = ""; $("#today").append(Number.isFinite(today) ? (today >= 60 ? `${Math.floor(today / 60)} h ${today % 60}` : fmt(today, 0)) : "–", h("small", {}, Number.isFinite(today) ? " min" : ""));
  $("#burner").textContent = heating ? "🔥 pornită acum" : "oprită acum";

  // program azi
  const now = new Date(), wk = now.getDay() === 0 || now.getDay() === 6, p = wk ? "SD" : "LV";
  const bar = $("#bar"); bar.innerHTML = "";
  for (const k of ["P1", "P2"]) {
    const s = num(`number/${p} ${k} start`), e = num(`number/${p} ${k} stop`);
    if (!Number.isFinite(s) || !Number.isFinite(e) || s === e) continue;
    const seg = (a, b) => bar.append(h("i", { style: `left:${(a / 1440) * 100}%;width:${((b - a) / 1440) * 100}%`, title: `${hhmm(s)}–${hhmm(e)}` }));
    if (s < e) seg(s, e); else { seg(s, 1440); seg(0, e); }
  }
  bar.append(h("span", { class: "now", style: `left:${((now.getHours() * 60 + now.getMinutes()) / 1440) * 100}%` }));

  // numere din setari
  for (const el of document.querySelectorAll("[data-num]")) {
    const v = num(el.dataset.num);
    el.textContent = Number.isFinite(v) ? `${fmt(v, Number(el.dataset.d))}${el.dataset.u}` : "–";
  }
  for (const el of document.querySelectorAll("[data-time]")) {
    const v = num(el.dataset.time);
    if (Number.isFinite(v) && document.activeElement !== el) el.value = hhmm(v);
  }
  for (const el of document.querySelectorAll("[data-sel]")) {
    const e = S[el.dataset.sel]; if (!e || document.activeElement === el) continue;
    const opts = e.option || (remote ? optionsFor(norm(el.dataset.sel), e) : null);
    if (!opts) continue;
    el.innerHTML = "";
    for (const o of opts) el.append(h("option", { value: o, selected: o === e.value }, el._decorate ? el._decorate(o) : o));
  }

  // senzori Xiaomi auziti
  const xm = xiaomiMap(), xl = $("#xlist"); xl.innerHTML = "";
  xl.append(h("div", {}, h("b", {}, "Senzori Xiaomi auziți")));
  for (const [mac, info] of Object.entries(xm)) xl.append(h("div", {}, `${mac} — ${info.replace("fara date", "fără date").replace("firmware original (criptat)", "firmware original, trebuie pvvx")}`));
  $("#roominfo").textContent = xm[val("select/Senzor camera")] ? "" : "alege un senzor cu pvvx";
  $("#outinfo").textContent = val("select/Senzor exterior") === val("select/Senzor camera") && val("select/Senzor camera") !== "(niciunul)"
    ? "atenție: e același senzor ca cel din cameră" : "doar afișare și istoric";

  // wifi
  const rssi = num("sensor/Semnal WiFi");
  $("#wifiinfo").textContent = `${val("text_sensor/WiFi conectat la") || "–"} · ${val("text_sensor/IP") || "–"} · semnal ${Number.isFinite(rssi) ? fmt(rssi, 0) + " dBm" : "–"}`;
  $("#savednets").textContent = String(val("text_sensor/Retele salvate") || "–").replace(/\(activa\)/, "(activă)").replace(/\(rezerva\)/, "(rezervă)").replace(" | ", " · ");
  const nets = String(val("text_sensor/Retele WiFi") || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const dl = $("#nets"); dl.innerHTML = "";
  const nl = $("#netlist"); nl.innerHTML = "";
  if (nets.length) nl.append(h("div", {}, h("b", {}, "Rețele găsite la ultima scanare")));
  const seenNets = new Set();
  for (const l of nets) {
    const name = l.replace(/:\s*-?\d+\s*dB.*$/, "");
    if (seenNets.has(name)) continue;          // acelasi SSID de pe mai multe routere
    seenNets.add(name);
    dl.append(h("option", { value: name }));
    nl.append(h("div", { style: "cursor:pointer", onclick: () => { $("#ssid").value = name; $("#wpass").focus(); } }, l));
  }

  // mqtt
  const mq = val("binary_sensor/MQTT"), q = num("sensor/Istoric netrimis");
  $("#mqttdot").className = `dot ${mq === true ? "on" : mq === false ? "off" : ""}`;
  $("#mqttinfo").textContent = `${mq === true ? "conectat" : mq === false ? "neconectat" : "–"}${Number.isFinite(q) && q > 0 ? ` · ${fmt(q, 0)} măsurători în coadă` : ""}`;

  // sistem
  const wg = val("binary_sensor/WireGuard");
  $("#wg").className = `dot ${wg === true ? "on" : wg === false ? "off" : ""}`;
  $("#wgtxt").textContent = wg === true ? "conectat · 172.27.66.5" : wg === false ? "deconectat" : "–";
  const up = num("sensor/Uptime");
  $("#uptime").textContent = Number.isFinite(up) ? (up > 86400 ? `${Math.floor(up / 86400)} zile ${Math.floor((up % 86400) / 3600)} h` : up > 3600 ? `${Math.floor(up / 3600)} h ${Math.floor((up % 3600) / 60)} min` : `${Math.floor(up / 60)} min`) : "–";
  $("#reset").textContent = val("text_sensor/Motiv restart") || "–";
  $("#svc").classList.toggle("on", mode === "Service");
  const rel = $("#relay"); rel.classList.toggle("on", val("switch/Releu") === true); rel.disabled = mode !== "Service";
}

// ------------------------------------------------------------- istoric (GET /history, 48 h la 5 min)
let histRows = [], histHours = 24;

function parseHistory(text) {
  const lines = text.trim().split("\n").slice(1);
  const now = Date.now();
  const f = (x) => (x === "" || x === undefined ? NaN : Number(x));
  histRows = lines.filter(Boolean).map((l) => {
    const c = l.split(",");
    return { t: now - Number(c[0]) * 1000, room: f(c[1]), target: f(c[2]), tur: f(c[3]), retur: f(c[4]), hum: f(c[5]), heat: f(c[6]), out: f(c[7]) };
  });
}

async function loadHistory() {
  if (remote) { requestHistoryMqtt(); return; }   // raspunsul vine pe MQTT (onHistoryChunk)
  try {
    const r = await fetch("/history", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    parseHistory(await r.text());
  } catch { /* placa poate fi in restart; reincercam la urmatorul tick */ }
  drawHistory();
}

// un grafic mic: linii pe aceeasi axa Y, plus (optional) bare pentru centrala pornita
function chart(el, rows, series, { heat = false, t0, t1 } = {}) {
  const W = 600, H = 190, L = 42, R = 8, T = 10, B = 24;
  el.innerHTML = "";
  const vals = rows.flatMap((r) => series.map((s) => r[s.k])).filter(Number.isFinite);
  if (!vals.length) return;
  let lo = Math.floor(Math.min(...vals) - 0.5), hi = Math.ceil(Math.max(...vals) + 0.5);
  if (hi - lo < 3) { const m = (hi + lo) / 2; lo = Math.floor(m - 1.5); hi = Math.ceil(m + 1.5); }
  const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}` });

  const stepY = Math.max(1, Math.round((hi - lo) / 4));
  for (let v = Math.ceil(lo); v <= hi; v += stepY) {
    svg.append(sv("line", { class: "grid", x1: L, x2: W - R, y1: Y(v), y2: Y(v) }));
    const tx = sv("text", { class: "ax", x: L - 6, y: Y(v) + 3, "text-anchor": "end" }); tx.textContent = `${v}°`; svg.append(tx);
  }
  const span = t1 - t0, stepH = span > 30 * 3600e3 ? 12 : span > 12 * 3600e3 ? 6 : 1;
  const first = new Date(t0); first.setMinutes(0, 0, 0);
  for (let t = first.getTime(); t <= t1; t += 3600e3) {
    const d = new Date(t);
    if (t < t0 || d.getHours() % stepH) continue;
    const tx = sv("text", { class: "ax", x: X(t), y: H - 5, "text-anchor": "middle" });
    tx.textContent = `${String(d.getHours()).padStart(2, "0")}:00`; svg.append(tx);
  }
  if (heat) {
    const w = Math.max(1, (W - L - R) * (300e3 / span));
    for (const r of rows) if (r.heat > 0) svg.append(sv("rect", { x: X(r.t) - w, y: T, width: w, height: H - T - B, fill: "var(--heat2)", opacity: (0.12 + 0.35 * r.heat / 100).toFixed(2) }));
  }
  for (const s of series) {
    let d = "", pen = false, prevT = 0;
    for (const r of rows) {
      const v = r[s.k];
      if (!Number.isFinite(v) || r.t - prevT > 12 * 60e3) pen = false;   // gol in date -> rupe linia
      if (Number.isFinite(v)) { d += `${pen ? "L" : "M"}${X(r.t).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; }
      prevT = r.t;
    }
    svg.append(sv("path", { class: "ln", d, stroke: s.c, "stroke-dasharray": s.dash || "" }));
  }
  const cur = sv("line", { class: "cur", y1: T, y2: H - B, style: "display:none" });
  svg.append(cur);
  const tip = h("div", { class: "tip" });
  el.append(svg, tip);

  // valorile la atingere / mouse
  const show = (ev) => {
    const box = svg.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * W;
    const t = t0 + ((x - L) / (W - L - R)) * span;
    let best = null;
    for (const r of rows) if (!best || Math.abs(r.t - t) < Math.abs(best.t - t)) best = r;
    if (!best) return;
    const px = X(best.t);
    cur.setAttribute("x1", px); cur.setAttribute("x2", px); cur.style.display = "";
    const d = new Date(best.t);
    tip.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}  ` +
      series.map((s) => `${s.n} ${fmt(best[s.k])}°`).join("  ") + (heat && best.heat > 0 ? `  🔥${fmt(best.heat, 0)}%` : "");
    tip.style.left = `${Math.min(85, Math.max(15, (px / W) * 100))}%`;
    tip.style.display = "block";
  };
  const hide = () => { cur.style.display = "none"; tip.style.display = "none"; };
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerdown", show);
  svg.addEventListener("pointerleave", hide);
}

function drawHistory() {
  for (const b of $("#rng").children) b.classList.toggle("act", Number(b.dataset.h) === histHours);
  const t1 = Date.now(), t0 = t1 - histHours * 3600e3;
  const rows = histRows.filter((r) => r.t >= t0);
  const n = histRows.length;
  $("#histmsg").textContent = n === 0
    ? "Istoricul se adună de la ultima pornire: o măsurătoare la 5 minute, păstrată 48 de ore."
    : n < 288 ? `Istoric din ultimele ${n >= 12 ? Math.floor(n / 12) + " h" : n * 5 + " min"} (de la ultima pornire).` : "";
  chart($("#ch1"), rows, [{ k: "room", c: "var(--ink)", n: "cameră" }, { k: "target", c: "var(--heat)", n: "țintă", dash: "5 4" }], { heat: true, t0, t1 });
  chart($("#ch2"), rows, [{ k: "tur", c: "#e5484d", n: "tur" }, { k: "retur", c: "var(--cool)", n: "retur" }], { t0, t1 });
  chart($("#ch3"), rows, [{ k: "out", c: "#8e6cf0", n: "afară" }], { t0, t1 });
  const noOut = !rows.some((r) => Number.isFinite(r.out));
  $("#ch3").style.display = $("#ch3").nextElementSibling.style.display = noOut ? "none" : "";
}

// ------------------------------------------------------------- SSE
let raf = 0;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
function connect() {
  const es = new EventSource("/events");
  let offTimer;   // "offline" doar dupa cateva secunde fara legatura (reconectarile scurte nu clipesc)
  es.addEventListener("open", () => { clearTimeout(offTimer); offTimer = 0; $("#link").className = "dot on"; document.body.classList.remove("offline"); });
  es.addEventListener("error", () => {
    if (!offTimer) offTimer = setTimeout(() => { $("#link").className = "dot off"; document.body.classList.add("offline"); }, 5000);
  });
  es.addEventListener("state", (ev) => {
    let d; try { d = JSON.parse(ev.data); } catch { return; }
    // ESPHome 2026.8+: id = "domain/Nume"; versiuni mai vechi: name_id
    const id = d.name_id || d.id;
    if (!id || pending[id]) return;          // nu suprascrie o valoare pe care tocmai o trimitem
    S[id] = Object.assign(S[id] || {}, d);
    if (d.domain === "number") for (const k of ["min_value", "max_value", "step"]) if (k in d) S[id][k] = Number(d[k]);
    if (d.domain === "number" && d.value !== undefined) S[id].value = Number(d.value);
    schedule();
  });
}

build();
if (remote) {
  for (const [name, [min_value, max_value, step]] of Object.entries(NUM_META)) S[`number/${name}`] = { domain: "number", min_value, max_value, step };
}
render();
if (remote) { /* conectarea porneste din ecranul de logare */ } else { connect(); loadHistory(); }
setInterval(schedule, 60000);       // muta markerul "acum" pe bara de program
setInterval(loadHistory, 300000);   // o mostra noua la 5 min
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadHistory(); });
