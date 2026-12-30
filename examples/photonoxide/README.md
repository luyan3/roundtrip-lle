# Where to sample a split-step soliton

The [photonoxide MgF₂ example](https://github.com/tachsin/photonoxide/blob/8d44fd40a19d9442ce9edf02edd25376f867afda/examples/soliton_coen.rs)
reports a pulse width of **444.4 fs** at two time steps. Roundtrip gave
444.84 and 444.48 fs on the same 512 modes. Changing where we read the
field in the split step reproduces both widths to the precision printed.

Run from the Roundtrip repository root with Node 20 or newer.

```sh
node examples/photonoxide/soliton.js
```

| Modes | Step | Roundtrip FWHM (fs) | Shifted FWHM (fs) | Difference (fs) |
| ---: | ---: | ---: | ---: | ---: |
| 512 | 0.0004 | 444.83771 | 444.35644 | 0.48127 |
| 512 | 0.0002 | 444.48128 | 444.36088 | 0.12040 |
| 512 | 0.0001 | 444.39206 | 444.36196 | 0.03011 |
| 1024 | 0.0001 | 444.38636 | 444.35632 | 0.03004 |

The table comes from this JavaScript run. The Rust reference is its
[checked-in transcript](https://github.com/tachsin/photonoxide/blob/8d44fd40a19d9442ce9edf02edd25376f867afda/examples/output/soliton_coen.txt).
We did not run Rust. The first two shifted widths round to 444.4 fs.
The second shifted peak rounds to the recorded 6.36 kW. The extra
digits above show differences between numerical conventions.

## One change of split point

Write $K$ for a half Kerr step and $L$ for a half linear step including the
drive. Apply the rightmost map first. Roundtrip advances with $R=KLLK$.
[photonoxide](https://github.com/tachsin/photonoxide/blob/8d44fd40a19d9442ce9edf02edd25376f867afda/src/nonlinear/resonator.rs#L24-L39)
uses $P=LKKL$. With $B=LK$, $PB=BR$. A fixed point of $R$ therefore maps to
a fixed point of $P$ by applying $B$ once. For a transient this relation
requires shifting the initial condition too.

The script compares $P(Bu)$ with $B(Ru)$ in the complex field.
It also reports the maximum absolute change from $Bu$ to $P(Bu)$.
On 512 modes, each halving of the step reduces the width difference by
about four. The shifted width still changes by 0.0056 fs on doubling
the grid at the smallest step.

## Matching the conventions

The script uses the MgF₂ parameters in `soliton_coen.rs`, separate from
the browser's illustrative Si₃N₄ ring. Roundtrip's normalized detuning
is $\alpha=\zeta_0=68.57143$ and its drive is $F=8.31472$.
The mode detuning is $d_2\mu^2$ in photonoxide, so the coefficient in
Roundtrip is $\beta=-2d_2=-0.11559919$. The field starts with one sech
pulse on the lower continuous-wave background.

Every 0.5 normalized time units the script checks that the maximum
intensity change per unit time is at most $10^{-10}$ of the peak.
Both widths use 16-fold Fourier interpolation of the complex field,
then linear interpolation of the two half-peak intensity crossings.
This compares implementations of a model, with no experimental data.
