"use strict";

const $ = id => document.getElementById(id);
const {Session, csv, linewidthMHz} = Instrument;
const display = new Phosphor.Screen($("scope"), $("cursor-readout"));
const session = new Session();
const requested = new URLSearchParams(location.search).get("lang");
let zh = /^zh/i.test(requested || navigator.language);
let running = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let failed = false;
const tr = (en, cn) => zh ? cn : en;
const clamp = (value, low, high) => Math.min(high, Math.max(value, low));
const controls = [
  {name: "drive", label: ["Pump F", "泵浦 F"], min: 0, max: 3.2, step: .01, digits: 2,
    physical: value => "F² = " + (value * value).toFixed(2)},
  {name: "alpha", label: ["Detuning α", "失谐 α"], min: -2, max: 6, step: .01, digits: 2,
    physical: value => "Δf = " + (value * linewidthMHz / 2).toFixed(1) + " MHz"},
  {name: "beta", label: ["Dispersion β", "色散 β"], min: -.12, max: -.04, step: .001, digits: 3,
    physical: value => "D₂/2π = " + (-value * linewidthMHz / 2).toFixed(2) + " MHz"}
];
const words = document.querySelectorAll("[data-zh]");
words.forEach(e => { e.dataset.en = e.textContent; });

function drawTicks() {
  let svg = '<svg viewBox="-60 -60 120 120" aria-hidden="true">';
  for (let tick = -20; tick <= 20; tick++) {
    const major = tick % 5 === 0;
    svg += `<path transform="rotate(${tick * 6.75})" d="M0 -47V${major ? -56 : -51}" stroke="#373733" stroke-width="${major ? 1.6 : .85}"/>`;
  }
  return svg + "</svg>";
}

function createControl(c) {
  const row = document.createElement("div");
  row.className = "dial-row";
  row.innerHTML = `
    <div class="dial" role="slider" tabindex="0" aria-valuemin="${c.min}" aria-valuemax="${c.max}">
      ${drawTicks()}
      <div class="rim"><div class="cap"><div class="needle"></div></div></div>
    </div>
    <div class="dial-copy">
      <label for="${c.name}"></label>
      <div class="change">
        <button class="down">−</button>
        <input id="${c.name}" type="number" min="${c.min}" max="${c.max}" step="${c.step}" required>
        <button class="up">+</button>
      </div>
      <small></small>
    </div>`;
  $("controls").appendChild(row);
  const dial = row.querySelector(".dial"), input = $(c.name);
  const minus = row.querySelector(".down"), plus = row.querySelector(".up");
  const get = () => session.cavity[c.name];
  const set = value => {
    if (Number.isFinite(value)) {
      const rounded = Number(clamp(value, c.min, c.max).toFixed(c.digits));
      if (get() !== rounded || (c.name === "alpha" && session.sweeping)) {
        session.set({[c.name]: rounded});
        if (!session.sweeping) display.sweepView = false;
      }
    }
    c.refresh(true);
    refreshSweep();
  };
  c.refresh = (force = false) => {
    const v = get(), str = v.toFixed(c.digits);
    dial.setAttribute("aria-valuenow", str);
    dial.setAttribute("aria-valuetext", str + ", " + c.physical(v));
    dial.style.setProperty("--turn", (270 * (v - c.min) / (c.max - c.min) - 135) + "deg");
    if (force || document.activeElement !== input) input.value = str;
    row.querySelector("small").textContent = c.physical(v);
  };
  c.translate = () => {
    const label = tr(...c.label);
    row.querySelector("label").textContent = label;
    dial.setAttribute("aria-label", label);
    dial.title = tr("Drag up or down. Shift for fine tuning.", "上下拖动，按住 Shift 微调。");
    minus.setAttribute("aria-label", tr("Decrease ", "减小") + label);
    plus.setAttribute("aria-label", tr("Increase ", "增大") + label);
  };
  plus.onclick = () => set(get() + c.step);
  minus.onclick = () => set(get() - c.step);
  input.onchange = () => set(input.valueAsNumber);
  input.onblur = () => c.refresh(true);
  input.onkeydown = e => {
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") { c.refresh(true); input.blur(); }
  };
  dial.onkeydown = e => {
    const increment = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10}[e.key];
    if (e.key === "Home") set(c.min);
    else if (e.key === "End") set(c.max);
    else if (increment) set(get() + increment * c.step);
    else return;
    e.preventDefault();
  };
  let drag;
  dial.onpointerdown = e => {
    dial.setPointerCapture(e.pointerId);
    dial.focus({preventScroll: true});
    drag = {x: e.clientX, y: e.clientY, initial: get(), factor: e.shiftKey ? 820 : 180};
  };
  dial.onpointermove = e => {
    if (!drag || !dial.hasPointerCapture(e.pointerId)) return;
    const delta = drag.y - e.clientY + (e.clientX - drag.x) * 0.4;
    set(drag.initial + (c.max - c.min) * delta / drag.factor);
  };
  dial.onlostpointercapture = () => { drag = null; };
}

function refreshSweep() {
  const scan = session.scan;
  const progress = scan ? scan.index / scan.rows : 0;
  $("progress").value = progress;
  $("sweep-action").textContent = session.sweeping ? tr("Stop", "中止") : tr("Sweep", "扫描");
  $("target").disabled = $("duration").disabled = session.sweeping;
  $("sweep-state").textContent = session.sweeping ? Math.round(progress * 100) + "%" :
    scan?.state === "complete" ? tr("Complete", "已完成") :
    scan?.state === "stopped" ? tr("Stopped", "已中止") : "";
}

function setPlayback(value) {
  running = value && !failed;
  display.past = 0;
  if (running && !session.sweeping) display.sweepView = false;
  $("play-label").textContent = running ? tr("Pause", "暂停") : tr("Run", "继续");
  $("play-symbol").setAttribute("d", running ? "M4 2h4v12H4zm8 0h4v12h-4z" : "M5 1l12 7-12 7z");
}

function draw() {
  display.draw(session, zh);
  const edge = session.latest.edgeFraction;
  $("warning").hidden = !(failed || edge > 1e-6);
  $("warning").textContent = failed
    ? tr("Integration stopped. Restart the preset.", "计算已中断，请从头计算当前预设。")
    : tr("Power near the grid edge. Check convergence on a finer grid.", "频谱接近采样边界，请用更密的网格复核。");
}

function refresh() {
  controls.forEach(c => c.refresh(true));
  refreshSweep();
  setPlayback(running);
  document.querySelectorAll("[data-preset]").forEach(b => {
    b.setAttribute("aria-pressed", String(session.name === b.dataset.preset));
  });
  draw();
}

function language() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  document.title = tr("Roundtrip — Kerr microcomb analyzer", "Roundtrip 氮化硅微梳模拟器");
  $("language").textContent = tr("中文", "English");
  words.forEach(e => { e.textContent = zh ? e.dataset.zh : e.dataset.en; });
  document.querySelectorAll("[data-lang]").forEach(e => {
    e.hidden = e.dataset.lang !== (zh ? "zh" : "en");
  });
  $("scope").setAttribute("aria-label", tr(
    "Spectrum, waterfall, pulse and mean power. Use arrow keys to select a mode.",
    "腔内频谱、瀑布图、往返功率和平均功率。可按左右方向键选取梳齿。"
  ));
  controls.forEach(c => c.translate());
  refresh();
}

function load(name, warm) {
  session.load(name, warm);
  display.sweepView = false;
  failed = false;
  refresh();
}

function tick() {
  if (failed) return;
  const sweeping = session.sweeping;
  try {
    if (session.tick()) setPlayback(false);
  } catch (error) {
    console.error(error);
    failed = true;
    setPlayback(false);
  }
  if (sweeping) {
    controls[1].refresh();
    refreshSweep();
  }
}

controls.forEach(createControl);
document.querySelectorAll("[data-preset]").forEach(b => {
  b.onclick = () => load(b.dataset.preset, true);
});
$("language").onclick = () => { zh = !zh; language(); };
$("play").onclick = () => setPlayback(!running);
$("step").onclick = () => {
  setPlayback(false);
  if (!session.sweeping) display.sweepView = false;
  tick();
  draw();
};
$("restart").onclick = () => load(session.name, false);
$("guide").onclick = () => $("help").showModal();
$("sweep").onsubmit = e => {
  e.preventDefault();
  if (session.sweeping) {
    session.stopSweep();
    display.sweepView = false;
    draw();
  }
  else {
    session.startSweep($("target").valueAsNumber, Number($("duration").value));
    display.sweepView = true;
    setPlayback(true);
  }
  refreshSweep();
};
$("span").onchange = () => { display.span = Number($("span").value); draw(); };
function inspect(e) {
  display.visibleCursor = true;
  display.mu = display.modeAt(e.clientX);
  display.past = running ? 0 : display.rowAt(e.clientY, session.history.length);
  draw();
}
$("scope").onpointermove = inspect;
$("scope").onpointerdown = inspect;
$("scope").onpointerleave = () => { display.visibleCursor = false; display.past = 0; draw(); };
$("scope").onkeydown = e => {
  if (!["ArrowRight", "ArrowLeft", "Home"].includes(e.key)) return;
  e.preventDefault();
  display.mu = e.key === "Home" ? 0 : display.mu + (e.key === "ArrowRight" ? 1 : -1);
  display.visibleCursor = true;
  draw();
};
document.addEventListener("keydown", e => {
  if (e.code === "Space" && (e.target === document.body || e.target === $("scope"))) {
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    setPlayback(!running);
  }
});

$("export").onclick = () => {
  display.past = 0;
  display.visibleCursor = false;
  draw();
  $("save-time").textContent = "τ = " + session.latest.tau.toFixed(2) +
    "    F = " + session.latest.drive.toFixed(2) + "    α = " + session.latest.alpha.toFixed(3);
  document.querySelector('[data-file="sweep"]').disabled = !session.scan;
  $("save").showModal();
};

function download(name, data) {
  const url = URL.createObjectURL(data);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "roundtrip-" + session.name + "-" + name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

for (const b of document.querySelectorAll("[data-file]")) {
  b.onclick = () => {
    const key = b.dataset.file;
    if (key === "screen") $("scope").toBlob(blob => download("display.png", blob));
    else if (key === "field") download("state.json", new Blob([JSON.stringify(session.exportState())], {type:"application/json"}));
    else download(key + ".csv", new Blob([csv(session, key)], {type: "text/csv"}));
  };
}

language();
new ResizeObserver(() => { display.resize(); draw(); }).observe($("scope"));
let previous = 0;
function animate(now) {
  // Bound the work per repaint. A slow machine advances fewer simulation
  // rows per second, never a larger numerical time step.
  if (running && !$("help").open && !$("save").open && now - previous >= 30) {
    previous = now;
    tick();
    draw();
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
