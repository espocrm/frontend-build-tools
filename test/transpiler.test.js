const {describe, test, beforeEach, afterEach} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {useFixture, read} = require('./helpers');
const {Transpiler} = require('../entry');

const OUT = 'client/lib/transpiled/src';

describe('Transpiler', () => {
    let fixture;

    beforeEach(() => fixture = useFixture());
    afterEach(() => fixture.cleanup());

    test('transpiles ES modules and copies the rest', () => {
        const result = new Transpiler({}).process();

        assert.deepEqual(result.transpiled.sort(), [
            'client/src/helpers/format.ts',
            'client/src/views/base.js',
            'client/src/views/list-item.js',
            'client/src/views/list.js',
            'client/src/views/record/detail.js',
            'client/src/views/uses-lib.js',
        ]);

        assert.deepEqual(result.copied.sort(), [
            'client/src/loader.js',
            'client/src/views/legacy.js',
        ]);
    });

    test('outputs named AMD modules', () => {
        new Transpiler({}).process();

        const list = read(`${OUT}/views/list.js`);

        assert.match(
            list,
            /^define\("views\/list", \["exports", "views\/base", "\.\/list-item", "helpers\/format"\], function/
        );

        assert.match(read(`${OUT}/views/record/detail.js`), /^define\("views\/record\/detail", \["exports", "\.\.\/list"\]/);
    });

    test('strips TypeScript types and type-only imports', () => {
        new Transpiler({}).process();

        const format = read(`${OUT}/helpers/format.js`);

        assert.match(format, /^define\("helpers\/format", \["exports"\], function/);
        assert.doesNotMatch(format, /: number|: string|Options|"types"/);
        assert.match(format, /function format\(value, options\)/);
    });

    test('compiles decorators', () => {
        new Transpiler({}).process();

        const list = read(`${OUT}/views/list.js`);

        assert.doesNotMatch(list, /@observe/);
        assert.match(list, /_applyDecs\(this, \[\], \[\[observe, 2, "render"\]\]/);
    });

    test('keeps syntax supported by the browser targets', () => {
        new Transpiler({}).process();

        const list = read(`${OUT}/views/list.js`);

        assert.match(list, /this\.data\?\.count \?\? 0/);
        assert.match(list, /class List extends/);
        assert.match(list, /^ {4}itemClass = /m);
    });

    test('skips .d.ts files', () => {
        const result = new Transpiler({}).process();

        const all = [...result.transpiled, ...result.copied];

        assert.ok(!all.some(file => file.includes('types')));
        assert.ok(!fs.existsSync(`${OUT}/views/types.js`));
        assert.ok(!fs.existsSync(`${OUT}/views/types.d.ts`));
    });

    test('copies legacy AMD and non-module files unchanged', () => {
        new Transpiler({}).process();

        assert.equal(read(`${OUT}/views/legacy.js`), read('client/src/views/legacy.js'));
        assert.equal(read(`${OUT}/loader.js`), read('client/src/loader.js'));
    });

    test('prefixes module IDs with the module name', () => {
        const result = new Transpiler({path: 'client/modules/crm', mod: 'crm'}).process();

        assert.deepEqual(result.transpiled, ['client/modules/crm/src/views/record.js']);

        const record = read('client/lib/transpiled/modules/crm/src/views/record.js');

        assert.match(record, /^define\("modules\/crm\/views\/record", \["exports", "views\/list"\]/);
    });

    test('processes a single file', () => {
        const result = new Transpiler({file: 'client/src/views/base.js'}).process();

        assert.deepEqual(result, {transpiled: ['client/src/views/base.js'], copied: []});
        assert.ok(fs.existsSync(`${OUT}/views/base.js`));
        assert.ok(!fs.existsSync(`${OUT}/views/list.js`));
    });

    test('ignores a single file outside the source dir', () => {
        const result = new Transpiler({file: 'client/other/x.js'}).process();

        assert.deepEqual(result, {transpiled: [], copied: []});
        assert.ok(!fs.existsSync('client/lib'));
    });

    test('writes to a custom destination dir', () => {
        new Transpiler({destDir: 'build/out'}).process();

        assert.match(read('build/out/src/views/base.js'), /^define\("views\/base"/);
    });

    test('appends a source map URL', () => {
        new Transpiler({}).process();

        assert.match(read(`${OUT}/views/list.js`), /\n\/\/# sourceMappingURL=list\.js\.map ;$/);
        assert.ok(fs.existsSync(`${OUT}/views/list.js.map`));
    });

    test('writes a valid source map pointing to the source file', () => {
        new Transpiler({}).process();

        const map = JSON.parse(read(`${OUT}/views/list.js.map`));

        assert.equal(map.version, 3);
        assert.ok(map.mappings.length > 0);
        assert.equal(map.sources.length, 1);
        assert.equal(path.posix.join(`${OUT}/views`, map.sources[0]), 'client/src/views/list.js');
    });

    test('transpiles a file starting with an export', () => {
        fs.writeFileSync('client/src/views/first-line.js', 'export default class FirstLine {}\n');

        const result = new Transpiler({file: 'client/src/views/first-line.js'}).process();

        assert.deepEqual(result.transpiled, ['client/src/views/first-line.js']);
        assert.match(read(`${OUT}/views/first-line.js`), /^define\("views\/first-line"/);
    });

    test('copies a legacy file starting with define', () => {
        const contents = 'define(\'views/first-define\', [], function () {});\nexport default 1;\n';

        fs.writeFileSync('client/src/views/first-define.js', contents);

        const result = new Transpiler({file: 'client/src/views/first-define.js'}).process();

        assert.deepEqual(result.copied, ['client/src/views/first-define.js']);
        assert.equal(read(`${OUT}/views/first-define.js`), contents);
    });
});

describe('Transpiler, TypeScript class fields', () => {
    let fixture;

    beforeEach(() => fixture = useFixture());
    afterEach(() => fixture.cleanup());

    /**
     * @param {string} name
     * @param {string} contents
     * @return {string} Transpiled contents.
     */
    function transpile(name, contents) {
        fs.writeFileSync(`client/src/views/${name}`, '/** Test. */\n' + contents);

        new Transpiler({file: `client/src/views/${name}`}).process();

        return read(`${OUT}/views/${name.replace(/\.ts$/, '.js')}`);
    }

    /**
     * Runs transpiled AMD modules.
     *
     * @param {string[]} names Module names, dependencies first.
     * @return {Object.<string, {default: *}>}
     */
    function runAmd(names) {
        const modules = {};

        const define = (name, deps, factory) => {
            const exports = {};

            factory(exports, ...deps.slice(1).map(dep => modules[dep]));

            modules[name] = exports;
        };

        for (const name of names) {
            vm.runInNewContext(read(`${OUT}/${name}.js`), {define});
        }

        return modules;
    }

    test('removes uninitialized fields, as Babel 7 did', () => {
        const out = transpile('typed.ts', [
            'export default class Typed {',
            '    options: Record<string, any>;',
            '    model!: object;',
            '    declare collection: object;',
            '    static defs: string[];',
            '    count: number = 0;',
            '    label = \'typed\';',
            '    #secret: string;',
            '}',
        ].join('\n'));

        assert.doesNotMatch(out, /^ +(static )?(options|model|collection|defs);/m);
        assert.match(out, /^ +count = 0;/m);
        assert.match(out, /^ +label = 'typed';/m);
        assert.match(out, /^ +#secret;/m);
    });

    test('keeps uninitialized fields in JavaScript files', () => {
        const out = transpile('untyped.js', 'export default class Untyped {\n    options;\n}\n');

        assert.match(out, /^ +options;/m);
    });

    test('does not reset a property set by the parent constructor', () => {
        // Like Bullbone's View.
        transpile('parent.js', [
            'export default class Parent {',
            '    constructor(options) {',
            '        this.options = options;',
            '    }',
            '}',
        ].join('\n'));

        transpile('child.ts', [
            'import Parent from \'views/parent\';',
            '',
            'export default class Child extends Parent {',
            '    options: Record<string, any>;',
            '',
            '    constructor(options: Record<string, any> = {}) {',
            '        super(options);',
            '    }',
            '}',
        ].join('\n'));

        const modules = runAmd(['views/parent', 'views/child']);
        const options = {a: 1};

        const child = new modules['views/child'].default(options);

        assert.equal(child.options, options);
    });
});
