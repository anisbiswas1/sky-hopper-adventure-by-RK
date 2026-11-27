# Sky Hopper Adventure 3D

A polished 3D endless arcade jumping game built with **Three.js, Vite, ES Modules, Web Audio API, and PWA support**.

## Features

- **Real 3D Rendering (Three.js):** 2.5D/3D side-scrolling presentation with `WebGLRenderer`, `PerspectiveCamera`, `DirectionalLight` + `HemisphereLight`, soft shadows, and 4 quality presets (`Low`, `Medium`, `High`, `Ultra`).
- **16 Rigged & Animated 3D Characters:** Each character has its own `.glb` model (`public/assets/characters/<id>/character.glb`) with 12 semantic animation clips (`Idle`, `Run`, `JumpStart`, `JumpUp`, `Fall`, `Land`, `DoubleJump`, `Hit`, `Victory`, `RocketAscend`, `RocketHover`, `RocketDescend`).
  - **Original 8 (IDs preserved):** `chick`, `penguin`, `frog`, `cat`, `robot`, `unicorn`, `dragon`, `alien`
  - **New 8:** `human-adventurer`, `astronaut`, `panda`, `fox`, `tiger`, `rabbit`, `wolf`, `dinosaur`
- **3D Character Shop:** Category filters (`All`, `Animals`, `Fantasy`, `Robots`, `Aliens`, `Humans`, `Space`), live rotatable 3D showcase, rarity badges, and instant live equipping.
- **Rebuilt 30-Second Rocket Bonus Mode:** Velocity-based flight physics with dedicated **ASCEND** and **DESCEND** Pointer-Event buttons on mobile and `W`/`ArrowUp` + `S`/`ArrowDown` on desktop.
- **6 Dynamic 3D Environments:** Green Valley, Fantasy Forest, Desert Run, Snow Mountain, Neon Cyber World, and Space Dimension.
- **Backward-Compatible Save System:** Automatically migrates `skyhopper_v1` `localStorage` data to `skyhopper_v2`.

## Controls

- **Normal Mode:**
  - **Mobile:** Tap anywhere on the game screen to jump; tap again mid-air to double jump.
  - **Desktop:** Click, `Space`, `ArrowUp`, or `W`.
- **Rocket Bonus Mode (30s):**
  - **Mobile:** Hold `⬆ ASCEND` or `⬇ DESCEND` buttons.
  - **Desktop:** Hold `ArrowUp` / `W` to ascend, `ArrowDown` / `S` to descend.
- **Pause:** `⏸` button, `Escape`, or `P`.

## Development Commands

```bash
npm install
npm run generate:characters   # Regenerates all 16 rigged .glb models & thumbnails
npm run dev                   # Start Vite dev server
npm test                      # Run Vitest unit & asset verification suite
npm run build                 # Build static production bundle into dist/
```

## GitHub Pages Deployment

The project uses relative asset paths (`base: "./"` in `vite.config.js`) so it works on any GitHub Pages subpath. Pushing to `main` triggers `.github/workflows/deploy.yml` to test, build `dist/`, and deploy automatically.
