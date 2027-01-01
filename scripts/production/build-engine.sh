#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
engine_output="${FIGMIG_ENGINE_PKG:-${production_root}/engine-pkg}"
target_output="${FIGMIG_WASM_TARGET_DIR:-${production_root}/wasm-target}"
rust_toolchain="${FIGMIG_RUST_TOOLCHAIN:-1.91.1}"

case "${production_root}" in
  "${repository_root}"|/|"")
    echo "Refusing unsafe production working directory: ${production_root}" >&2
    exit 1
    ;;
esac

for command_name in cargo rustc rustup wasm-pack strings; do
  if ! command -v "${command_name}" >/dev/null 2>&1; then
    echo "Missing required command: ${command_name}" >&2
    exit 1
  fi
done

if [[ "$(wasm-pack --version)" != "wasm-pack 0.15.0" ]]; then
  echo "wasm-pack 0.15.0 is required for reproducible release output." >&2
  exit 1
fi
if ! rustup run "${rust_toolchain}" rustc --version >/dev/null 2>&1; then
  echo "Rust toolchain ${rust_toolchain} is required." >&2
  exit 1
fi
if ! rustup target list --toolchain "${rust_toolchain}" --installed \
  | grep -Fxq 'wasm32-unknown-unknown'; then
  echo "Install wasm32-unknown-unknown for Rust ${rust_toolchain}." >&2
  exit 1
fi

wasm_opt_bin="${WASM_OPT_BIN:-}"
if [[ -z "${wasm_opt_bin}" ]] && command -v wasm-opt >/dev/null 2>&1; then
  wasm_opt_bin="$(command -v wasm-opt)"
fi
if [[ -z "${wasm_opt_bin}" ]] && [[ "$(uname -s)" == "Darwin" ]]; then
  while IFS= read -r candidate; do
    wasm_opt_bin="${candidate}"
    break
  done < <(find "${HOME}/Library/Caches/.wasm-pack" -type f -path '*/bin/wasm-opt' 2>/dev/null | sort -r)
fi
if [[ -z "${wasm_opt_bin}" || ! -x "${wasm_opt_bin}" ]]; then
  echo "wasm-opt is required (install Binaryen or set WASM_OPT_BIN)." >&2
  exit 1
fi

mkdir -p "${production_root}" "${engine_output}" "${target_output}"

rust_sysroot="$(rustup run "${rust_toolchain}" rustc --print sysroot)"
cargo_store="${CARGO_HOME:-${HOME}/.cargo}"
remap_flags="--remap-path-prefix=${repository_root}=/workspace --remap-path-prefix=${rust_sysroot}=/rust --remap-path-prefix=${cargo_store}=/cargo"

(
  cd "${repository_root}"
  RUSTFLAGS="${remap_flags} ${RUSTFLAGS:-}" \
  CARGO_TARGET_DIR="${target_output}" \
  RUSTUP_TOOLCHAIN="${rust_toolchain}" \
    wasm-pack build engine \
      --release \
      --target web \
      --out-dir "${engine_output}" \
      --out-name figma_viewer_engine \
      --no-typescript \
      --no-pack \
      --no-opt
)

unoptimized_wasm="${engine_output}/figma_viewer_engine_bg.wasm"
optimized_wasm="${engine_output}/figma_viewer_engine_bg.wasm.optimized"
"${wasm_opt_bin}" "${unoptimized_wasm}" \
  -o "${optimized_wasm}" \
  -Oz \
  --strip-debug \
  --strip-producers \
  --enable-bulk-memory \
  --enable-nontrapping-float-to-int
mv "${optimized_wasm}" "${unoptimized_wasm}"

if strings "${unoptimized_wasm}" | grep -E -q '/Users/|/home/|\\\\Users\\\\|\.cargo/registry|\.rustup/'; then
  echo "WASM release still contains a local build path." >&2
  exit 1
fi

echo "Production WASM package built at ${engine_output}"
