"use strict";
// Run exactly the same warm-up and sweep as the browser. Write CSV to stdout.
const {Session, csv, presets} = require("../session.js");
const [preset = "breather", end = "5.50", duration = "16"] = process.argv.slice(2);
const target = Number(end), tau = Number(duration);

if (!Object.hasOwn(presets, preset) || !Number.isFinite(target) || target < -2 || target > 6 ||
    ![4, 8, 16, 32, 64].includes(tau)) {
  console.error("Usage: node examples/sweep.js PRESET TARGET DURATION");
  console.error("Presets:", Object.keys(presets).join(", "));
  console.error("Use −2 to 6 for target detuning and 4, 8, 16, 32 or 64 for duration.");
  process.exitCode = 1;
} else {
  const session = new Session(preset);
  session.startSweep(target, tau);
  while (session.sweeping) session.tick();
  process.stdout.write(csv(session, "sweep"));
}
