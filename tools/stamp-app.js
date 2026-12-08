'use strict';
// Recalcula el hash de app.js y lo escribe en index.html y service-worker.js.
// Uso: npm run stamp   (obligatorio tras editar app.js; tools/test_static_assets.js lo exige).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const hash = () => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'app.js'))).digest('hex').slice(0, 10);
function stamp() {
  const h = hash();
  for (const f of ['index.html', 'service-worker.js']) {
    const p = path.join(ROOT, f), s = fs.readFileSync(p, 'utf8');
    const n = s.replace(/\/app\.js\?v=[0-9a-f]+/g, '/app.js?v=' + h);
    if (n !== s) fs.writeFileSync(p, n);
  }
  return h;
}
if (require.main === module) console.log('app.js?v=' + stamp());
module.exports = { hash, stamp };
