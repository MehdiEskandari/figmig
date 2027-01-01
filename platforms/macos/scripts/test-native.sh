#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
macos_dir="$(cd "$script_dir/.." && pwd)"

cargo test --manifest-path "$macos_dir/Core/Cargo.toml" --release --locked
cargo build --manifest-path "$macos_dir/Core/Cargo.toml" --release --locked
swift test --package-path "$macos_dir" -c release
