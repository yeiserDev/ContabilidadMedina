// Genera las imágenes de arranque de iOS (public/splash/): son el primer cuadro de #splash
// (public/index.html), fotografiado, para que el paso de una a otra no se note.
// Necesita Playwright (no es dependencia del proyecto): npx -p playwright node scripts/build-splash.cjs
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const sharp = require('sharp');

const dir = path.join(__dirname, '../public');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const first = html.slice(0, html.indexOf('<!-- Color de la barra de estado')).replace(/<link[^>]*>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');

(async () => {
    const browser = await chromium.launch();
    await Promise.all(fs.readdirSync(path.join(dir, 'splash')).map(async file => {
        const [w, h] = file.match(/\d+/g).map(Number);
        const dpr = w === 750 || w === 828 ? 2 : 3;
        const page = await browser.newPage({ viewport: { width: w / dpr, height: h / dpr }, deviceScaleFactor: dpr });
        await page.setContent(first);
        await page.evaluate(() => document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0; }));
        const { data, info } = await sharp(await page.screenshot()).removeAlpha().png({ compressionLevel: 9, effort: 10 }).toBuffer({ resolveWithObject: true });
        if (info.width !== w || info.height !== h) throw new Error(file);
        fs.writeFileSync(path.join(dir, 'splash', file), data);
        console.log(file, `${Math.round(data.length / 1024)} KB`);
        await page.close();
    }));
    await browser.close();
})();
