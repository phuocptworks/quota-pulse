#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
dest=${1:?Truyền thư mục staging; không dùng thư mục cài desktop thật}
case "$dest" in "$HOME/.local"*|/usr*|/etc*|/) echo 'Chỉ staging ngoài desktop thật' >&2; exit 2;; esac
"$root/packaging/deb.sh"
mkdir -p "$dest"
cp -a "$root/target/package/root/." "$dest/"
