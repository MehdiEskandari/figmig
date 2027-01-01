#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
macos_dir="$(cd "$script_dir/.." && pwd)"
task_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
benchmark_output="${BENCHMARK_OUTPUT:-$macos_dir/benchmarks/results/native-vertical-slice-$task_stamp.json}"

cargo build --manifest-path "$macos_dir/Core/Cargo.toml" --release --locked
swift run \
  --package-path "$macos_dir" \
  -c release \
  FigmigBench \
  --output "$benchmark_output" \
  "$@"
