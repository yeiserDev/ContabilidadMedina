// Genera las imágenes de arranque de iOS (public/splash/) y las etiquetas <link>
// que van en public/index.html. Son el primer cuadro de la pantalla de carga
// (#splash): mismo degradado y misma M con la barra baja, para que el paso de
// una a otra no se note. Uso: node scripts/build-splash.cjs
const fs = require('node:fs');
const sharp = require('sharp');

const SCREENS = [[375, 667, 2], [375, 812, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3],
    [414, 896, 2], [414, 896, 3], [420, 912, 3], [428, 926, 3], [430, 932, 3], [440, 956, 3]];
const MARK = 112; // ancho en px de .sp-mark

(async () => {
    fs.mkdirSync('public/splash', { recursive: true });
    const links = [];
    for (const [w, h, dpr] of SCREENS) {
        const W = w * dpr, H = h * dpr, k = MARK * dpr / 596;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1B5FB4"/><stop offset="1" stop-color="#0A2A5E"/></linearGradient>
<linearGradient id="o" gradientUnits="userSpaceOnUse" x1="0" y1="582" x2="0" y2="1102"><stop offset="0" stop-color="#FF8A3D"/><stop offset="1" stop-color="#F2590C"/></linearGradient>
<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/><rect x="668" y="222" width="172" height="600" rx="86"/></mask></defs>
<rect width="${W}" height="${H}" fill="url(#b)"/>
<g transform="translate(${W / 2} ${H / 2}) scale(${k}) translate(-512 -512)">
<path mask="url(#m)" d="M270 716V436L474 612 700 406" fill="none" stroke="#fff" stroke-width="112" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="698" y="582" width="112" height="190" rx="56" fill="url(#o)"/></g></svg>`;
        const file = `${W}x${H}.png`;
        await sharp(Buffer.from(svg)).flatten({ background: '#113C7B' }).png({ compressionLevel: 9 }).toFile(`public/splash/${file}`);
        links.push(`    <link rel="apple-touch-startup-image" href="splash/${file}" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)">`);
    }
    console.log(links.join('\n'));
})();
