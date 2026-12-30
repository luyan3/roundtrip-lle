"use strict";
// Independent Roundtrip solve for photonoxide's soliton_coen example.
const assert = require("node:assert/strict");
const { Cavity, FFT } = require("../../solver.js");

const length = 0.0119;            // m
const roundTrip = 1e12 / 18.2e9; // ps
const loss = 1.75e-5;            // total field loss per round trip
const coupling = 1.75e-5;        // power coupling
const pump = 0.0556;             // W
const gamma = 0.032e-3;          // 1/(W m)
const beta2 = -13e-3;            // ps^2/m
const alpha = 0.0012 / loss;
const drive = Math.sqrt(coupling * gamma * length * pump / loss ** 3);
const d2 = -length * beta2 * (2 * Math.PI / roundTrip) ** 2 / (2 * loss);
const beta = -2 * d2;

function settle(n, dt) {
  const chunk = 0.5, steps = Math.round(chunk / dt);
  assert.ok(Math.abs(steps * dt - chunk) < 1e-12);
  assert.ok(d2 * (n / 2) ** 2 * dt < Math.PI);
  const c = new Cavity({ n, dt, alpha, drive, beta }).initialize("single");
  let last = c.snapshot();
  while (last.tau < 200) {
    c.advance(steps);
    const now = c.snapshot();
    const change = Math.max(...now.fast.map((v, i) => Math.abs(v - last.fast[i])));
    if (change <= 1e-10 * chunk * now.peak) return c;
    last = now;
  }
  throw new Error("Intensity did not settle");
}

// Interpolate the complex periodic field before taking its squared magnitude.
// Each of the two Nyquist images gets half of the original bin.
function intensity(c, factor) {
  if (factor === 1) return c.snapshot().fast;
  const n = c.n, size = n * factor;
  const padded = [c.x.slice(), c.y.slice()];
  c.fft.transform(...padded);
  const [re, im] = padded.map(spectrum => {
    const data = new Float64Array(size);
    data.set(spectrum.subarray(0, n / 2));
    data.set(spectrum.subarray(n / 2 + 1), size - n / 2 + 1);
    data[n / 2] = data[size - n / 2] = spectrum[n / 2] / 2;
    return data;
  });
  new FFT(size).transform(re, im, true);
  const p = re.map((x, i) => factor ** 2 * (x * x + im[i] ** 2));
  c.snapshot().fast.forEach((v, i) => assert.ok(Math.abs(p[i * factor] - v) < 1e-10));
  return p;
}

// The seeded pulse is centred on a sample. Interpolate both half-height crossings.
function widthFs(p) {
  const mid = p.length / 2, half = p[mid] / 2;
  assert.ok(p[mid] === Math.max(...p));
  function offset(step) {
    for (let j = 1; j < mid; j++) {
      const here = p[mid + step * j], prev = p[mid + step * (j - 1)];
      if (here < half) return j - 1 + (prev - half) / (prev - here);
    }
    throw new Error("Missing half-height crossing");
  }
  return (offset(-1) + offset(1)) * roundTrip * 1000 / p.length;
}

// K(t) is the nonlinear rotation. L(t) below includes the affine pump.
function kerr(c, t) {
  for (let i = 0; i < c.n; i++) {
    const x = c.x[i], y = c.y[i], angle = t * (x * x + y * y);
    c.x[i] = Math.cos(angle) * x - Math.sin(angle) * y;
    c.y[i] = Math.sin(angle) * x + Math.cos(angle) * y;
  }
}

function linear(c, t) {
  const { n, x, y } = c;
  c.fft.transform(x, y);
  for (let i = 0; i < n; i++) {
    const m = i < n / 2 ? i : i - n;
    const phase = -t * (alpha + d2 * m * m);
    const a = Math.exp(-t) * Math.cos(phase), b = Math.exp(-t) * Math.sin(phase);
    const re = x[i], im = y[i];
    x[i] = a * re - b * im;
    y[i] = b * re + a * im;
    if (i === 0) {
      const f = n * drive / (1 + alpha ** 2);
      x[0] += f * (1 - a - alpha * b);
      y[0] += f * (-b - alpha * (1 - a));
    }
  }
  c.fft.transform(x, y, true);
}

function copy(c) {
  const out = new Cavity({ n: c.n, dt: c.dt, alpha, drive, beta });
  out.x.set(c.x);
  out.y.set(c.y);
  return out;
}

// B = L(h/2) K(h/2). On a settled field, shift the split point just once.
function shifted(c) {
  const out = copy(c);
  kerr(out, c.dt / 2);
  linear(out, c.dt / 2);
  return out;
}

function fieldError(a, b) {
  return Math.max(...a.x.map((x, i) => Math.hypot(x - b.x[i], a.y[i] - b.y[i])));
}

function checkStep(c, b) {
  // Direct linear-first step P, checked against B applied after Roundtrip's R.
  const p = copy(b);
  linear(p, c.dt / 2);
  kerr(p, c.dt);
  linear(p, c.dt / 2);
  const r = copy(c);
  r.advance(1);
  assert.ok(fieldError(p, shifted(r)) < 1e-11);
  return fieldError(p, b);
}

console.log({ alpha, drive, d2, beta });
const cases = [[512, 4e-4], [512, 2e-4], [512, 1e-4], [1024, 1e-4]];
const gaps = [];
console.log("N,dt,tau,raw_fs,shifted_fs,shifted_peak_kW,one_step_residual");
for (const [n, dt] of cases) {
  const c = settle(n, dt), b = shifted(c);
  const residual = checkStep(c, b);
  const raw = widthFs(intensity(c, 16)), aligned = widthFs(intensity(b, 16));
  const peakKW = b.snapshot().peak * loss / (gamma * length * 1000);
  console.log([n, dt, c.snapshot().tau, raw.toFixed(6), aligned.toFixed(6),
    peakKW.toFixed(6), residual.toExponential(2)].join(","));
  if (n === 512) gaps.push(raw - aligned);
  if (n === 512 && dt >= 2e-4) {
    // The upstream transcript reports widths to 0.1 fs, peak to 0.01 kW.
    assert.equal(aligned.toFixed(1), "444.4");
    if (dt === 2e-4) assert.equal(peakKW.toFixed(2), "6.36");
  }
}
for (let i = 1; i < gaps.length; i++) {
  assert.ok(Math.abs(gaps[i - 1] / gaps[i] - 4) < 0.02);
}
