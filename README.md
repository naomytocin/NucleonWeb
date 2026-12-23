# NucleonWeb

An RBMK-1000 reactor control-room simulator that runs in the browser.

**Live site:** https://nucleonweb.naomytocin.workers.dev/

Start from cold shutdown, bring the reactor to power, spin up the turbogenerators, and sync to the grid. The physics are ported from a reference Rust implementation, so the RBMK quirks are real: positive void coefficient, xenon poisoning (the "iodine pit"), the AZ-5 graphite-tip spike, and more. An interactive tutorial walks you through the controls.

## Run locally

Needs Node.js 20+.

```bash
npm install
npm run dev       # dev server at http://localhost:5173
npm run build     # production build into dist/
npm run preview   # serve the production build
npm test          # run the test suite
```

## Deploy

Hosted on Cloudflare Workers with static assets. Config is in `wrangler.jsonc`.

```bash
npm run build
npx wrangler deploy
```

## Controls and tips

- Use the tabs (SIUR, COOLANT, SIUT) to switch stations.
- Press `ESC` for pause, scenarios, themes, and CRT settings.
- The CRT effect has an intensity slider in settings (0 = off).
- The tutorial advances when you use the real controls.

## Tech stack

Vite, TypeScript, React 19, Tailwind CSS v4, WebGL shaders, Canvas, Web Audio, Vitest.

Key folders:

```
src/sim/         physics engine (kinetics, rods, thermal, turbine, reactor)
src/components/  UI panels, gauges, core map, CRT overlay, tutorial
src/audio/       procedural sound engine
src/lib/         simulation state, tutorial logic, theme, CRT settings
```

## License

MIT, with a no-Claude clause. See [LICENSE](LICENSE).
