const {describe, test, beforeEach, afterEach} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const {useFixture, read, silenceConsole} = require('./helpers');
const {TemplateBundler} = require('../entry');

/**
 * @param {string} contents
 * @return {{delimiter: string, items: Object.<string, string>}}
 */
function parse(contents) {
    const [delimiter, ...rest] = contents.split('\n');

    const items = {};

    rest.join('\n')
        .split('\n' + delimiter + '\n')
        .forEach(item => {
            const [path, ...lines] = item.split('\n');

            items[path] = lines.join('\n');
        });

    return {delimiter, items};
}

describe('TemplateBundler', () => {
    let fixture;

    beforeEach(t => {
        silenceConsole(t);
        fixture = useFixture();

        // The destination dir is expected to exist.
        fs.mkdirSync('client/lib');
    });

    afterEach(() => fixture.cleanup());

    test('bundles templates with paths relative to the client dir', () => {
        new TemplateBundler({}).process();

        const {items} = parse(read('client/lib/templates.tpl'));

        assert.deepEqual(Object.keys(items).sort(), [
            'res/templates/record/detail.tpl',
            'res/templates/record/list.tpl',
        ]);

        assert.equal(items['res/templates/record/detail.tpl'], read('client/res/templates/record/detail.tpl'));
        assert.equal(items['res/templates/record/list.tpl'], read('client/res/templates/record/list.tpl'));
    });

    test('bundles multiple dirs into a custom destination', () => {
        new TemplateBundler({
            dirs: ['client/res/templates', 'client/modules/crm/res/templates'],
            dest: 'client/lib/all.tpl',
        }).process();

        const {items} = parse(read('client/lib/all.tpl'));

        assert.deepEqual(Object.keys(items).sort(), [
            'modules/crm/res/templates/lead/detail.tpl',
            'res/templates/record/detail.tpl',
            'res/templates/record/list.tpl',
        ]);
    });

    test('uses a delimiter not found in any template', () => {
        new TemplateBundler({}).process();

        const {delimiter, items} = parse(read('client/lib/templates.tpl'));

        assert.match(delimiter, /^_delimiter_[a-z0-9]+$/);

        for (const content of Object.values(items)) {
            assert.ok(!content.includes(delimiter));
        }
    });

    test('throws for templates outside the client dir', () => {
        fs.mkdirSync('other/templates', {recursive: true});
        fs.writeFileSync('other/templates/x.tpl', 'x');

        assert.throws(
            () => new TemplateBundler({dirs: ['other/templates']}).process(),
            /File other\/templates\/x\.tpl not in the client dir/
        );
    });
});
