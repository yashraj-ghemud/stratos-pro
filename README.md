![A jet flies over layered mountains at dawn while the flight instruments move](.github/readme-assets/hero.svg)

# STRATOS Pro

**[Play online on Cloudflare Pages](https://stratos-pro.pages.dev/)**

A browser-based 3D jet flight game built with Three.js and Vite. Fly over mountains and towns, complete circuits, practise runway landings, or try carrier operations.

## Easy landing

Choose **Easy Landing** from the menu to start lined up with the airbase. Landing assist is enabled by default: it stabilizes speed, descent and wings, lowers gear and flaps, softens the flare and brakes after touchdown. Follow the green instructions on screen. Strong stick input gives you manual control; **F3** switches assist off/on. Assist works on a lined-up runway 36 final with FBW controls; carrier landings remain manual.

Landing gear cannot suffer overspeed damage or get stuck.

## Controls

- **W / S**: pitch (S pulls up)
- **A / D**: roll; **Q / E**: rudder
- **R / F**: throttle up/down
- **G**: landing gear; **V**: flaps
- **SPACE**: wheel brakes; **B**: speed brake
- **C**: camera; **P**: pause
- **F1**: full controls; **F2**: FBW/manual flight controls
- **F3**: landing assist on/off

Gamepad and touch controls are also supported.

## Run locally

Requires Node.js 22.12+ (or another version supported by Vite 8).

```sh
npm ci
npm run dev
```

On Windows, you can also double-click `START STRATOS.bat`. The game opens at http://localhost:5199.

## Verify and build

```sh
npm test
npm run build
```

Tests simulate standard, low and crosswind approaches using the actual flight dynamics with a flat test airfield. They also check manual override, takeoff isolation and gear operation after overspeed. Build output is written to `dist/`.

## Deploy to Cloudflare Pages

```sh
npm run build
npx wrangler pages deploy dist --project-name stratos-pro
```

For a Git-connected Pages project, use build command `npm run build` and output directory `dist`.

## Assets

Terrain textures are from [Poly Haven](https://polyhaven.com/) under CC0. The water normal texture comes from the [Three.js examples](https://github.com/mrdoob/three.js) (MIT). `fetch-textures.mjs` can download the texture assets again. Google Fonts supplies Rajdhani and Share Tech Mono.

See [third-party notices](public/THIRD_PARTY_NOTICES.txt).
