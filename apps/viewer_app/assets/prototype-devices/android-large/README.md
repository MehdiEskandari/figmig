# Android Large prototype frames

Figmig draws both device finishes, the smaller inspector previews and the SVG
hit target from one local geometry definition. The preset identifiers preserve
compatibility with imported documents.

The player places a 360 × 800 screen at (15, 15) inside a 393 × 830 device.
The full-size PNGs use 3× resolution, giving a 1080 × 2400 transparent screen
at (45, 45). The extra three logical pixels on the right hold the side buttons.

Run these commands from the repository root after installing dependencies.

~~~sh
node scripts/generate-android-large.mjs
node --test apps/viewer_app/viewer-app/prototype-device-assets.test.mjs
~~~

The generator updates the PNGs, SVG and SHA-256 checksums in device.json. It
runs offline and uses the same dimensions as the prototype player.
