// Arma public/fonts/iconos.woff2: solo los iconos de Material Symbols que usa la app
// (la fuente completa pesa 4 MB y frenaba el arranque). Ejecútalo al usar un icono nuevo:
//   node scripts/build-icons.cjs
// Se incluye toda palabra del código que sea el nombre de un icono: sobra alguno, no falta ninguno.
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../public');
const NAMES = 'https://raw.githubusercontent.com/google/material-design-icons/master/variablefont/MaterialSymbolsOutlined%5BFILL%2CGRAD%2Copsz%2Cwght%5D.codepoints';
const get = async (url, headers) => { const r = await fetch(url, { headers }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r; };

(async () => {
    const valid = new Set((await (await get(NAMES)).text()).split('\n').map(l => l.split(' ')[0]).filter(Boolean));
    const code = fs.readdirSync(dir).filter(f => /\.(js|html)$/.test(f)).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    // Entre comillas o como texto de una etiqueta: «add», >search<.
    const used = [...new Set([...code.matchAll(/(?<=['"`>]\s*)[a-z][a-z0-9_]+(?=\s*['"`<$])/g)].map(m => m[0]))].filter(n => valid.has(n)).sort();
    const css = await (await get(`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,300..600,0..1,0&icon_names=${used.join(',')}`,
        { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' })).text();
    const file = Buffer.from(await (await get(css.match(/https:\/\/fonts\.gstatic\.com[^)]+/)[0])).arrayBuffer());
    fs.writeFileSync(path.join(dir, 'fonts/iconos.woff2'), file);
    fs.writeFileSync(path.join(dir, 'fonts/iconos.txt'), used.join('\n') + '\n');
    console.log(`${used.length} iconos, ${Math.round(file.length / 1024)} KB`);
})();
