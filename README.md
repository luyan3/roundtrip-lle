# Roundtrip

[Open the microcomb simulator](https://luyan3.github.io/roundtrip-lle/) · [中文指南](docs/zh-CN.md) · [8 photonics labs · 硅光实验手册](https://luyan3.github.io/mzi-studio/labs/#roundtrip-lle)

Two identical pulses half a ring apart erase every other comb line. Try **Single pulse** and **Pulse pair**. The only thing that changes between those two runs is the initial field.

Roundtrip solves a normalized Lugiato–Lefever equation in your browser. The spectrum and waterfall come from the evolving complex field. Download this repository and open `index.html` to run offline. There is no build step, server or package installation.

![Roundtrip showing a simulated irregular microcomb, its spectral history, fast-time power and mean intracavity power](docs/instrument.png)

## Experiments

- **Watch sidebands grow.** Choose Turing rolls, then Restart. The upper CW solution starts with a weak, reproducible perturbation. Watch modes ±8 emerge. The ring holds eight intensity maxima when the pattern settles.
- **Find coexisting states.** Select CW, Single pulse and Pulse pair. All use $F=2.2$, $\alpha=4$ and $\beta=-0.06$. The lower homogeneous state and localized pulses persist in separate runs.
- **Sweep a breathing pulse.** Pause, choose Breather, set the target to 5.50 and the duration to 16, then press Sweep. The lower-right trace switches to mean power vs detuning. The sweep stops at the target. Run resumes the slow-time trace. Try 4 instead of 16 to see how the endpoint depends on scan speed.
- **Inspect history.** Pause and move over a waterfall row to inspect its spectrum and pulse. The newest row is at the top. On the focused display, use ← or → to move by one mode. Home selects the pump. The span menu crops the display only.

[Do fast and slow sweeps still differ after a hold?](https://github.com/luyan3/roundtrip-lle/issues/1) · 扫频结束后再等一会儿，结果还差多少？

Drag a knob vertically, use arrow keys, or type a value. Hold Shift before dragging for finer control. Changes act on the next step and preserve the intracavity field. Tuning α manually interrupts a sweep. Step advances by 0.05 slow-time units. Space toggles playback outside a control. Browsers requesting reduced motion start on hold.

| Preset | Drive $F$ | Detuning $\alpha$ | Initial field | Warm-up $\tau$ |
| --- | ---: | ---: | --- | ---: |
| Irregular | 2.8 | 3.5 | Upper CW + noise | 12 |
| Turing rolls | 1.3 | 1.2 | CW + noise | 40 |
| Breather | 2.9 | 4 | One sech pulse | 16 |
| Single pulse | 2.2 | 4 | One sech pulse | 32 |
| Pulse pair | 2.2 | 4 | Two equal sech pulses | 32 |
| CW | 2.2 | 4 | Lower CW | 12 |

All presets start at $\beta=-0.06$. The highlighted key identifies the preparation, even after you change the settings. Restart resets the controls and returns to $\tau=0$. The noise seed is 31415 and noise is added only at initialization. Small floating-point differences can lead to different long-time trajectories in irregular regimes.

## Export and reproduce

The Export menu freezes the simulation while open. CSV downloads contain all 256 modes, one round trip of the complex field, or the complete latest sweep including both endpoints. JSON includes the solver settings, control events, final field, sweep and up to 240 recent frames. PNG saves the traces. The exports use the latest field even if you inspected an older row.

With Node.js 20 or newer you can repeat a sweep without opening a browser. The arguments select the preset, final detuning and duration. The script writes CSV to standard output.

```sh
node examples/sweep.js breather 5.50 16 > slow.csv
node examples/sweep.js breather 5.50 4 > fast.csv
node --test tests/solver.test.js
```

Starting immediately after the preset warm-up, the two runs end at mean powers of approximately **0.50843** and **0.56671**. The values are normalized, sampled at the endpoint without extra settling time.

To continue a saved field in Node at fixed settings, use the following snippet. Set `state.json` to the downloaded filename. A partially completed ramp needs its remaining detuning steps supplied separately.

```js
const { Cavity } = require("./solver.js");
const state = require("./state.json");
const ring = new Cavity({ n: state.grid, dt: state.dt, ...state.controls });
ring.x.set(state.field.real);
ring.y.set(state.field.imaginary);
ring.steps = state.step;
ring.advance(25);
console.log(ring.snapshot().mean);
```

## Model

In the frame rotating at the nominal free spectral range, the azimuthal envelope $\psi(\theta,\tau)$ is periodic over $[-\pi,\pi)$. The solver uses

$$
\frac{\partial\psi}{\partial\tau}
= -(1+i\alpha)\psi+i|\psi|^2\psi
-i\frac{\beta}{2}\frac{\partial^2\psi}{\partial\theta^2}+F.
$$

Here $\kappa$ is the loaded angular linewidth, $\tau=\kappa t/2$, $\alpha=2(\omega_0-\omega_p)/\kappa$ and $\beta=-2 D_2/\kappa$. Positive detuning is red of the cold resonance. Dispersion is anomalous for $\beta<0$, with cold resonances approximated by $\omega_\mu=\omega_0+D_1\mu+D_2\mu^2/2$. The normalized drive $F$ is real and nonnegative.

The illustrative Si₃N₄ ring uses $D_1/(2\pi)=100$ GHz and $\kappa/(2\pi)=100$ MHz. Thus one turn takes 10 ps, one slow-time unit is about 3.18 ns, and the default $D_2/(2\pi)$ is 3 MHz. The dial marked Δf reports the cold-resonance frequency minus the pump frequency. The horizontal spectral axis is the nominal offset $\mu D_1/(2\pi)$.

**Reading the power.** Each comb line has normalized power $|a_\mu|^2$, where $a_\mu$ is the forward FFT divided by the grid size, up to the angular origin. The display uses $10\log_{10}|a_\mu|^2$ with a range of −70 to +10 dB. Zero power gives an empty dB field in the CSV. The pulse plot shows $|\psi|^2$. Its mean equals the sum of the mode powers. Absolute optical power and through-port transmission require additional calibration and coupling data.

**Initialization.** The homogeneous solution satisfies $I[1+(\alpha-I)^2]=F^2$. A bright seed adds $\sqrt{2\alpha}\,e^{i\phi}\operatorname{sech}(\theta\sqrt{2\alpha/|\beta|})$ to the lower CW branch, with $\cos\phi=\sqrt{8\alpha}/(\pi F)$ for these presets. This is a trial field. The full equation determines whether the pulse settles, breathes or disappears.

**Integrator.** [solver.js](solver.js) uses a radix-2 FFT and symmetric split steps. Half a Kerr rotation, an exact linear Fourier update with a constant drive, and another half rotation advance the field. During a scan the solver evaluates α at each substep midpoint. The nominal grid has 256 points and $\Delta\tau=0.002$. A waterfall row spans 25 substeps. Frame rate affects playback speed only.

## Numerical checks

The [test suite](tests/solver.test.js) checks Fourier normalization and sign, homogeneous roots, unforced plane-wave evolution, the analytic small-signal gain, energy balance, convergence, pulse symmetry, detuning ramps and export recovery. The single-pulse fixture at $\tau=8$ gives the following values before full settling.

| Angular samples | Step | Mean power | Peak power |
| ---: | ---: | ---: | ---: |
| 256 | 0.002 | 0.5318325 | 9.53559 |
| 256 | 0.001 | 0.5318240 | 9.53601 |
| 512 | 0.0005 | 0.5318219 | 9.53612 |

The tests also hold the grid at 256 while halving the step twice. The successive differences in mean power have a ratio near four, consistent with second-order convergence. At a fixed step of 0.0005, changing the grid from 256 to 512 changes the mean by less than $2\times10^{-7}$ for this fixture.

These checks cover representative numerical runs. The model assumes a single high-finesse mode family with instantaneous Kerr response. It omits thermal dynamics, Raman scattering, higher-order dispersion, avoided crossings and laser noise. The browser flags a spectral edge fraction above $10^{-6}$ for $|\mu|\ge0.4N$. The finite grid can still alias. Verify sensitive parameter sets on a finer grid and a shorter step. Irregular traces alone do not establish chaos.

## Compare split-step conventions

The [photonoxide comparison](examples/photonoxide) uses a separate MgF₂ benchmark. Shifting the readout point in a settled split step reproduces the reference pulse width of 444.4 fs at both reported step sizes. The example includes a refinement check and the conversion between the two dispersion conventions.

## Reading

- [Chembo & Menyuk, *Physical Review A* 87, 053852 (2013)](https://doi.org/10.1103/PhysRevA.87.053852) develops the azimuthal LLE for Kerr combs.
- [Herr et al., *Temporal solitons in optical microresonators*](https://arxiv.org/abs/1211.0733) gives the normalization and the approximate localized pulse in its supplement.
- [Balakireva et al., stability analysis in anomalous dispersion](https://arxiv.org/abs/1308.2542) discusses rolls, bright solitons and breathing states.
- [Raja et al., *Nature Communications* (2019)](https://www.nature.com/articles/s41467-019-08498-2) reports an integrated Si₃N₄ microcomb. The scales in Roundtrip are illustrative and were chosen independently.

## License

[MIT](LICENSE) © 2026 luyan3.
