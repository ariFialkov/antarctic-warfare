#!/usr/bin/env bash
# Collects everything the game needs to run into ./build, ready to upload to any static host.
# The game is plain HTML, CSS and JavaScript modules, so there is nothing to compile.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf build
mkdir build
cp -R index.html manifest.json sw.js css js vendor fonts img icons weapons-catalog build/
touch build/.nojekyll
echo "Built $(find build -type f | wc -l | tr -d ' ') files into $(pwd)/build"
