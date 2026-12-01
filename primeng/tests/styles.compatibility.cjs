const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const sass = require('sass');
const postcss = require('postcss');

const assets = path.resolve(__dirname, '../assets');
const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'legacy-styles.json'), 'utf8'));
const compile = source => sass.compileString(source, {
    loadPaths: [assets], style: 'expanded', logger: sass.Logger.silent,
}).css;

for (const fixture of baseline.fixtures) {
    for (const theme of ['', ', null', ', ""', ', ()']) {
        const css = compile(`@use "sass:map"; @use "styles" as ui;
            @include ui.init(${fixture.colors}${theme});
            .api-contract {
                light: map.get(ui.create-theme(${fixture.colors}), "blue-500");
                dark: map.get(ui.create-theme(${fixture.colors}, true, 5%), "blue-500");
                joined: ui.unique-list-join((a,b), (b,c));
            }`);
        assert.equal(crypto.createHash('sha256').update(css).digest('hex'), fixture.sha256,
            `Legacy CSS changed: ${fixture.name}. Review the diff; do not blindly regenerate the baseline.`);
    }
    console.log(`PASS: legacy ${fixture.name} CSS and Sass APIs are byte-for-byte unchanged with omitted/null/empty settings`);
}

function declarations(root, selector) {
    const result = new Map();
    root.walkRules(selector, rule => rule.nodes.filter(node => node.type === 'decl').forEach(decl => result.set(decl.prop, decl.value)));
    return result;
}

function geometry(root) {
    const result = [];
    root.walkDecls(decl => {
        if (decl.prop.startsWith('--') || ['color', 'background', 'background-color', 'box-shadow', 'border-radius'].includes(decl.prop)) return;
        result.push(`${decl.parent.selector}|${decl.prop}|${decl.value}|${decl.important}`);
    });
    return result.sort();
}

function resolve(map, property, visited = new Set()) {
    assert(!visited.has(property), `Circular token: ${property}`);
    assert(map.has(property), `Missing token: ${property}`);
    const value = map.get(property);
    return value.replace(/var\((--[\w-]+)\)/g, (_, reference) => resolve(map, reference, new Set([...visited, property])));
}

function luminance(value) {
    let channels;
    if (/^#[\da-f]{6}$/i.test(value)) channels = value.slice(1).match(/../g).map(channel => parseInt(channel, 16));
    else {
        assert.match(value, /^rgb\([\d.,\s]+\)$/);
        channels = value.slice(4, -1).split(',').map(Number);
    }
    const rgb = channels.map(channel => channel / 255)
        .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
}

function contrast(a, b) {
    const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (values[0] + .05) / (values[1] + .05);
}

function effectiveTokens(root) {
    const light = new Map([
        ...declarations(root, 'html:root'), ...declarations(root, 'html.dorbit'),
        ...declarations(root, 'html.dorbit:root'),
    ]);
    const dark = new Map([
        ...light,
        ...declarations(root, 'html[theme=dark]:root'), ...declarations(root, 'html[theme="dark"]:root'),
        ...declarations(root, 'html.dorbit[theme=dark]:root'), ...declarations(root, 'html.dorbit[theme="dark"]:root'),
    ]);
    return { light, dark };
}

function tokenHash(tokens) {
    return crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries([...tokens].sort(([a], [b]) => a.localeCompare(b))))).digest('hex');
}

for (const fixture of JSON.parse(fs.readFileSync(path.join(__dirname, 'configured-tokens.json'), 'utf8'))) {
    // Keep the historical configuration explicit so palette edits cannot hide generator regressions.
    const root = postcss.parse(compile(`@use "sass:map"; @use "styles" as ui; @use "modern" as preset;
        $settings: map.deep-merge(preset.$settings, (buttons: ("info": (minimum-contrast: 4.5)), colors: (
            "primary": #6366d6, "success": #50a488, "danger": #d96372,
            "warning": #e57716, "info": #3699bc, "help": #9164c8,
        )));
        @include ui.init(${fixture.colors}, $settings);`));
    const tokens = effectiveTokens(root);
    assert.equal(tokenHash(tokens.light), fixture.light, 'Configured light tokens must retain the approved appearance');
    assert.equal(tokenHash(tokens.dark), fixture.dark, 'Configured dark tokens must retain the approved appearance');
}
console.log('PASS: historical palette configuration retains all effective tokens from before the data-only preset refactor');

const customized = postcss.parse(compile(`
    @use "sass:map"; @use "styles" as ui; @use "modern" as preset;
    $settings: map.deep-merge(preset.$settings, (
        colors: ("primary": #6457c6),
        sizes: ("dorbit-radius-control": .8rem, "p-form-field-padding-y": .6rem, "p-button-lg-padding-y": 1rem),
        tokens: (light: ("p-card-shadow": "none")),
    ));
    @include ui.init(("brand": #123456), $settings: $settings);
`));
const customizedTokens = effectiveTokens(customized);
assert.equal(customizedTokens.light.get('--primary-500'), '#6457c6');
assert.equal(customizedTokens.light.get('--brand'), '#123456');
assert.equal(customizedTokens.light.get('--dorbit-radius-control'), '0.8rem');
assert.equal(customizedTokens.light.get('--p-form-field-padding-y'), '0.6rem');
assert.equal(customizedTokens.light.get('--p-button-lg-padding-y'), '1rem');
assert.equal(customizedTokens.light.get('--p-card-shadow'), 'none');
assert.equal(customizedTokens.dark.get('--dorbit-radius-control'), '0.8rem');
assert.doesNotMatch(fs.readFileSync(path.join(assets, 'modern.scss'), 'utf8'), /@(?:function|mixin|include|if|each|for)\b/, 'Presets must contain data only');
assert.doesNotMatch(fs.readFileSync(path.join(assets, 'customize.scss'), 'utf8'), /modern|\$theme\b/, 'Shared control customization must not recognize theme names');
assert.throws(() => compile('@use "styles" as ui; @include ui.init((), modern);'), /settings map/);
console.log('PASS: merged colors, sizes and tokens are configurable; presets and controls contain no theme-name logic');

async function checkConfiguredTheme() {
    const { default: aura } = await import('@primeuix/themes/aura');
    const vendorTokens = new Set();
    const kebab = name => name.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    function collect(value, parts) {
        if (typeof value !== 'object' || value === null) {
            vendorTokens.add('--p-' + parts.map(kebab).join('-'));
            return;
        }
        for (const [key, child] of Object.entries(value)) {
            collect(child, ['root', 'colorScheme', 'light', 'dark'].includes(key) ? parts : [...parts, key]);
        }
    }
    collect(aura.semantic, []);
    collect(aura.primitive, []);
    for (const [name, theme] of Object.entries(aura.components)) collect(theme, [name]);

    for (const colors of ['()', '("primary": #517ad8)', '("primary": #facc15, "green": #a3e635)']) {
        const modernCss = compile(`@use "styles" as ui; @use "modern" as preset; @include ui.init(${colors}, $settings: preset.$settings);`);
        assert.equal(modernCss, compile(`@use "styles" as ui; @use "modern" as preset; @include ui.init(${colors}, preset.$settings);`), 'Named/positional settings arguments must agree');
        const root = postcss.parse(modernCss);
        const legacy = postcss.parse(compile(`@use "styles" as ui; @include ui.init(${colors});`));
        assert.deepEqual(geometry(root), geometry(legacy), 'Modern theme must retain existing geometry and interaction rules');
        const lightTokens = new Map();
        root.walkRules(rule => {
            if (!['html:root', 'html.dorbit', 'html.dorbit:root'].includes(rule.selector)) return;
            for (const decl of rule.nodes.filter(node => node.type === 'decl' && node.prop.startsWith('--'))) {
                assert(!decl.important, 'Theme tokens must not add !important');
                assert(!lightTokens.has(decl.prop), `Duplicate light-theme variable: ${decl.prop}`);
                lightTokens.set(decl.prop, decl.value);
            }
        });
        const modernTokens = declarations(root, 'html.dorbit:root');
        const darkTokens = new Set();
        root.walkRules(rule => {
            if (!/^html(?:\.dorbit)?\[theme=(?:"dark"|dark)\]:root$/.test(rule.selector)) return;
            for (const decl of rule.nodes.filter(node => node.type === 'decl' && node.prop.startsWith('--'))) {
                assert(!darkTokens.has(decl.prop), `Duplicate dark-theme variable: ${decl.prop}`);
                darkTokens.add(decl.prop);
            }
        });
        for (const [property] of modernTokens) {
            if (property.startsWith('--p-')) {
                // Dorbit exposes intermediate surface shades beyond PrimeNG's standard steps.
                assert(vendorTokens.has(property) || /^--p-surface-\d+$/.test(property), `Unknown PrimeNG token: ${property}`);
            }
        }
        for (const selector of ['html.dorbit:root', 'html.dorbit[theme=dark]:root']) {
            const light = lightTokens;
            // Sass may preserve or omit quotes around this attribute value.
            const dark = new Map([
                ...declarations(root, 'html[theme=dark]:root'), ...declarations(root, 'html[theme="dark"]:root'),
                ...declarations(root, 'html.dorbit[theme=dark]:root'), ...declarations(root, 'html.dorbit[theme="dark"]:root'),
            ]);
            assert(dark.has('--surface-0') && dark.get('--surface-0') !== light.get('--surface-0'), 'Dark scheme must be emitted separately');
            const tokens = selector.includes('[theme') ? new Map([...light, ...dark]) : light;
            for (const [name, value] of modernTokens) {
                if (!value.includes('var(--app-radius,')) resolve(tokens, name);
            }
            for (const severity of ['primary', 'success', 'danger', 'warn', 'info', 'help']) {
                const normal = luminance(resolve(tokens, `--p-button-${severity}-background`));
                const hover = luminance(resolve(tokens, `--p-button-${severity}-hover-background`));
                const active = luminance(resolve(tokens, `--p-button-${severity}-active-background`));
                assert(selector.includes('[theme') ? normal < hover && hover < active : normal > hover && hover > active,
                    `${severity}: normal/hover/pressed backgrounds must remain distinct and ordered`);
                for (const state of ['', 'hover-', 'active-']) {
                    const prefix = `--p-button-${severity}-${state}`;
                    let minimum = 4.5;
                    if (!selector.includes('[theme') && severity === 'warn') minimum = 3;
                    if (!selector.includes('[theme') && severity === 'success') minimum = 3.5;
                    if (!selector.includes('[theme') && severity === 'info') minimum = 3;
                    assert(contrast(resolve(tokens, prefix + 'background'), resolve(tokens, prefix + 'color')) >= minimum,
                        `${selector}: ${prefix} has insufficient text contrast`);
                    if (!selector.includes('[theme')) {
                        assert.equal(resolve(tokens, prefix + 'color'), '#ffffff', `${prefix}: filled labels/icons must stay white across states`);
                    }
                }
            }
            assert(contrast(resolve(tokens, '--p-text-color'), resolve(tokens, '--p-content-background')) >= 7);
            assert(contrast(resolve(tokens, '--p-text-muted-color'), resolve(tokens, '--p-content-background')) >= 4.5);
            for (const severity of ['success', 'error', 'warn', 'info']) {
                assert(contrast(resolve(tokens, `--p-message-${severity}-color`), resolve(tokens, `--p-message-${severity}-background`)) >= 4.5,
                    `${selector}: ${severity} message text has insufficient contrast`);
            }
        }
    }
    const customRoot = postcss.parse(compile('@use "styles" as ui; @use "modern" as preset; @include ui.init(("primary": #517ad8, "success": #268047), preset.$settings);'));
    const custom = new Map([...declarations(customRoot, 'html:root'), ...declarations(customRoot, 'html.dorbit:root')]);
    assert.equal(custom.get('--primary-500'), '#517ad8');
    assert.equal(custom.get('--success-500'), '#268047');
    assert.equal(custom.get('--p-button-warn-background'), '#e57716', 'Default warning must retain its bright orange rather than being darkened to brown');
    const defaults = declarations(postcss.parse(compile('@use "styles" as ui; @use "modern" as preset; @include ui.init((), preset.$settings);')), 'html.dorbit:root');
    const successLuminance = luminance(defaults.get('--p-button-success-background'));
    assert.equal(custom.get('--info-500'), '#38a8eb', 'Default info must keep its sky-blue hue');
    const infoLuminance = luminance(defaults.get('--p-button-info-background'));
    assert(infoLuminance >= .28 && infoLuminance <= .30, 'Default info must remain visibly lighter than the previous cyan');
    assert(successLuminance >= .23 && successLuminance <= .28, 'Default success must stay between the previous dark and light greens');
    console.log('PASS: modern light/dark tokens, custom colors, contrast, vendor token names and geometry boundaries');
}

checkConfiguredTheme().catch(error => { console.error(error); process.exitCode = 1; });
