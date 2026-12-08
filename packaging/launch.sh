#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export WEBKIT_DISABLE_DMABUF_RENDERER=1
exec "$root/target/debug/quota-pulse" "$@"
