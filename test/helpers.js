const fs = require('fs');
const path = require('path');

// Inside the repo, so that Babel resolves presets and plugins from the repo's node_modules.
const TMP_DIR = path.join(__dirname, '.tmp');
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

/**
 * Copies a fixture project into a fresh temp dir and makes it the working directory,
 * as the tools resolve all paths relative to the cwd.
 *
 * @param {string} [name]
 * @return {{dir: string, cleanup: function(): void}}
 */
function useFixture(name = 'app') {
    fs.mkdirSync(TMP_DIR, {recursive: true});

    const dir = fs.mkdtempSync(path.join(TMP_DIR, name + '-'));
    const prevCwd = process.cwd();

    fs.cpSync(path.join(FIXTURES_DIR, name), dir, {recursive: true});
    process.chdir(dir);

    return {
        dir,
        cleanup() {
            process.chdir(prevCwd);
            fs.rmSync(dir, {recursive: true, force: true});
        },
    };
}

/**
 * @param {string} file
 * @return {string}
 */
function read(file) {
    return fs.readFileSync(file, 'utf8');
}

/**
 * @param {import('node:test').TestContext} t
 */
function silenceConsole(t) {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'warn', () => {});
}

module.exports = {useFixture, read, silenceConsole};
