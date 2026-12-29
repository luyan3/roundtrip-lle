/* Normalized Lugiato–Lefever equation on a periodic azimuthal grid.
   No DOM or timers. The browser and the Node tests run this same code. */
"use strict";

const Roundtrip = (() => {
  const PI2 = 2 * Math.PI;
  const array = n => new Float64Array(n);

  class FFT {
    constructor(n) {
      if (!Number.isInteger(n) || n < 2 || n > 65536 || (n & (n - 1))) {
        throw new RangeError("FFT size must be a power of two between 2 and 65536");
      }
      this.n = n;
      this.bitrev = new Uint32Array(n);
      this.cos = array(n / 2);
      this.sin = array(n / 2);
      for (let i = 0; i < n; i++) {
        this.bitrev[i] = (this.bitrev[i >> 1] >> 1) | ((i & 1) * n / 2);
        if (i < n / 2) {
          this.cos[i] = Math.cos(PI2 * i / n);
          this.sin[i] = Math.sin(PI2 * i / n);
        }
      }
    }

    // Forward FFT uses exp(-i μ θ). Inverse FFT includes division by N.
    transform(x, y, inverse = false) {
      const { n, bitrev, cos, sin } = this;
      if (x.length !== n || y.length !== n) throw new RangeError("FFT size mismatch");
      for (let i = 0; i < n; i++) {
        const j = bitrev[i];
        if (j <= i) continue;
        const re = x[i], im = y[i];
        x[i] = x[j]; y[i] = y[j];
        x[j] = re; y[j] = im;
      }
      for (let half = 1; half < n; half *= 2) {
        const stride = n / (half * 2);
        for (let base = 0; base < n; base += 2 * half) {
          for (let k = 0; k < half; k++) {
            const idx = k * stride, a = base + k, b = a + half;
            const c = cos[idx], s = inverse ? sin[idx] : -sin[idx];
            const re = c * x[b] - s * y[b], im = s * x[b] + c * y[b];
            x[b] = x[a] - re; y[b] = y[a] - im;
            x[a] += re; y[a] += im;
          }
        }
      }
      if (inverse) {
        for (let i = 0; i < n; i++) { x[i] /= n; y[i] /= n; }
      }
    }
  }

  // The lowest positive root of I [1 + (α − I)²] = F², or the
  // highest root when explicitly preparing the upper branch for MI.
  function continuousWave(alpha, drive, upper = false) {
    const f = i => i * (1 + (alpha - i) ** 2) - drive ** 2;
    let lo = 0, hi = drive ** 2;
    if (alpha > Math.sqrt(3)) {
      const d = Math.sqrt(alpha ** 2 - 3);
      const peak = (2 * alpha - d) / 3, valley = (2 * alpha + d) / 3;
      if (!upper && f(peak) >= 0) hi = peak;
      else if (f(valley) <= 0) lo = valley;
      else hi = peak;
    }
    for (let i = 0; i < 64; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) hi = mid;
      else lo = mid;
    }
    const delta = alpha - (lo + hi) / 2;
    const re = drive / (1 + delta ** 2);
    return [re, -re * delta];
  }

  // A deterministic perturbation of the initial field only.
  function noise(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296 - 0.5;
    };
  }

  function rotateKerr(x, y, h) {
    for (let i = 0; i < x.length; i++) {
      const phase = h * (x[i] ** 2 + y[i] ** 2);
      const co = Math.cos(phase), si = Math.sin(phase);
      const re = co * x[i] - si * y[i];
      y[i] = si * x[i] + co * y[i];
      x[i] = re;
    }
  }

  class Cavity {
    constructor({ n = 256, dt = 0.002, alpha = 4, drive = 2.2, beta = -0.06 } = {}) {
      this.fft = new FFT(n);
      if (!(Number.isFinite(dt) && dt > 0)) throw new RangeError("Positive dt required");
      this.n = n;
      this.dt = dt;
      this.steps = 0;
      this.x = array(n);
      this.y = array(n);
      this.dr = array(n);
      this.di = array(n);
      this.configure({alpha, drive, beta});
    }

    configure({alpha = this.alpha, drive = this.drive, beta = this.beta}) {
      if (![alpha, drive, beta].every(Number.isFinite) || drive < 0) {
        throw new RangeError("Use finite parameters and a nonnegative drive");
      }
      this.alpha = alpha;
      this.drive = drive;
      if (this.beta === beta) return;
      this.beta = beta;
      // Static Fourier multiplier for dispersion and field loss.
      const decay = Math.exp(-this.dt);
      for (let k = 0; k < this.n; k++) {
        const mu = k < this.n / 2 ? k : k - this.n;
        const phase = this.dt * beta * mu * mu / 2;
        this.dr[k] = decay * Math.cos(phase);
        this.di[k] = decay * Math.sin(phase);
      }
    }

    initialize(kind, seed = 31415) {
      const {n, alpha, drive, beta, x, y} = this;
      if (!["cw", "noise", "single", "pair", "empty"].includes(kind)) {
        throw new RangeError("Unknown initial condition");
      }
      const [bgRe, bgIm] = kind === "empty" ? [0, 0] : continuousWave(alpha, drive, kind === "noise");
      const random = noise(seed);
      this.steps = 0;
      x.fill(bgRe); y.fill(bgIm);
      if (kind === "noise") {
        for (let i = 0; i < n; i++) {
          x[i] += random() * 0.01;
          y[i] += random() * 0.01;
        }
      }
      if (kind === "single" || kind === "pair") {
        if (!(alpha > 0 && beta < 0 && drive > 0)) {
          throw new RangeError("A bright seed requires positive detuning and drive, negative beta");
        }
        // Sech trial pulse on the lower CW branch. It must evolve under
        // the full equation before its stability can be assessed.
        const amp = Math.sqrt(2 * alpha);
        const phase = Math.acos(Math.min(1, 2 * amp / (Math.PI * drive)));
        const width = Math.sqrt(-beta / (2 * alpha));
        const centers = kind === "pair" ? [-Math.PI / 2, Math.PI / 2] : [0];
        for (let i = 0; i < n; i++) {
          const theta = PI2 * (i / n - 0.5);
          for (const center of centers) {
            const dist = Math.abs(theta - center);
            const pulse = amp / Math.cosh(Math.min(dist, PI2 - dist) / width);
            x[i] += pulse * Math.cos(phase);
            y[i] += pulse * Math.sin(phase);
          }
        }
      }
      return this;
    }

    // Strang splitting: Kerr(h/2), affine Fourier step(h), Kerr(h/2).
    // Adjacent Kerr rotations combine exactly. Detuning is evaluated
    // at each substep midpoint when ramping to a requested endpoint.
    advance(count, endAlpha = this.alpha) {
      if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(endAlpha)) {
        throw new RangeError("Positive step count and finite detuning required");
      }
      const {x, y, n, dt, fft, drive, dr, di, alpha} = this;
      const slope = (endAlpha - alpha) / count;
      rotateKerr(x, y, dt / 2);
      for (let step = 0; step < count; step++) {
        const a = alpha + slope * (step + 0.5);
        const co = Math.cos(dt * a), si = -Math.sin(dt * a);
        fft.transform(x, y);
        for (let k = 0; k < n; k++) {
          const cr = dr[k] * co - di[k] * si;
          const ci = dr[k] * si + di[k] * co;
          const re = x[k] * cr - y[k] * ci;
          y[k] = x[k] * ci + y[k] * cr;
          x[k] = re;
        }
        // The pump drives only mode zero. Integrate it with linear loss
        // and detuning, using N F (1 − exp(−(1+iα) h))/(1+iα).
        const u = 1 - dr[0] * co, v = -dr[0] * si;
        const factor = n * drive / (1 + a * a);
        x[0] += factor * (u + a * v);
        y[0] += factor * (v - a * u);
        fft.transform(x, y, true);
        rotateKerr(x, y, step === count - 1 ? dt / 2 : dt);
      }
      this.steps += count;
      this.alpha = endAlpha;
    }

    snapshot() {
      const {x, y, n, dt, alpha, drive, beta} = this;
      const fast = array(n), power = array(n);
      const re = x.slice(), im = y.slice();
      this.fft.transform(re, im);
      let peak = 0, mean = 0, edge = 0, sidebands = 0;
      for (let k = 0; k < n; k++) {
        fast[k] = x[k] * x[k] + y[k] * y[k];
        peak = Math.max(peak, fast[k]);
        mean += fast[k] / n;
        const idx = (k + n / 2) % n;
        power[idx] = (re[k] ** 2 + im[k] ** 2) / (n * n);
        if (k !== 0) sidebands += power[idx];
        if (Math.abs(idx - n / 2) >= 0.4 * n) edge += power[idx];
      }
      if (!Number.isFinite(mean)) throw new Error("Nonfinite field");
      return {
        tau: this.steps * dt, alpha, drive, beta, fast, power, mean, peak,
        sidebands,
        edgeFraction: mean > 0 ? edge / mean : 0
      };
    }
  }

  return { FFT, Cavity, continuousWave };
})();

if (typeof module === "object" && module.exports) module.exports = Roundtrip;
