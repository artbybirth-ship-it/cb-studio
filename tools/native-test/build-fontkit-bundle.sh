#!/bin/sh
# Builds frontend/public/vendor/fontkit.js (window.CBFontkit) used by Expand / Create Outlines (lib/textOutline.ts).
# Kept out of package.json so the Docker frontend (its own node_modules) and the CB server need no reinstall.
set -e
OUT="$(cd "$(dirname "$0")/../../frontend/public/vendor" && pwd)/fontkit.js"
TMP="$(mktemp -d)"
cd "$TMP"
npm init -y >/dev/null
npm install fontkit@2.0.4 esbuild@0.24 --no-audit --no-fund >/dev/null
printf 'import * as fk from "fontkit";\nwindow.CBFontkit = { create: fk.create };\n' > entry.js
npx esbuild entry.js --bundle --minify --format=iife --platform=browser --define:process.env.NODE_ENV='"production"' --outfile=fontkit.js
{ echo "/* fontkit 2.0.4 (MIT, https://github.com/foliojs/fontkit) bundled for Expand / Create Outlines: window.CBFontkit.create(bytes). Rebuild: tools/native-test/build-fontkit-bundle.sh */"; cat fontkit.js; } > "$OUT"
echo "wrote $OUT"
