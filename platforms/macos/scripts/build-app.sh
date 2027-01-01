#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
macos_dir="$(cd "$script_dir/.." && pwd)"
configuration="${CONFIGURATION:-release}"
output_dir="${OUTPUT_DIR:-$macos_dir/build}"
version="${VERSION:-0.1.0}"
build_number="${BUILD_NUMBER:-1}"

mkdir -p "$output_dir"
output_dir="$(cd "$output_dir" && pwd)"
task_temp_dir="$(mktemp -d "$output_dir/.figmig-build.XXXXXX")"

cleanup() {
  case "$task_temp_dir" in
    "$output_dir"/.figmig-build.*) rm -rf -- "$task_temp_dir" ;;
    *) printf 'Refusing to remove unexpected temporary path: %s\n' "$task_temp_dir" >&2 ;;
  esac
}
trap cleanup EXIT

host_arch="$(uname -m)"
if [[ "$host_arch" != "arm64" ]]; then
  printf 'Figmig Mac currently targets Apple Silicon; found %s.\n' "$host_arch" >&2
  exit 1
fi

cargo build --manifest-path "$macos_dir/Core/Cargo.toml" --release --locked

build_arguments=(--package-path "$macos_dir" -c "$configuration" --product Figmig)
swift build "${build_arguments[@]}"
binary_dir="$(swift build "${build_arguments[@]}" --show-bin-path)"

staged_app="$task_temp_dir/Figmig.app"
contents_dir="$staged_app/Contents"
mkdir -p "$contents_dir/MacOS" "$contents_dir/Resources"
install -m 755 "$binary_dir/Figmig" "$contents_dir/MacOS/Figmig"
install -m 644 "$macos_dir/Support/Info.plist" "$contents_dir/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" "$contents_dir/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $build_number" "$contents_dir/Info.plist"

shader_air="$task_temp_dir/SceneShaders.air"
xcrun -sdk macosx metal \
  -c "$macos_dir/Sources/FigmigNative/Shaders/SceneShaders.metal" \
  -o "$shader_air"
xcrun -sdk macosx metallib \
  "$shader_air" \
  -o "$contents_dir/Resources/FigmigShaders.metallib"

swift "$script_dir/render-app-icon.swift" "$macos_dir/Support/AppIcon.svg" "$contents_dir/Resources/Figmig.icns"

if [[ "$configuration" == "release" ]]; then
  strip -x "$contents_dir/MacOS/Figmig"
fi

codesign --force --sign - "$staged_app" >/dev/null
codesign --verify --deep --strict "$staged_app"

app_bundle="$output_dir/Figmig.app"
if [[ -e "$app_bundle" ]]; then
  mv "$app_bundle" "$task_temp_dir/Figmig.previous.app"
fi
mv "$staged_app" "$app_bundle"
printf '%s\n' "$app_bundle"
