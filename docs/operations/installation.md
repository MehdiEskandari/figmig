# Installation

For personal editing, use the [quick start](../../README.md#personal-setup). Rust and wasm-pack are optional for that workflow. See [company deployment](company-deployment.md) for private hosting. The commands below set up a development machine. Verify the Node.js version before installing dependencies.

## Required Tools

- `git`
- `python3`
- Node.js 24 with npm
- `rustup` with a stable Rust toolchain
- `wasm-pack`
- Chrome or Chromium for live visual/CDP audits

## macOS Setup

```bash
xcode-select --install

brew install git node python rustup wasm-pack
rustup-init -y
source "$HOME/.cargo/env"

git clone https://github.com/MehdiEskandari/figmig.git
cd figmig
npm ci
```

## Linux Setup

```bash
sudo apt update
sudo apt install -y git curl build-essential python3 nodejs npm

curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"

cargo install wasm-pack

git clone https://github.com/MehdiEskandari/figmig.git
cd figmig
npm ci
```

## Verify Tools

```bash
git --version
python3 --version
node --version
npm --version
cargo --version
rustc --version
wasm-pack --version
```

## Build And Check Engine

```bash
npm run check:engine
npm run build:engine
```

The engine build writes generated WASM package output to:

```text
apps/viewer_app/engine/pkg
```

## Run The App

Start the converter/viewer server:

```bash
npm run start:local
```

Then open:

```text
http://127.0.0.1:8123/design/
```

## Run Tests

```bash
npm test
```

## Useful Individual Commands

```bash
npm run test:decoder
npm run test:split
npm run test:viewer-render
npm run test:realtime
```

## Notes

- The normal flow is the split converter + viewer flow.
- The converter server is Python-backed and serves the viewer at `/design/`.
- The JS decoder and viewer tooling require Node dependencies from `npm install`.
- Rust/WASM engine commands require `cargo` and `wasm-pack`.
- Live Figma parity audits require Chrome/Chromium with a reachable DevTools/CDP session.
