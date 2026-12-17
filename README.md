# BoxCraft 10.1.7

BoxCraft is a browser-based voxel game with a MicroPython server for Pico W-class
devices and an optional Node.js bridge for Java-protocol clients.

The default 10.1.7 presentation is Sunlit Storybook: warm menu colors, golden
daylight, and a warmer procedural block-texture preset. Players can change the
menu theme in Settings and choose another texture style from the start screen.

## Source layout

- `index.html`, `app.js`, and `engine.js` provide the game interface and gameplay.
- `renderer-webgpu.js` contains the WebGPU renderer.
- `main.py` is the Pico server for Wi-Fi, rooms, saves, and the Java preview.
- `gateway.js` and `protocol-bridge.js` are Java-protocol bridge entry points.
- `mod-worker.js` and `shader-mod-runtime.js` support mod runtimes.

The Pico server serves the browser client from `www/`. It expects the bundled
assets there as gzip-compressed files (for example, `www/app.js.gz`); the
uncompressed root copies are the editable sources. The `www/` tree includes the
Three.js modules, mods, texture packs, atlases, and Java resource pack. The
desktop `win.py` launcher referenced by the client was not included.

The `gateway.js` bridge requires Node.js and the `ws` dependency in
`package.json`.

When the Pico starts its access point without a configured password, it creates
a fresh password for that boot and prints it to the device console. Do not commit
personal Wi-Fi credentials or other secrets.
