#!/bin/sh
# Compiles frontend/lib/native/ops.ts and runs its assertions (node, no extra packages).
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
(cd "$here/../../frontend" && npx tsc lib/native/ops.ts lib/native/shapeTween.ts lib/native/library.ts lib/native/colour.ts lib/native/names.ts lib/native/points.ts lib/native/props.ts lib/native/handles.ts lib/native/pieces.ts --outDir "$out" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/ops.test.js" "$out/test.js"
node "$out/test.js"
cp "$here/library.test.js" "$out/library.test.js"
node "$out/library.test.js"
cp "$here/colour.test.js" "$out/colour.test.js"
node "$out/colour.test.js"
cp "$here/names.test.js" "$out/names.test.js"
node "$out/names.test.js"
cp "$here/points.test.js" "$out/points.test.js"
node "$out/points.test.js"
cp "$here/pieces.test.js" "$out/pieces.test.js"
node "$out/pieces.test.js"
cp "$here/props.test.js" "$out/props.test.js"
node "$out/props.test.js"
cp "$here/handles.test.js" "$out/handles.test.js"
node "$out/handles.test.js"

# tweens made in the editor: the layer's keyframe helpers, and the player-side code that makes them play
(cd "$here/../../frontend" && npx tsc lib/symbolKeys.ts --outDir "$out" --module commonjs --target es2020 --skipLibCheck --moduleResolution node --jsx preserve --baseUrl . --paths null >/dev/null 2>&1 || true)
cp "$here/keys_tween.test.js" "$here/bridge_tween.test.js" "$out/"
[ -f "$out/lib/symbolKeys.js" ] && cp "$out/lib/symbolKeys.js" "$out/symbolKeys.js"
node "$out/keys_tween.test.js"
node "$here/bridge_tween.test.js"

# old per-feature edits converted into native timelines
(cd "$here/../../frontend" && npx tsc lib/native/legacy.ts --outDir "$out" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/legacy.test.js" "$out/legacy.test.js"
node "$out/legacy.test.js"

# the Pencil: sharp corners kept, few points (lib/drawing.ts fitCurve)
(cd "$here/../../frontend" && npx tsc lib/drawing.ts --outDir "$out/pencil" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/pencil.test.js" "$out/pencil/pencil.test.js"
node "$out/pencil/pencil.test.js"
cp "$here/smooth.test.js" "$out/pencil/smooth.test.js"
node "$out/pencil/smooth.test.js"
cp "$here/direct.test.js" "$out/pencil/direct.test.js"
node "$out/pencil/direct.test.js"

# the Colour Dropper: Illustrator's Eyedropper looks (lib/eyedropper.ts)
(cd "$here/../../frontend" && npx tsc lib/eyedropper.ts --outDir "$out/eyedropper" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/eyedropper.test.js" "$out/eyedropper/lib/eyedropper.test.js"
node "$out/eyedropper/lib/eyedropper.test.js"

# Object › Expand: lines as filled shapes covering exactly what they painted (lib/expand.ts)
(cd "$here/../../frontend" && npx tsc lib/expand.ts --outDir "$out/expand" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/expand.test.js" "$out/expand/expand.test.js"
node "$out/expand/expand.test.js"

# the renderer's browser bundle must match the sources
node "$here/build-native-bundle.js" --check

# Auto rig's names
(cd "$here/../../frontend" && npx tsc lib/rig.ts --outDir "$out/rig" --module commonjs --target es2020 --skipLibCheck --moduleResolution node --baseUrl . --paths null >/dev/null 2>&1 || true)
cp "$here/rig.test.js" "$out/rig/"
node "$out/rig/rig.test.js"

# Auto rig's Move up: a character's fixes (lib/native/fixes)
(cd "$here/../../frontend" && npx tsc lib/native/fixes.ts lib/native/names.ts --outDir "$out/fixes" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/fixes.test.js" "$out/fixes/"
node "$out/fixes/fixes.test.js"
