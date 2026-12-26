#!/usr/bin/env bash
# בונה עותק של האפליקציה לבדיקה האוטומטית (בלי אייקונים ובלי service worker).
# אותם צעדי בנייה כמו deploy.yml; ההבדל היחיד: ה-CSP מתיר גם את האמולטור המקומי.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/e2e"
rm -rf site && mkdir -p site
cat "$ROOT/part-a.js" "$ROOT/part-b.js" > bundle.js
cp "$ROOT/old-host-cutover.mjs" ./old-host-cutover.mjs
cp "$ROOT/totp-login.mjs" ./totp-login.mjs
npx esbuild ./bundle.js --bundle --minify --format=esm --outfile=site/app.js --log-level=warning
printf '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n' > tw-input.css
sed "s|content: *\[|content: [\"$ROOT/part-a.js\",\"$ROOT/part-b.js\",\"$ROOT/index.html\",|" "$ROOT/tailwind.config.js" > tailwind.config.cjs
npx tailwindcss -c tailwind.config.cjs -i tw-input.css -o site/tailwind.css --minify 2>/dev/null
cp "$ROOT/logo.png" "$ROOT/manifest.json" "$ROOT/icon.svg" site/
node - "$ROOT/index.html" site/index.html <<'NODE'
const fs = require('fs'), crypto = require('crypto');
const [src, out] = process.argv.slice(2);
let h = fs.readFileSync(src, 'utf8');
const m = [...h.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
if (m.length !== 1) { console.error('expected one inline module script'); process.exit(1); }
h = h.replaceAll('__INLINE_SCRIPT_HASH__', 'sha256-' + crypto.createHash('sha256').update(m[0][1]).digest('base64'));
// רק בעותק הבדיקה: האמולטור יושב על 127.0.0.1 בפורטים אחרים
if (!/connect-src /.test(h)) { console.error('no connect-src in CSP'); process.exit(1); }
h = h.replace('connect-src ', 'connect-src http://127.0.0.1:9099 http://127.0.0.1:8181 ws://127.0.0.1:8181 ');
fs.writeFileSync(out, h);
NODE
echo "built e2e/site ($(stat -c%s site/app.js) bytes)"
