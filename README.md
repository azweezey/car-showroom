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
- **guided flow:** a 3-step bar at the top walks a visitor through **1. Build yours** (opens the paint studio) -> **2. Sit inside** (turns the interior cutaway on and highlights Start, Rev and Door) -> **3. Save your build**. **Next** moves to the next step, tapping a step jumps to it, and **hide** collapses the bar to a small guide button.
- **save your build + lead capture:** step 3 opens **Save your build** with a summary of the car and its colours, a scannable QR code and a **Copy build link** button. The build link (`?car=...&p=...`) reopens the same car with the exact custom colours. The **Send my build / Ask about this car** form saves every lead on the device. With `?webhook=<https url>` the lead is POSTed as JSON (name, contact, note, car, colours, build link, time, metrics) and only an HTTP 2xx response shows "Sent to dealer". With `?dealer_email=<email>` it offers a prefilled mailto to that address. With neither, it says the lead was saved on this device and not sent. The **stats** drawer can export the on-device lead log as CSV.
- **session metrics:** the **stats** button, or `?stats=1`, opens the Dealer Stats drawer. It counts sessions started, guided-flow steps reached (a completion funnel for steps 1 to 3), average time in the showroom, VR sessions and time in the headset, builds saved, leads submitted, and car and colour picks. Counts are kept in that browser on that device only. **Export metrics (JSON)**, **Export leads (CSV)** and **Reset stats** are in the drawer.
- **paint** (luxury sedan and classic sports car) opens the paint studio. Paint Studio + Interior Cutaway now work on both the classic sports car and the luxury sedan. The classic sports car's quick groups are all exterior paint, all seats, all rims, and bumpers + trim. Pick a target: **all exterior paint**, **all seats**, **all rims**, **brake calipers**, or one part from the category filter (paintable / exterior / interior / wheels / trim) and part list. You can also tap a paintable surface on the car. Then tap a colour swatch (racing green, ivory, burgundy, deep blue, saddle, charcoal, silver, midnight) or pick a **custom** colour. **reset part** restores the target, **reset all** restores the whole car. **interior cutaway** hides the body shell, roof, glass, lights and headliner so you can see and recolour the seats, dash and cabin trim. Switching to another car turns the cutaway off and closes the panel. Paint choices last until the page reloads.
- **visual upgrade:** studio softbox reflections (a PMREM environment with overhead softbox strips) so metallic paint, chrome and glass catch light strips; a darker honed-stone floor with faint tile seams and recessed ceiling light coves; soft contact shadows under each car; and Sculta-built showroom props: illuminated turntable rims (`public/models/turntable-rim.glb`), a spec stand by each car (`public/models/spec-stand.glb`) and a consultation lounge along the back wall (`public/models/lounge-props.glb`). The old plinth rims, counter and bench in `showroom.glb` are hidden and replaced by these props. Rims, stands and shadows are drawn as instanced meshes and the lounge is merged by material, so the pass stays under the 150 draw-call budget. The Sculta source scripts are `room-src/turntable-rim.sculta`, `room-src/spec-stand.sculta` and `room-src/lounge-props.sculta`.
- Quest (immersive-vr): walk around room-scale, left hand or left stick to teleport, right stick left/right to snap turn 30 degrees, right hand or controller ray to press panel buttons and pick cars. Exhaust sound comes from the back of the car (positional audio). Hands and controllers both work.
- Quest paint: when the luxury sedan or the classic sports car is selected, the glass panel has a **paint + interior cutaway** button. The paint panel has **interior cutaway**, target buttons (**exterior**, **seats**, **rims**, **calipers**, **aimed part**), 8 colour swatches, **reset target**, **reset all** and **back**. With the paint panel open, point the right hand or controller at the selected car and pull the trigger or pinch to pick the part you are aiming at; it becomes the target.

## Cars

| slot | file | source | license |
|---|---|---|---|
| classic sports car | `public/models/classic-sports.glb` | "FREE 1975 Porsche 911 (930) Turbo" by Lionsharp Studios (Karol Miklas) | CC BY 4.0 |
| luxury sedan | `public/models/luxury-sedan.glb` | "Bentley Flying Spur Photorealistic 3D Car Model." by sherif shawky | CC-BY-4.0 |
| sedan | `public/models/sedan.glb` | "Black Sedan Car" from the Mint CC0 library | CC0 |

Logos, badges, brand lettering and plates were removed from the first two models. The luxury sedan now uses the paint-parts version of the same model: badges, the front plate and the winged grille emblem removed, both brand textures removed, 287,008 triangles. Sections that share a material look are merged into 37 meshes, and each paintable part keeps its own range inside its mesh and gets its colour from vertex colours, so parts stay separately paintable. `public/models/luxury-sedan-parts.json` lists the kept parts and those ranges. The model build script is `tools-local/build-lux-paint.mjs` (local only). The room was built with Bob (`room-src/showroom.pipe`).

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
- Josh tests the luxury sedan and classic sports car paint studio and interior cutaway on the Quest 2.
- Josh tries the guided 3-step flow, scans the save-your-build QR code, and checks the stats drawer.
- Josh looks at the visual upgrade (softbox reflections, darker stone floor, contact shadows, turntable rims, spec stands, lounge) on the Quest 2 and reports what he saw.
- Real recorded sounds, once approved for public use.
