const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../public/app.js'), 'utf8');

const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('const esc ='), source.indexOf('const uid ='))
    + ';Object.assign(globalThis, { esc, jsArg, styleHashtags });', context);
const { esc, jsArg, styleHashtags } = context;

// Lo que hace el navegador con el valor de un atributo antes de usarlo.
const decode = html => html.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[name]));

test('a description with markup stays as literal text', () => {
    const attack = '<img src=x onerror=window.__x=1>';
    assert.equal(styleHashtags(attack), '&lt;img src=x onerror=window.__x=1&gt;');
    assert.equal(decode(esc(attack)), attack);
    assert.equal(esc(undefined), '');
});

test('hashtags keep their style and entities are not mistaken for hashtags', () => {
    const html = styleHashtags(`Taxi d'Ana #viaje & "caja" #ruta_2`);
    assert.deepEqual([...html.matchAll(/<span style="display:inline-block;[^"]*">([^<]*)<\/span>/g)].map(match => match[1]), ['#viaje', '#ruta_2']);
    assert.ok(html.startsWith('Taxi d&#39;Ana <span'));
    assert.ok(html.includes('&amp; &quot;caja&quot;'));
    assert.ok(!styleHashtags("D'Onofrio").includes('<span'));
    assert.ok(!/<(?!\/?span)/.test(styleHashtags('#a<b>#c')));
});

test('inline handler arguments cannot leave their string', () => {
    for (const value of ['mov1', "');window.__x=1;//", '");window.__x=1;//', '\\', '</button><img src=x>', '&#39;);window.__x=1;//', "D'Onofrio\n2"]) {
        const attribute = jsArg(value);
        assert.ok(!/["<>]/.test(attribute));
        const run = vm.createContext({ got: null, save(v) { run.got = v; } });
        vm.runInContext(`save(${decode(attribute)})`, run);
        assert.equal(run.got, value);
        assert.equal(run.__x, undefined);
    }
});
