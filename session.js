/* One acquisition row per 0.05 normalized slow-time units, independent of
   the browser frame rate. Parameters are dimensionless in the solver. */
"use strict";

const Instrument = (() => {
  const {Cavity} = typeof module === "object" ? require("./solver.js") : Roundtrip;
  const presets = {
    irregular: {alpha: 3.5, drive: 2.8, beta: -0.06, seed: "noise", warm: 12},
    rolls:     {alpha: 1.2, drive: 1.3, beta: -0.06, seed: "noise", warm: 40},
    breather:  {alpha: 4.0, drive: 2.9, beta: -0.06, seed: "single", warm: 16},
    single:    {alpha: 4.0, drive: 2.2, beta: -0.06, seed: "single", warm: 32},
    pair:      {alpha: 4.0, drive: 2.2, beta: -0.06, seed: "pair", warm: 32},
    cw:        {alpha: 4.0, drive: 2.2, beta: -0.06, seed: "cw", warm: 12}
  };
  const rowTime = 0.05;
  const rowCount = 240;
  const fsrGHz = 100;
  const linewidthMHz = 100;
  const rngSeed = 31415;

  function tracePoint(s) {
    const {tau, alpha, drive, beta, mean, peak, sidebands, edgeFraction} = s;
    return {tau, alpha, drive, beta, mean, peak, sidebands, edgeFraction};
  }

  class Session {
    constructor(name = "irregular", warm = true) {
      this.load(name, warm);
    }

    load(name, warm = true) {
      const preset = presets[name];
      if (!Object.hasOwn(presets, name)) throw new RangeError("Unknown preset");
      this.name = name;
      this.cavity = new Cavity(preset).initialize(preset.seed, rngSeed);
      this.substeps = Math.round(rowTime / this.cavity.dt);
      this.scan = null;
      this.events = [];
      const rows = warm ? Math.round(preset.warm / rowTime) : 0;
      const skip = Math.max(0, rows - rowCount + 1);
      if (skip) this.cavity.advance(skip * this.substeps);
      this.history = [this.cavity.snapshot()];
      for (let r = skip; r < rows; r++) this.tick();
    }

    get latest() { return this.history[this.history.length - 1]; }
    get sweeping() { return this.scan?.state === "running"; }

    set(settings) {
      this.cavity.configure(settings);
      if (this.sweeping && settings.alpha !== undefined) this.stopSweep();
      this.events.push({step: this.cavity.steps, settings: {...settings}});
    }

    startSweep(target, duration) {
      if (!Number.isFinite(target) || !Number.isFinite(duration) || duration < rowTime) {
        throw new RangeError("Use a finite target and positive duration");
      }
      const rows = Math.round(duration / rowTime);
      const start = this.cavity.alpha;
      const point = tracePoint(this.latest);
      this.scan = {
        target, rows, start, index: 0, state: "running",
        points: [{...point, alpha: start, drive: this.cavity.drive, beta: this.cavity.beta}]
      };
      this.events.push({step: this.cavity.steps, target, rows});
    }

    stopSweep() {
      if (!this.sweeping) return;
      this.scan.state = "stopped";
      this.events.push({step: this.cavity.steps, stop: true});
    }

    // Return true at the exact final row so playback can stop at the endpoint.
    tick() {
      const s = this.scan;
      let end = this.cavity.alpha;
      if (this.sweeping) {
        s.index++;
        end = s.index === s.rows ? s.target : s.start + (s.target - s.start) * (s.index / s.rows);
      }
      this.cavity.advance(this.substeps, end);
      const row = this.cavity.snapshot();
      this.history.push(row);
      if (this.history.length > rowCount) this.history.shift();
      if (this.sweeping) {
        s.points.push(tracePoint(row));
        if (s.index === s.rows) {
          s.state = "complete";
          return true;
        }
      }
      return false;
    }

    exportState() {
      const c = this.cavity;
      return {
        model: "normalized LLE", preset: this.name, initial: presets[this.name], rngSeed,
        fsrGHz, linewidthMHz, rowTime, grid: c.n, dt: c.dt, step: c.steps,
        controls: {alpha: c.alpha, drive: c.drive, beta: c.beta},
        events: this.events, scan: this.scan,
        field: {real: Array.from(c.x), imaginary: Array.from(c.y)},
        history: this.history.map(row => ({
          ...tracePoint(row), fast: Array.from(row.fast), power: Array.from(row.power)
        }))
      };
    }
  }

  function csv(session, type) {
    const s = session.latest;
    const n = s.power.length;
    const lines = [];
    if (type === "spectrum") {
      lines.push("mode,offset_THz,normalized_power,dB_re_one");
      for (let i = 0; i < n; i++) {
        const mu = i - n / 2, p = s.power[i];
        lines.push([mu, mu * fsrGHz / 1000, p, p ? 10 * Math.log10(p) : ""].join(","));
      }
    } else if (type === "pulse") {
      lines.push("fast_time_ps,theta_rad,normalized_power,field_real,field_imaginary");
      for (let i = 0; i < n; i++) {
        const u = i / n - 0.5;
        lines.push([1000 * u / fsrGHz, 2 * Math.PI * u, s.fast[i],
          session.cavity.x[i], session.cavity.y[i]].join(","));
      }
    } else if (type === "sweep" && session.scan) {
      const keys = Object.keys(session.scan.points[0]);
      lines.push(keys.join(","));
      for (const point of session.scan.points) lines.push(keys.map(k => point[k]).join(","));
    } else throw new RangeError("No data for this export");
    return lines.join("\r\n") + "\r\n";
  }

  return {Session, presets, csv, fsrGHz, linewidthMHz, rowCount, rowTime};
})();
if (typeof module === "object" && module.exports) module.exports = Instrument;
