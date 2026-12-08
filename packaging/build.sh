#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"
sysroot_link=""
cleanup() { [ -n "$sysroot_link" ] && rm -rf "$sysroot_link"; }
trap cleanup EXIT
if [ -z "${PKG_CONFIG_PATH:-}" ] && [ -d "$root/build-sysroot" ]; then
    sysroot_link=$(mktemp -d /tmp/qw-sysroot.XXXXXX)
    ln -s "$root/build-sysroot/usr" "$sysroot_link/usr"
    export PKG_CONFIG_PATH="$sysroot_link/usr/lib/x86_64-linux-gnu/pkgconfig:$sysroot_link/usr/share/pkgconfig"
fi
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME=~ --remap-path-prefix=$root=."
cargo build --locked -j 2 "$@"
