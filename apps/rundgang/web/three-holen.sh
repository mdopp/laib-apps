#!/usr/bin/env sh
# Builds web/three.min.js, the part of three.js the page uses, from the npm
# package at a pinned version (nothing is loaded from elsewhere at run time).
# Run it by hand when three.js moves; commit the result. Needs node/npm.
set -eu
THREE=0.187.0
ESBUILD=0.25.12
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(cd "$tmp" && npm init -y >/dev/null && npm install --silent --no-audit --no-fund "three@$THREE" "esbuild@$ESBUILD")
cat >"$tmp/eingang.js" <<'JS'
export { Scene, PerspectiveCamera, WebGLRenderer, Color, HemisphereLight, DirectionalLight, Group, Mesh,
  BoxGeometry, ShapeGeometry, ExtrudeGeometry, Shape, MeshLambertMaterial, MeshBasicMaterial, Sprite, SpriteMaterial,
  CanvasTexture, DoubleSide, SRGBColorSpace, NeutralToneMapping, Vector2, EdgesGeometry, LineSegments,
  LineBasicMaterial, Raycaster, Vector3, CylinderGeometry, SphereGeometry, TorusGeometry, PlaneGeometry, TextureLoader,
  AdditiveBlending, Matrix4, MeshStandardMaterial, BufferGeometry, Float32BufferAttribute, Plane, FrontSide, BackSide } from 'three';
export { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
JS
"$tmp/node_modules/.bin/esbuild" "$tmp/eingang.js" --bundle --format=esm --minify --legal-comments=inline \
  --banner:js="/* three.js $THREE (MIT, three.js authors), the parts rundgang uses, made by web/three-holen.sh */" \
  --outfile=three.min.js
ls -l three.min.js
