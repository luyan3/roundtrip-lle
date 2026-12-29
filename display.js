/* The two upper views share a frequency axis and a dB reference. Each
   waterfall pixel column corresponds to one simulated cavity mode. */
"use strict";

const Phosphor = (() => {
  const minDB = -70, maxDB = 10;
  const {fsrGHz, rowTime, rowCount} = Instrument;
  const db = p => p > 0 ? 10 * Math.log10(p) : -Infinity;
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  const signed = value => value > 0 ? "+" + value : String(value);
  const stops = [
    [-70, 17, 14, 12], [-54, 48, 20, 14], [-40, 122, 34, 17],
    [-28, 197, 64, 20], [-18, 242, 124, 28], [-8, 255, 193, 76],
    [0, 255, 226, 149], [10, 255, 247, 213]
  ];
  function intensity(level) {
    const value = clamp(level, minDB, maxDB);
    const right = stops.findIndex((s, j) => j > 0 && s[0] >= value);
    const a = stops[right - 1], b = stops[right];
    return [1, 2, 3].map(i => Math.round(a[i] + (b[i] - a[i]) *
      (value - a[0]) / (b[0] - a[0])));
  }
  const lut = Array.from({length: 801}, (_, i) => intensity(minDB + i / 10));
  const lutIndex = p => clamp(Math.round((db(p) - minDB) * 10), 0, lut.length - 1);
  const amber = "#ffc675", axis = "#c19e77", faint = "#493525", line = "#ff9e3c";
  const pretty = v => v.toFixed(2);

  class Screen {
    constructor(canvas, readout) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", {alpha: false});
      this.readout = readout;
      this.map = document.createElement("canvas");
      this.mapCtx = this.map.getContext("2d");
      this.rows = new WeakMap();
      this.mu = 0;
      this.span = 50;
      this.visibleCursor = false;
      this.past = 0;
      this.sweepView = false;
      this.resize();
    }

    resize() {
      const {canvas} = this;
      this.w = canvas.clientWidth;
      this.h = canvas.clientHeight;
      this.compact = this.w < 540;
      const density = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(this.w * density);
      canvas.height = Math.round(this.h * density);
      this.ctx.setTransform(density, 0, 0, density, 0, 0);
      this.left = this.compact ? 34 : 49;
      this.right = this.w - (this.compact ? 27 : 48);
    }

    modeAt(clientX) {
      const x = (clientX - this.canvas.getBoundingClientRect().left - this.left) / (this.right - this.left);
      return clamp(Math.floor(x * (2 * this.span + 1)) - this.span, -this.span, this.span);
    }

    rowAt(clientY, count) {
      const y = clientY - this.canvas.getBoundingClientRect().top;
      const start = Math.floor(this.h * 0.32), end = Math.floor(this.h * 0.675);
      if (y < start || y >= end) return 0;
      return clamp(Math.floor(rowCount * (y - start) / (end - start)), 0, count - 1);
    }

    label(value, x, y, color = axis, align = "center", title = false) {
      const ctx = this.ctx;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.font = title
        ? (this.compact ? "12px" : "14px") + ' Bahnschrift, Arial, "Microsoft YaHei", sans-serif'
        : (this.compact ? "10px" : "12px") + ' Consolas, Menlo, monospace';
      ctx.fillText(value, x, y);
    }

    rule(x0, y0, x1, y1, color = faint, width = 1) {
      const ctx = this.ctx;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    historyMap(history, y, height) {
      const {span, left, right, ctx, map, mapCtx} = this;
      const width = 2 * span + 1;
      if (map.width !== width || map.height !== rowCount) {
        map.width = width;
        map.height = rowCount;
        this.pixels = mapCtx.createImageData(width, rowCount);
      }
      if (history.length < rowCount) this.pixels.data.fill(0);
      let dest = 0;
      for (let j = history.length - 1; j >= 0; j--) {
        const s = history[j];
        if (!this.rows.has(s)) {
          const row = new Uint8ClampedArray(s.power.length * 4);
          let i = 0;
          for (const p of s.power) {
            const rgb = lut[lutIndex(p)];
            row[i++] = rgb[0]; row[i++] = rgb[1]; row[i++] = rgb[2]; row[i++] = 255;
          }
          this.rows.set(s, row);
        }
        const row = this.rows.get(s);
        const src = (s.power.length / 2 - span) * 4;
        this.pixels.data.set(row.subarray(src, src + width * 4), dest);
        dest += width * 4;
      }
      mapCtx.putImageData(this.pixels, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(map, left, y, right - left, height);
      this.rule(left, y, right, y, "#ffd09266");
      this.rule(left, y + height, right, y + height);
      this.label("Δτ", left - 7, y + 18, amber, "right");
      for (const j of [60, 120, 180]) {
        if (j >= history.length) break;
        const tickY = y + (j + 0.5) * height / rowCount;
        this.rule(left - 4, tickY, left, tickY, axis);
        this.label(-j * rowTime, left - 6, tickY + 4, axis, "right");
      }
      // Color scale uses exactly the stops used in the pixel lookup table.
      const scale = ctx.createLinearGradient(0, y + height, 0, y);
      for (const [level, r, g, b] of stops) {
        scale.addColorStop((level - minDB) / (maxDB - minDB), "rgb(" + [r, g, b] + ")");
      }
      ctx.fillStyle = scale;
      ctx.fillRect(right + 4, y, this.compact ? 4 : 7, height);
      for (const level of [10, -10, -30, -50, -70]) {
        const yy = y + (maxDB - level) / (maxDB - minDB) * (height - 9);
        this.label(level, right + (this.compact ? 9 : 14), yy + 8, axis, "left");
      }
    }

    draw(session, zh) {
      const {ctx, w, h, left, right, span, compact} = this;
      if (!w || !h) return;
      this.past = Math.min(this.past, session.history.length - 1);
      const s = session.history[session.history.length - 1 - this.past];
      const center = s.power.length / 2;
      const cell = (right - left) / (span * 2 + 1);
      const x = mode => left + (mode + span + 0.5) * cell;
      const top = 10, middle = Math.floor(h * 0.32), end = Math.floor(h * 0.675);
      const y = level => middle - (clamp(level, minDB, maxDB) - minDB) * (middle - top) / (maxDB - minDB);
      ctx.fillStyle = "#110e0c";
      ctx.fillRect(0, 0, w, h);
      const step = span === 20 ? 5 : span === 50 ? 10 : 20;
      const ticks = [];
      for (let m = -span; m <= span; m += step) {
        if (compact && m % (step * 2) !== 0) continue;
        this.rule(x(m), top, x(m), middle, "#36281e");
        ticks.push(m);
      }
      for (const t of [10, -10, -30, -50, -70]) {
        this.rule(left, y(t), right, y(t));
        this.label(t, left - 7, y(t) + 4, axis, "right");
      }
      this.label("dB", right + 5, top + 4, axis, "left");
      // Each vertical stem is one FFT mode. The halo is display-only.
      const color = ctx.createLinearGradient(0, middle, 0, top);
      color.addColorStop(0, "#bd4317");
      color.addColorStop(0.43, "#ff8725");
      color.addColorStop(0.79, "#ffd275");
      color.addColorStop(1, "#fffae1");
      ctx.beginPath();
      for (let m = -span; m <= span; m++) {
        const level = db(s.power[center + m]);
        if (level <= minDB) continue;
        ctx.moveTo(x(m), middle);
        ctx.lineTo(x(m), y(level));
      }
      ctx.lineWidth = Math.min(4, cell * 0.8);
      ctx.strokeStyle = "#ff792118";
      ctx.shadowBlur = 7;
      ctx.shadowColor = "#ff7c22";
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.lineWidth = clamp(cell * 0.25, 0.75, 2.4);
      ctx.strokeStyle = color;
      ctx.stroke();
      this.historyMap(session.history, middle, end - middle);
      for (const m of ticks) {
        this.rule(x(m), end, x(m), end + 4, axis);
        this.label(m === 0 ? "0 THz" : signed(m * fsrGHz / 1000), x(m), end + 16);
      }
      this.mu = clamp(this.mu, -span, span);
      const current = db(s.power[center + this.mu]);
      const read = Number.isFinite(current) ? current.toFixed(1) : "−∞";
      this.readout.textContent = "μ " + signed(this.mu) + "   " + signed(this.mu * fsrGHz / 1000)
        + " THz   " + read + " dB" + (this.past ? "   τ " + s.tau.toFixed(2) : "");
      if (this.past) {
        const mark = middle + (this.past + 0.5) * (end - middle) / rowCount;
        this.rule(left, mark, right, mark, "#fff9d5e0");
      }
      if (this.visibleCursor) {
        this.rule(x(this.mu), top, x(this.mu), end, "#fff6c9aa");
        ctx.beginPath();
        ctx.arc(x(this.mu), y(current), 3, 0, 2 * Math.PI);
        ctx.fillStyle = "#ffedc5";
        ctx.fill();
      }
      this.lower(session, s, end + (compact ? 35 : 41), zh);
    }

    lower(session, s, top, zh) {
      const {ctx, w, h, compact, left, right} = this;
      const history = session.history;
      const split = Math.floor(w * 0.545);
      const first = split + (compact ? 21 : 33);
      const second = split - (compact ? 15 : 22);
      const bottom = h - (compact ? 23 : 26);
      const titleY = top;
      top += compact ? 9 : 13;
      const maxPulse = Math.max(...history.map(r => r.peak));
      const sweep = this.sweepView && session.scan;
      const mean = sweep ? sweep.points : history;
      const maxMean = Math.max(...mean.map(r => r.mean));
      const yPulse = maxPulse < 1 ? 1 : maxPulse < 5 ? 5 : Math.ceil(maxPulse / 10) * 10;
      const yMean = maxMean < 1 ? 1 : Math.ceil(maxMean);
      const pulseStart = left, pulseEnd = second, meanStart = first, meanEnd = right;
      this.label(zh ? "往返功率" : compact ? "Pulse" : "Pulse power", left, titleY, amber, "left", true);
      this.label(pretty(s.peak), pulseEnd, titleY, "#ffe0a9", "right");
      const title = sweep ? (zh ? "扫描均值" : compact ? "Sweep" : "Mean vs detuning") :
        (zh ? "平均功率" : compact ? "Mean" : "Mean power");
      this.label(title, first, titleY, amber, "left", true);
      this.label(pretty(sweep ? mean[mean.length - 1].mean : s.mean), right, titleY, "#ffe0a9", "right");
      const drawTrace = (a, b, ceiling, points, fnX, fnY) => {
        for (const v of [0, 0.5, 1]) this.rule(a, top + v * (bottom - top), b, top + v * (bottom - top));
        for (let k = 0; k <= 4; k++) this.rule(a + k * (b - a) / 4, top, a + k * (b - a) / 4, bottom, "#36281e");
        this.label(ceiling, a - 5, top + 5, axis, "right");
        this.label(0, a - 5, bottom + 2, axis, "right");
        ctx.beginPath();
        for (let j = 0; j < points; j++) {
          const x = a + (b - a) * fnX(j), y = bottom - (bottom - top) * fnY(j) / ceiling;
          if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = line;
        ctx.lineWidth = compact ? 1.4 : 1.8;
        ctx.shadowBlur = 4;
        ctx.shadowColor = "#ff792159";
        ctx.stroke();
        ctx.shadowBlur = 0;
      };
      drawTrace(pulseStart, pulseEnd, yPulse, s.fast.length + 1, i => i / s.fast.length, i => s.fast[i % s.fast.length]);
      const meanSpan = sweep ? sweep.rows : Math.max(1, history.length - 1);
      drawTrace(meanStart, meanEnd, yMean, mean.length, i => i / meanSpan, i => mean[i].mean);
      if (this.past && !sweep) {
        const mark = meanEnd - this.past / meanSpan * (meanEnd - meanStart);
        this.rule(mark, top, mark, bottom, "#fff9d5ae");
      }
      this.label("−5", pulseStart, bottom + 16);
      this.label("0 ps", (pulseStart + pulseEnd) / 2, bottom + 16);
      this.label("+5", pulseEnd, bottom + 16);
      const begin = sweep ? sweep.start.toFixed(2) : history[0].tau.toFixed(1);
      const finish = sweep ? sweep.target.toFixed(2) : session.latest.tau.toFixed(2);
      this.label(begin, meanStart, bottom + 16, axis, "left");
      this.label(sweep ? "α" : "τ", (meanStart + meanEnd) / 2, bottom + 16);
      this.label(finish, meanEnd, bottom + 16, axis, "right");
    }
  }

  return {Screen};
})();
