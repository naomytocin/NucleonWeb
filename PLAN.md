# NucleonWeb — Project Plan

## Status
- Infrastructure: Vite 8 + React 19 + TypeScript 7 + Tailwind 4 + Vitest 5 — configured, `tsc --noEmit` passes, `vitest run` works
- Physics source: `./sim/*.rs` (Rust reference) — verified read
- Target: `src/sim/*.ts` (TypeScript port) + `src/sim/__tests__/reactor.test.ts` (Vitest port)

## Workstream A — Physics Engine & Simulation Store
| Task | Owner | Files |
|------|-------|-------|
| A1: Port Rust physics to TS | Worker A1 | `src/sim/{params,steam,state,kinetics,rods,thermal,turbine,reactor}.ts` |
| A2: Port tests to Vitest | Worker A2 | `src/sim/__tests__/reactor.test.ts` |
| A3: SimulationContext | Worker A3 | `src/lib/SimulationContext.tsx` |

## Workstream B — Design System & Components
| Task | Owner | Files |
|------|-------|-------|
| B1: StateButton (3-state) | Worker B1 | `src/components/StateButton.tsx` |
| B2: AnalogGauge + Synchroscope | Worker B2 | `src/components/AnalogGauge.tsx`, `Synchroscope.tsx` |
| B3: RBMKCore 29×29 map | Worker B3 | `src/components/RBMKCore.tsx` |
| B4: AtmosphericOverlay | Worker B4 | `src/components/AtmosphericOverlay.tsx` |

## Workstream C — App Layout, Panels, Audio
| Task | Owner | Files |
|------|-------|-------|
| C1: App layout + tiers + ErrorBoundary | Worker C1 | `src/App.tsx`, `src/components/ErrorBoundary.tsx` |
| C2: Annunciator fascia (20 tiles) | Worker C2 | `src/components/AnnunciatorBank.tsx` |
| C3: Station tabs (SIUR/Coolant/Turbine) | Worker C3 | `src/components/{SIURPanel,CoolantFeedwaterPanel,TurbineGridPanel}.tsx` |
| C4: Tutorial bar + ESC modal | Worker C4 | `src/components/{TutorialBar,EscModal}.tsx` |
| C5: SoundEngine | Worker C5 | `src/audio/SoundEngine.ts` |

## Verification
- `npm test` — all ported physics tests pass (100%)
- `npx tsc --noEmit` — zero errors
- `npm run build` — clean production bundle
- Dev server at 1440×900 — zero clipping, zero blanking
