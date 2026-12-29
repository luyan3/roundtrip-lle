"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {FFT, Cavity, continuousWave} = require("../solver.js");
const {Session, presets, csv} = require("../session.js");

function near(actual, expected, tol) {
  assert.ok(Math.abs(actual - expected) < tol, actual + " vs " + expected);
}

function planeWave(c, mode, amplitude) {
  for (let j = 0; j < c.n; j++) {
    const angle = 2 * Math.PI * mode * j / c.n;
    c.x[j] = amplitude * Math.cos(angle);
    c.y[j] = amplitude * Math.sin(angle);
  }
}

test("FFT has correct sign, normalization, inversion and Parseval energy", () => {
  const c = new Cavity({n: 64});
  planeWave(c, -7, 1.2);
  near(c.snapshot().power[32 - 7], 1.44, 1e-12);
  c.initialize("noise");
  const s = c.snapshot();
  near(s.power.reduce((a, b) => a + b), s.mean, 1e-13);
  const x = c.x.slice(), y = c.y.slice();
  c.fft.transform(x, y);
  c.fft.transform(x, y, true);
  x.forEach((re, j) => { near(re, c.x[j], 1e-13); near(y[j], c.y[j], 1e-13); });
  assert.throws(() => new FFT(127), RangeError);
});

test("Both homogeneous branches satisfy the pump equation", () => {
  for (const upper of [false, true]) {
    const [x, y] = continuousWave(4, 2.2, upper);
    const i = x * x + y * y;
    near(i * (1 + (4 - i) ** 2), 2.2 ** 2, 1e-12);
    near(x - (4 - i) * y, 2.2, 1e-12);
    assert.equal(i > 3, upper);
  }
  const c = new Cavity().initialize("cw");
  c.advance(6000);
  near(c.snapshot().mean, 0.3354343, 1e-6);
  assert.equal(c.snapshot().power[127], 0);
});

test("Free plane wave follows Kerr phase, dispersion and field loss at second order", () => {
  function error(dt) {
    const c = new Cavity({drive: 0, dt, alpha: 2, beta: -0.06});
    const m = 11, a = 1.1, t = 1;
    planeWave(c, m, a);
    c.advance(t / dt);
    const phase = t * (c.beta * m * m / 2 - c.alpha) + a * a * (1 - Math.exp(-2 * t)) / 2;
    near(c.snapshot().mean, a * a * Math.exp(-2 * t), 1e-12);
    return Math.hypot(c.x[0] - a * Math.exp(-t) * Math.cos(phase),
                      c.y[0] - a * Math.exp(-t) * Math.sin(phase));
  }
  const coarse = error(0.004), fine = error(0.002);
  near(coarse / fine, 4, 0.002);
  assert.ok(fine < 4e-7);
});

test("A weak sideband grows at the analytic modulation-instability rate", () => {
  const c = new Cavity(presets.rolls).initialize("cw");
  const m = 8, i = c.snapshot().mean;
  const expected = -1 + Math.sqrt(i ** 2 - (2 * i - c.alpha + c.beta * m ** 2 / 2) ** 2);
  assert.ok(expected > 0);
  c.x.forEach((_, j) => { c.x[j] += 1e-6 * Math.cos(2 * Math.PI * m * j / c.n); });
  c.advance(2000);
  const low = c.snapshot().power[c.n / 2 + m];
  c.advance(2000);
  const high = c.snapshot().power[c.n / 2 + m];
  near(Math.log(high / low) / (2 * 4), expected, 2e-5);
});

test("A seeded single pulse settles and balances injection against loss", () => {
  const c = new Cavity().initialize("single");
  c.advance(20000);
  const start = c.snapshot();
  c.advance(8000);
  const end = c.snapshot();
  near(start.peak, end.peak, 0.0002);
  near(end.peak, 9.417, 0.003);
  near(end.mean, 0.5313, 0.0001);
  const peakCount = end.fast.filter((p, j, a) => p > 2 && p > a[j - 1] && p > a[j + 1]).length;
  assert.equal(peakCount, 1);
  near(c.drive * c.x.reduce((a, b) => a + b) / c.n, end.mean, 2e-5);
  assert.ok(end.edgeFraction < 1e-8);
});

test("Independent time and angular-grid refinement of the single pulse at tau=8", () => {
  const run = (n, dt) => {
    const c = new Cavity({n, dt}).initialize("single");
    c.advance(8 / dt);
    return c.snapshot();
  };
  const coarse = run(256, 0.002), medium = run(256, 0.001), fine = run(256, 0.0005);
  const dense = run(512, 0.0005);
  near((coarse.mean - medium.mean) / (medium.mean - fine.mean), 4, 0.02);
  near(fine.mean, dense.mean, 2e-7);
  near(fine.peak, dense.peak, 8e-6);
  near(coarse.peak / dense.peak, 1, 8e-5);
  near(coarse.mean / dense.mean, 1, 4e-5);
});

test("Equal pulses half a ring apart suppress odd modes", () => {
  const s = new Session("pair").latest;
  assert.ok(s.power[130] > 1e-3);
  assert.ok(Math.max(...s.power.filter((_, j) => j % 2)) < 1e-20);
  assert.ok(s.fast[64] > 9 && s.fast[192] > 9);
});

test("Breathing pulse oscillates and noisy roll preset selects mode eight", () => {
  const b = new Session("breather");
  const peaks = b.history.map(s => s.peak);
  assert.ok(Math.min(...peaks) < 7 && Math.max(...peaks) > 15);
  const m = new Session("rolls").latest.power.slice(129);
  assert.equal(m.indexOf(Math.max(...m)) + 1, 8);
});

test("A detuning ramp uses substep midpoints and lands on its endpoint", () => {
  const a = new Session("cw", false);
  const b = new Cavity().initialize("cw");
  a.startSweep(-1, 2);
  for (let i = 0; i < 40; i++) assert.equal(a.tick(), i === 39);
  for (let i = 1; i <= 1000; i++) b.advance(1, 4 - 5 * i / 1000);
  near(a.cavity.x[0], b.x[0], 1e-12);
  assert.equal(a.latest.alpha, -1);
  assert.equal(a.scan.points.length, 41);
  assert.equal(a.scan.state, "complete");
  assert.equal(csv(a, "sweep").trim().split("\n").length, 42);
  a.startSweep(4, 2);
  a.set({alpha: 1});
  assert.equal(a.scan.state, "stopped");
});

test("Snapshots can resume from exported complex fields", () => {
  const a = new Session("irregular");
  const exported = JSON.parse(JSON.stringify(a.exportState()));
  const b = new Cavity({...exported.controls, n: exported.grid, dt: exported.dt});
  b.x.set(exported.field.real);
  b.y.set(exported.field.imaginary);
  b.steps = exported.step;
  a.tick();
  b.advance(a.substeps);
  assert.deepEqual(a.latest, b.snapshot());
  for (const type of ["spectrum", "pulse"]) {
    assert.equal(csv(a, type).trim().split("\n").length, 257);
  }
});
