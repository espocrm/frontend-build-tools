const {describe, test, beforeEach, afterEach} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const {useFixture, silenceConsole} = require('./helpers');
const {Transpiler, Bundler: BundlerGeneral} = require('../entry');
const Bundler = require('../bundler/bundler');

const LOOKUP = ['src/**/*.js', 'src/**/*.ts'];
const MOMENT_LIB = {amdId: 'moment', bundle: false};

/**
 * @param {string[]} list
 * @param {string} before
 * @param {string} after
 */
function assertOrder(list, before, after) {
    assert.ok(list.includes(before), `${before} is missing`);
    assert.ok(list.includes(after), `${after} is missing`);
    assert.ok(list.indexOf(before) < list.indexOf(after), `${before} expected before ${after}`);
}

/**
 * @param {string} contents
 * @return {string[]}
 */
function definedModules(contents) {
    return [...contents.matchAll(/^define\("([^"]+)"/gm)].map(m => m[1]);
}

describe('Bundler', () => {
    let fixture;

    beforeEach(t => {
        silenceConsole(t);
        fixture = useFixture();

        // The bundler reads transpiled files.
        new Transpiler({}).process();
        new Transpiler({path: 'client/modules/crm', mod: 'crm'}).process();
    });

    afterEach(() => fixture.cleanup());

    test('puts standalone files first and dependencies before dependents', () => {
        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: LOOKUP,
            libs: [MOMENT_LIB],
        });

        assert.equal(result.files[0], 'client/src/loader.js');

        assertOrder(result.modules, 'views/base', 'views/list');
        assertOrder(result.modules, 'views/list-item', 'views/list');
        assertOrder(result.modules, 'helpers/format', 'views/list');
        assertOrder(result.modules, 'views/base', 'views/legacy');
        assertOrder(result.modules, 'views/list', 'views/record/detail');
    });

    test('pulls in dependencies found by lookup patterns', () => {
        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: ['src/views/record/detail.js'],
            lookupPatterns: LOOKUP,
            libs: [],
        });

        // './list-item' and '../list' are resolved relative to the importing module.
        assert.deepEqual([...result.modules].sort(), [
            'helpers/format',
            'views/base',
            'views/list',
            'views/list-item',
            'views/record/detail',
        ]);

        assert.equal(result.modules.at(-1), 'views/record/detail');
    });

    test('bundles transpiled contents without source map URLs', () => {
        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: ['src/views/list.js'],
            lookupPatterns: LOOKUP,
            libs: [],
        });

        assert.deepEqual(definedModules(result.contents), result.modules);
        assert.doesNotMatch(result.contents, /sourceMappingURL/);

        // TypeScript files are taken from the transpiled output.
        assert.ok(definedModules(result.contents).includes('helpers/format'));
        assert.doesNotMatch(result.contents, /: number/);
    });

    test('leaves out modules depending on non-bundled libs', () => {
        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: LOOKUP,
            libs: [MOMENT_LIB],
        });

        assert.ok(!result.modules.includes('views/uses-lib'));
        assert.deepEqual(result.notBundledModules, ['views/uses-lib']);
        assert.ok(result.dependencyModules.includes('moment'));
    });

    test('throws for a dependency that cannot be found', () => {
        assert.throws(
            () => new Bundler({}).bundle({
                name: 'main',
                patterns: ['src/views/uses-lib.js'],
                libs: [],
            }),
            /Can't obtain moment/
        );
    });

    test('ignores files and .d.ts files', () => {
        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: LOOKUP,
            ignoreFiles: ['src/views/uses-lib.js', 'src/loader.js'],
            libs: [],
        });

        assert.ok(!result.files.includes('client/src/views/uses-lib.js'));
        assert.ok(!result.files.includes('client/src/loader.js'));
        assert.ok(!result.files.some(file => file.endsWith('.d.ts')));
    });

    test('resolves module paths', () => {
        const result = new Bundler({crm: 'modules/crm'}).bundle({
            name: 'crm',
            patterns: ['modules/crm/src/**/*.js'],
            lookupPatterns: [...LOOKUP, 'modules/crm/src/**/*.js'],
            libs: [],
        });

        assert.equal(result.modules.at(-1), 'modules/crm/views/record');
        assert.equal(result.files.at(-1), 'client/modules/crm/src/views/record.js');
        assertOrder(result.modules, 'views/list', 'modules/crm/views/record');
        assert.match(result.contents, /^define\("modules\/crm\/views\/record"/m);
    });

    test('resolves a relative import up to the root', () => {
        fs.writeFileSync(
            'client/src/views/root-relative.js',
            '/** Test. */\nimport format from \'../helpers/format\';\n\nexport default format;\n'
        );

        new Transpiler({file: 'client/src/views/root-relative.js'}).process();

        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: ['src/views/root-relative.js'],
            lookupPatterns: LOOKUP,
            libs: [],
        });

        assert.deepEqual(result.modules, ['helpers/format', 'views/root-relative']);
    });

    test('resolves a relative import from a root module', () => {
        fs.writeFileSync(
            'client/src/root.js',
            '/** Test. */\nimport Base from \'./views/base\';\n\nexport default Base;\n'
        );

        new Transpiler({file: 'client/src/root.js'}).process();

        const result = new Bundler({}).bundle({
            name: 'main',
            patterns: ['src/root.js'],
            lookupPatterns: LOOKUP,
            libs: [],
        });

        assert.deepEqual(result.modules, ['views/base', 'root']);
    });
});

describe('BundlerGeneral', () => {
    let fixture;

    beforeEach(t => {
        silenceConsole(t);
        fixture = useFixture();

        new Transpiler({}).process();
        new Transpiler({path: 'client/modules/crm', mod: 'crm'}).process();
    });

    afterEach(() => fixture.cleanup());

    const config = () => ({
        modulePaths: {crm: 'modules/crm'},
        lookupPatterns: LOOKUP,
        order: ['main', 'list', 'crm'],
        chunks: {
            main: {
                patterns: ['src/views/base.js'],
            },
            list: {
                patterns: ['src/views/list.js'],
                requires: ['lib!moment'],
            },
            crm: {
                patterns: ['modules/crm/src/**/*.js'],
                lookupPatterns: ['modules/crm/src/**/*.js'],
                noDuplicates: true,
                mapDependencies: true,
            },
        },
    });

    test('splits modules into chunks without duplicating the main chunk', () => {
        const result = new BundlerGeneral(config(), [MOMENT_LIB]).bundle();

        assert.deepEqual(Object.keys(result), ['main', 'list', 'crm']);

        assert.deepEqual(definedModules(result.main), ['views/base']);
        assert.deepEqual(definedModules(result.list).sort(), ['helpers/format', 'views/list', 'views/list-item']);
        assert.deepEqual(definedModules(result.crm), ['modules/crm/views/record']);
    });

    test('registers chunk files and mapping in the main chunk', () => {
        const result = new BundlerGeneral(config(), [MOMENT_LIB]).bundle();

        assert.match(result.main, /Espo\.loader\.mapBundleFile\('list', 'client\/lib\/espo-list\.js'\);/);
        assert.match(result.main, /Espo\.loader\.mapBundleFile\('crm', 'client\/lib\/espo-crm\.js'\);/);

        const mapping = JSON.parse(result.main.match(/Espo\.loader\.addBundleMapping\((.+)\);$/)[1]);

        assert.deepEqual(mapping, {
            'views/list-item': 'list',
            'helpers/format': 'list',
            'views/list': 'list',
            'modules/crm/views/record': 'crm',
        });
    });

    test('maps required and dependency modules', () => {
        const result = new BundlerGeneral(config(), [MOMENT_LIB]).bundle();

        assert.match(result.main, /Espo\.loader\.mapBundleDependencies\('list', \["lib!moment"\]\);/);

        const crmDeps = JSON.parse(result.main.match(/mapBundleDependencies\('crm', (.+)\);/)[1]);

        assert.deepEqual(crmDeps.sort(), ['helpers/format', 'views/base', 'views/list', 'views/list-item']);
    });

    test('uses a custom file pattern', () => {
        const result = new BundlerGeneral(config(), [MOMENT_LIB], 'build/bundle-{*}.js').bundle();

        assert.match(result.main, /mapBundleFile\('crm', 'build\/bundle-crm\.js'\)/);
    });

    test('warns when a chunk depends on another non-main chunk', () => {
        new BundlerGeneral(config(), [MOMENT_LIB]).bundle();

        const warnings = console.warn.mock.calls.map(call => call.arguments[0]);

        assert.ok(warnings.some(it => it.includes(`Chunk 'crm' depends on chunk(s) 'list'.`)));
    });

    test('precompiles templates', () => {
        const result = new BundlerGeneral({
            lookupPatterns: LOOKUP,
            order: ['main', 'templates'],
            chunks: {
                main: {patterns: ['src/views/base.js']},
                templates: {templatePatterns: ['res/templates/record/*.tpl']},
            },
        }).bundle();

        assert.match(result.templates, /^\nEspo\.preCompiledTemplates = Espo\.preCompiledTemplates \|\| \{\};/);
        assert.match(result.templates, /'record\/detail': Handlebars\.template\(/);
        assert.match(result.templates, /'record\/list': Handlebars\.template\(/);
    });

    test('throws without chunks in order', () => {
        assert.throws(
            () => new BundlerGeneral({lookupPatterns: [], order: [], chunks: {}}),
            /No chunks specified in 'order' param/
        );
    });
});
