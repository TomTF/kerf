#!/usr/bin/env bash
# Fetches FluidNC and builds it for this computer: target/fluidnc-host/fluidnc-host.
# Needs Linux or WSL with git, make and g++ 13. Source and objects stay in the Linux home folder,
# which is much faster in WSL than the Windows drive.
set -euo pipefail

TAG=v4.0.3
COMMIT=25ae119b1fcb691dcbe1e6f9cbb7fbf3e74fd04f

here=$(cd "$(dirname "$0")" && pwd)
work=${XDG_CACHE_HOME:-$HOME/.cache}/kerf-fluidnc-host/$TAG
out=$here/../../target/fluidnc-host

if [ ! -d "$work/src/.git" ]; then
    mkdir -p "$work"
    git clone -q --depth 1 -c advice.detachedHead=false -b "$TAG" https://github.com/bdring/FluidNC.git "$work/src"
fi
if [ "$(git -C "$work/src" rev-parse HEAD)" != "$COMMIT" ]; then
    echo "FluidNC $TAG is no longer the commit this test was written for ($COMMIT)" >&2
    exit 1
fi
if [ ! -f "$work/version.cpp" ]; then
    printf 'const char* grbl_version = "4.0";\nconst char* git_info = "%s";\nconst char* git_url = "";\n' "$TAG" >"$work/version.cpp"
fi
make -s -C "$here" -j"$(nproc)" SRC="$work/src" OUT="$work"
mkdir -p "$out"
cp "$work/fluidnc-host" "$out/fluidnc-host"
echo "built $(cd "$out" && pwd)/fluidnc-host"
