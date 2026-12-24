const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = f => fs.readFileSync(`public/${f}`, 'utf8');
const files = fs.readdirSync('public').filter(f => /\.(js|html)$/.test(f) && f !== 'sw.js');

// Si falla, ejecuta: node scripts/build-icons.cjs
test('every icon the app names is in the reduced icon font', () => {
    const have = new Set(read('fonts/iconos.txt').trim().split('\n')), missing = [];
    for (const f of files) {
        const code = read(f);
        const names = [...code.matchAll(/material-symbols-outlined[^<>]*>\s*([a-z][a-z0-9_]+)\s*</g), ...code.matchAll(/\b(?:symbolIcon|icon|sym)\(['"]([a-z][a-z0-9_]+)['"]\)/g)].map(m => m[1]);
        const choices = [...code.matchAll(/material-symbols-outlined[^<>]*>\$\{([^}]*)\}/g)].flatMap(m => [...m[1].matchAll(/['"]([a-z][a-z0-9_]+)['"]/g)].map(x => x[1])).filter(n => n !== 'ok');
        for (const n of [...names, ...choices]) if (!have.has(n)) missing.push(`${f}: ${n}`);
    }
    assert.deepEqual(missing, []);
});
test('the app shell is stored whole and nothing is asked from Google Fonts', () => {
    const html = read('index.html'), sw = read('sw.js');
    assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)/);
    for (const [, url] of html.matchAll(/(?:href|src)="((?!http)[^"]+\.(?:css|js|woff2)(?:\?v=\d+)?)"/g)) assert.ok(sw.includes(`'./${url}'`), url);
    assert.ok(read('styles.css').includes(html.match(/fonts\/iconos\.woff2\?v=\d+/)[0]));
});
test('the loading screen comes before the stylesheets and hides the page', () => {
    const html = read('index.html');
    assert.match(html, /<html lang="es" class="sp">/);
    assert.ok(html.indexOf('id="splash"') < html.indexOf('rel="stylesheet"'));
});
