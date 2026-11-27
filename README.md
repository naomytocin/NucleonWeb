# NucleonWeb — RBMK-1000 Control Room Simulator

A 2.5D / 2D RBMK-1000 Control Room Simulator built with **Vite + TypeScript + React + Tailwind CSS v4 + SVG/Canvas + Web Audio API + Vitest**.

Ported from a verified Rust RBMK-1000 physics engine (`./sim/`) into TypeScript, featuring deterministic fixed-timestep simulation, 6-group delayed neutron kinetics, positive coolant void coefficient, Doppler fuel feedback, Iodine-135 → Xenon-135 poisoning (iodine pit), AZ-5 SCRAM with graphite-displacer positive tip effect, 8 Main Circulation Pumps, 4 Steam Drums, 4 Feedwater Pumps, BRU-K steam bypass, 2 Turbogenerators with synchroscope phase matching, and full plant interlocks.

---

## Project Status Overview

| Features to be Added | Things That Need Work | Working State (Best State) |
|----------------------|----------------------|---------------------------|
| Full tutorial walkthrough with interactive guidance | RBMK Core map cell coloring (void/power intensity) | Physics engine: all 59 Vitest tests pass |
| Multi-unit / dual-reactor support | Gauge tick label density refinement | Deterministic TypeScript physics port (all 8 Rust files ported) |
| Save/load scenario presets | SoundEngine alarm chime on annunciator state change | 3-state industrial backlit buttons (OFF red / TRANSITIONING amber blinker / ON emerald) |
| Mobile / touch interface support | Atmospheric dust particle density calibration | Fixed-timestep (60 Hz) SimulationContext with time compression (1x/2x/5x/10x/PAUSE) |
| Export / import scenario configurations | Full-screen mode integration | RBMK Core circular-stepped 29×29 mimic map (~613 cells) |
| Multiplayer / co-pilot mode | Smooth pump/valve/rod transition animations (2.5s–5s ramps) | Analog gauges with pivot-locked SVG needles + tabular-nums readouts |
| Export simulation data to CSV/JSON | Visual atmosphere particle density tuning | Synchroscope with phase degree readout |
| Reactivity margin (ORM) live calculator | Atmospheric dust particle density calibration | Browser-style tabbed console (SIUR / COOLANT / SIUT) |
| Real-time data export / logging | Dust particle scattering on cursor interaction | 20-tile Soviet annunciator fascia with 4 banks × 5 tiles |
| Accessibility (ARIA, keyboard navigation) | SoundEngine tactile feedback (switch clicks, relay clacks, servo whirr) | `ESC` Pause / Scenarios / Settings modal (z-50) |
| Mobile-responsive layout refinements | Web Audio reverb mix calibration | DOC (Dirty-Lens Optical Bloom) atmospheric overlay with `mix-blend-screen` |
| Unit test coverage for UI components | Audio balance tuning (hum, turbine, clicks, relay, servo, geiger, klaxon) | 3-Tier 100vh layout (telemetry header + instrumentation deck + tabbed console) |
| Accessibility testing (screen reader, keyboard nav) | Continuous integration / deployment pipeline | All modules wrapped in defensive ErrorBoundary |

---

## Quick Start

### Prerequisites
- Node.js 20+
- npm or yarn

### Installation

```bash
git clone https://github.com/naomytocin/NucleonWeb.git
cd NucleonWeb
npm install
```

### Development

```bash
npm run dev      # Start dev server at http://localhost:5173/
npm run build    # Production build
npm run preview  # Preview production build
npm test         # Run physics test suite (59 tests)
```

## Architecture

### Physics Engine (`src/sim/`)
Ported from verified Rust RBMK-1000 physics:
- `params.rs` → `params.ts` — Calibrated RBMK-1000 parameters (standard & legacy_1986 presets)
- `state.ts` → `state.ts` — `ReactorState`, `ControlInputs`, `Telemetry`, annunciator bits
- `kinetics.ts` → `kinetics.ts` — 6-group point neutron kinetics (RK4), 3-group decay heat, period meter
- `rods.ts` → `rods.ts` — Control-rod kinematics, S-curve worth curves, graphite-displacer tip effect
- `thermal.ts` → `thermal.ts` — Coolant-channel mathematics, void model, pump/flow aggregation
- `steam.rs` → `steam.ts` — Saturated steam/water property fits
- `turbine.rs` → `turbine.rs` — 2×TG set: shaft dynamics, synchronisation, condenser vacuum
- `reactor.ts` → `reactor.ts` — `Reactor` facade: deterministic stepping, reactivity budget, protections

### Simulation Store (`src/lib/SimulationContext.tsx`)
- Fixed-timestep (60 Hz) sub-stepped accumulator
- Time compression: 1x, 2x, 5x, 10x, PAUSE
- Scenario presets: Cold Shutdown, Hot Standby, 50% Steady Power, 1986 Xenon Instability
- Smooth pump/valve/rod transition state (`actual` vs `target` values)

### Components (`src/components/`)
| Component | Description |
|-----------|-------------|
| `StateButton.tsx` | 3-state industrial backlit button (OFF red / TRANSITIONING amber blinker / ON emerald) with status dot |
| `AnalogGauge.tsx` | Pivot-locked SVG analog gauge with tabular-nums digital readout |
| `Synchroscope.tsx` | Generator-grid synchroscope with phase degree readout |
| `RBMKCore.tsx` | 29×29 orthogonal RBMK-1000 core mimic map with rod insertion & void/power display |
| `AtmosphericOverlay.tsx` | Light-reactive dust particles + dirty-lens optical bloom (canvas, mix-blend-screen) |
| `AnnunciatorBank.tsx` | 20-tile Soviet annunciator fascia (4 banks × 5 tiles) + ACK/SILENCE |
| `SIURPanel.tsx` | Reactor & Rods station: AZ-5 SCRAM, rod groups, AR AUTO, setpoint slider |
| `CoolantFeedwaterPanel.tsx` | Coolant & Feedwater station: pumps, MCPs, FW pumps, BRU-K bypass |
| `TurbineGridPanel.tsx` | Turbine & Grid station: TSV valves, GVP governors, Turbine Reset, Grid Breakers |
| `TutorialBar.tsx` | Guided tutorial footer with auto-advancement |
| `EscModal.tsx` | ESC Pause / Scenarios / Settings modal |
| `ErrorBoundary.tsx` | Defensive error boundary wrapping the app |

### Audio (`src/audio/SoundEngine.ts`)
Procedural Web Audio synthesizer with concrete-room reverb:
- Dry + Wet parallel routing through `ConvolverNode` (~1.1s exponential impulse response)
- 50 Hz electrical hum, RPM-scaled turbine drone
- Metallic switch clicks, relay clacks, servo whirr
- Geiger ticks (silent below criticality)
- Two-tone Soviet warning klaxons

## Physics Model Highlights

- **6-group delayed neutron kinetics** with RK4 integration
- **Positive coolant void coefficient** — the RBMK signature hazard
- **Doppler fuel feedback** — fast negative feedback
- **Iodine-135 → Xenon-135 poisoning** — iodine pit behavior
- **Graphite-displacer tip effect** — positive scram spike on AZ-5 initiation
- **8 Main Circulation Pumps** with run-up/coast-down dynamics
- **4 Steam Drums** with two-phase shrink/swell level & pressure
- **BRU-K steam bypass valves** with automatic pressure control
- **2 Turbogenerators** with shaft dynamics, synchronisation, grid breakers
- **Plant interlocks** with automatic AZ-5 protections (bypassable)

## Visual Design

- **Deep obsidian canvas** (`bg-[#09090b]`) with Omarchy-style pixelated dotted matrix background
- **Matte dark instrument panels** (`bg-zinc-950/90 border border-zinc-800/90`)
- **font-mono tabular-nums** for all live numerals
- **Retrofuturistic soft acrylic backlight glows** on active controls
- **3-State Industrial Backlit Buttons**: OFF (solid red), TRANSITIONING (sharp digital yellow blinker), ON (solid emerald green) with glowing status dots
- **Pivot-locked SVG Analog Gauges** — needles strictly locked to center pivot via native SVG `transform="rotate(angle cx cy)"`
- **Light-Reactive Dust Particles** — ~45 slow-drifting dust motes that dynamically illuminate near active controls
- **Dirty-Lens Optical Bloom** — `mix-blend-screen` halation vignette

## Project Structure

```
NucleonWeb/
├── index.html
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.js
├── postcss.config.js
├── package.json
├── PLAN.md
├── README.md
├── sim/                          # Original Rust physics (reference)
│   ├── params.rs, steam.rs, state.rs, kinetics.rs, rods.ts
│   ├── thermal.rs, turbine.rs, reactor.rs, tests.rs
├── src/
│   ├── sim/                      # TypeScript physics port
│   │   ├── params.ts, steam.ts, state.ts, kinetics.ts
│   │   ├── rods.ts, thermal.ts, turbine.rs, reactor.ts
│   │   └── __tests__/reactor.test.ts
│   ├── lib/
│   │   └── SimulationContext.tsx
│   ├── components/
│   │   ├── StateButton.tsx
│   │   ├── AnalogGauge.tsx
│   ├── │   Synchroscope.tsx
│   │   ├── RBMKCore.tsx
│   │   ├── AtmosphericOverlay.tsx
│   │   ├── AnnunciatorBank.tsx
│   │   ├── SIURPanel.tsx
│   │   ├── CoolantFeedwaterPanel.tsx
│   │   ├── TurbineGridPanel.tsx
│   │   ├── TutorialBar.tsx
│   │   ├── EscModal.tsx
│   │   ├── ErrorBoundary.tsx
│   │   └── index.ts
│   ├── audio/
│   │   └── SoundEngine.ts
│   ├── App.tsx
│   └── main.tsx
```

## Development Roadmap

### Immediate Priorities
- [ ] Complete guided tutorial with interactive target highlighting
- **Add sound effect triggers on button interactions** (switch clicks, relay clacks, servo whirr)
- Complete atmospheric dust particle illumination from active controls
- Add scenario preset loading from ESC menu

### Medium Term
- Multi-unit / dual-reactor support
- Export/import scenario configurations
- Reactivity margin (ORM) live calculator
- Export simulation data to CSV/JSON
- Accessibility (ARIA, keyboard navigation)

### Long Term
- Multiplayer / co-pilot mode
- Real-time data visualization dashboards
- Mobile / touch interface optimization

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m 'Add some feature'`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a Pull Request

## License

ISC License

---

**NucleonWeb** — Build, operate, and understand the RBMK-1000. From cold shutdown to grid synchronisation, experience the full control room experience in your browser.