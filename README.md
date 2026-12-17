# BoxCraft 10.1.7

BoxCraft is a browser-based voxel game with a MicroPython server for Pico W-class
devices and an optional Node.js bridge for Java-protocol clients.

The default 10.1.7 presentation is Sunlit Storybook: warm menu colors, golden
daylight, and a warmer procedural block-texture preset. Players can change the
menu theme in Settings and choose another texture style from the start screen.
The home screen also surfaces the most recently saved local world for one-click
continuation; it uses the existing unique world ID and save library. See
`ROADMAP.md` for the phased plan for the remaining BoxCraft update ideas.
The redesigned start screen is a focused world launcher: world selection is the
first launch card, Creative and Survival have their own cards, and social/arcade
destinations live in one compact navigation bar. Optional mods, textures, and
Rust add-ons remain available under the collapsed Customize your game panel.
The launcher includes a pointer-responsive 3D landscape preview with drifting
clouds, layered terrain, voxel trees and cabin, a river, and floating voxels.
The preview also includes a small cabin, player, wildlife, campfire, crystal,
butterflies, and live scene-status detail. Blackhole Void is a dark, bright-edged liquid-glass
theme with ambient void orbits, reflective card surfaces, and restrained motion.
The home surface now shows saved-world and recent-adventure facts. Customization
expands as a full-width workspace with interactive texture previews; built-in
packs include Classic, Lush Worlds, Sunlit Storybook, Deepstone, and Voidglass.
Settings include persistent menu scaling and high-contrast options; menus also
respect the operating system's reduced-motion preference and browser zoom.
The title-screen landscape has a slow day/night tint and drifting clouds, with
persistent Forest, Desert, and Snowy Peaks mood previews that do not change
generated worlds. The BoxCraft logo animates on entry, and buttons provide
consistent hover, press, disabled, and keyboard-focus feedback.

## Source layout

- `index.html`, `app.js`, and `engine.js` provide the game interface and gameplay.
- `renderer-webgpu.js` contains the WebGPU renderer.
- `main.py` is the Pico server for Wi-Fi, rooms, saves, and the Java preview.
- `gateway.js` and `protocol-bridge.js` are Java-protocol bridge entry points.
- `mod-worker.js` and `shader-mod-runtime.js` support mod runtimes.

The Pico server serves the browser client from `www/`. All static browser
assets are stored there as gzip-compressed files (for example,
`www/app.js.gz`); the uncompressed root copies remain the editable sources.
The already-compressed Java resource-pack ZIP is intentionally served raw.
Python and Node.js server/bridge files, package metadata, and documentation
stay at the repository root because they are not browser assets. The `www/`
tree includes the Three.js modules, mods, texture packs, and atlases. The
desktop `win.py` launcher referenced by the client was not included.

When editing `app.js` or `index.html`, regenerate the matching `www/*.gz`
bundle so the Pico-served client stays in sync with the editable source. Also
bump the shared `?v=` script cache key in `index.html` and the matching update
ID comment in `app.js`; otherwise browsers may keep using an older script for
up to an hour.

The `gateway.js` bridge requires Node.js and the `ws` dependency in
`package.json`.

When the Pico starts its access point without a configured password, it creates
a fresh password for that boot and prints it to the device console. Do not commit
personal Wi-Fi credentials or other secrets.
