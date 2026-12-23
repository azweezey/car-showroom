# car showroom (VR + phone MVP)

A small 3D car showroom with three unbranded cars. It runs in a phone or desktop browser and in the Meta Quest browser.

- **Live:** https://azweezey.github.io/car-showroom/
- **Your own recordings:** tap **use my own recordings**, then pick audio files from the device for the selected car's six clips (Start, Idle, Rev, Shut off, Door, Trunk). Pick several at once if the file names include the clip word (for example `my-car-idle.wav` goes to Idle), or pick one file per clip row. The files are saved only in that browser on that device (IndexedDB) and are never uploaded. **remove** or **clear this car's recordings** puts the built-in synthesized sounds back. The built-in sounds stay the default for everyone else.
- **Older private path:** add `?private=1` and serve a local `private-audio/<carId>/<clip>.wav` folder next to the page. That folder is git-ignored and never deployed. This only works for a locally served copy. Missing clips fall back to the built-in synthesized sounds.

## What it does

- Phone / desktop: drag to spin, pinch or scroll to zoom, tap a car or a tab to choose it.
- Sound buttons per car: **Start** (cold start, then looping idle), **Idle** (loops until Shut off), **Rev** (one rev over the idle), **Shut off**, **Door**, **Trunk**. The header and the label above each car show whether the engine is running.
- **details** shows example tap points (price, mileage, year) on the selected car.
- **Ask about this car** opens a form. It says the question is saved only on this device and nothing is sent. Questions stay in localStorage on that device.
- **credits** lists every model with its artist and license.
- Quest (immersive-vr): walk around room-scale, left hand or left stick to teleport, right stick left/right to snap turn 30 degrees, right hand or controller ray to press panel buttons and pick cars. Exhaust sound comes from the back of the car (positional audio). Hands and controllers both work.

## Cars

| slot | file | source | license |
|---|---|---|---|
| classic sports car | `public/models/classic-sports.glb` | "FREE 1975 Porsche 911 (930) Turbo" by Lionsharp Studios (Karol Miklas) | CC BY 4.0 |
| luxury sedan | `public/models/luxury-sedan.glb` | "Bentley Flying Spur Photorealistic 3D Car Model." by sherif shawky | CC-BY-4.0 |
| sedan | `public/models/sedan.glb` | "Black Sedan Car" from the Mint CC0 library | CC0 |

Logos, badges, brand lettering and plates were removed from the first two models. The luxury sedan went from about 1.58 million triangles to 177,024, and from 119 meshes to 32 draws. The room was built with Bob (`room-src/showroom.pipe`).

## Develop

```bash
npm install
npm run dev            # http://localhost:5198/car-showroom/ if started on 5198
npm run build          # -> dist-local/  (dist folders are wiped on box refresh; rebuild any time)
npm run preview        # http://localhost:4340/car-showroom/
node scripts/verify.mjs http://localhost:4340/car-showroom/ --shots
```

## Kept private (not in this repo)

Raw source models, the NC-licensed Batur model, and the Bentley and Porsche exhaust recordings and clips live outside this repo under `/workspace/quest-lab/car-showroom-private/`.

## Deploy

Source lives on `main`. The built site (`dist-local/`) is pushed to the `gh-pages` branch, which GitHub Pages serves. Never put recordings, the `private-audio/` folder or the Batur model in either branch.

## Next

- Josh tests it on the Quest 2 and reports what he saw.
- Clean up the luxury sedan interior and wheel hubs, which got faceted from the hard triangle cut.
- Real recorded sounds, once approved for public use.
