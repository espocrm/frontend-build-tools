const Handlebars = require('handlebars');

const SOURCE = 'util/template';
const TAG = 'hbs';

/**
 * Precompiles Handlebars templates marked with the `hbs` tag imported from `util/template`.
 *
 * Compiled templates are put in module-level constants to be shared by all view instances.
 * Must run before other transforms.
 *
 * @param {import('@babel/core')} api
 */
module.exports = function precompileTemplates({types: t, parseSync}) {
    /**
     * @param {import('@babel/core').NodePath} path
     * @return {import('@babel/types').Expression}
     */
    const compile = path => {
        const {quasis, expressions} = path.node.quasi;

        if (expressions.length) {
            throw path.buildCodeFrameError(`Interpolation is not supported in '${TAG}' templates.`);
        }

        const content = quasis[0].value.cooked;

        if (typeof content !== 'string') {
            throw path.buildCodeFrameError(`Invalid escape sequence in '${TAG}' template.`);
        }

        let spec;

        try {
            spec = Handlebars.precompile(content);
        } catch (e) {
            throw path.buildCodeFrameError(`Could not compile '${TAG}' template. ${e.message}`);
        }

        const ast = parseSync(`(${spec})`, {configFile: false, babelrc: false});

        // Locations are dropped as they would corrupt the source map.
        return t.cloneNode(ast.program.body[0].expression, true, true);
    };

    // noinspection JSUnusedGlobalSymbols
    return {
        name: 'espo-precompile-templates',
        visitor: {
            Program(program) {
                const specifiers = program.get('body')
                    .filter(path => path.isImportDeclaration() && path.node.source.value === SOURCE)
                    .flatMap(path => path.get('specifiers'))
                    .filter(path => path.isImportSpecifier() && t.isIdentifier(path.node.imported, {name: TAG}));

                const constants = [];
                const handlebarsId = program.scope.generateUidIdentifier('Handlebars');

                for (const specifier of specifiers) {
                    const {referencePaths} = program.scope.getBinding(specifier.node.local.name);

                    const tagged = referencePaths
                        .filter(path => path.key === 'tag' && path.parentPath.isTaggedTemplateExpression())
                        .map(path => path.parentPath);

                    for (const path of tagged) {
                        const id = program.scope.generateUidIdentifier('template');

                        const init = t.callExpression(
                            t.memberExpression(t.cloneNode(handlebarsId), t.identifier('template')),
                            [compile(path)]
                        );

                        constants.push(t.variableDeclaration('const', [t.variableDeclarator(id, init)]));

                        path.replaceWith(t.cloneNode(id));
                    }

                    if (tagged.length < referencePaths.length) {
                        continue;
                    }

                    const declaration = specifier.parentPath;

                    specifier.remove();

                    if (!declaration.node.specifiers.length) {
                        declaration.remove();
                    }
                }

                if (!constants.length) {
                    return;
                }

                program.unshiftContainer('body', [
                    t.importDeclaration(
                        [t.importDefaultSpecifier(handlebarsId)],
                        t.stringLiteral('handlebars')
                    ),
                    ...constants,
                ]);

                // Makes other plugins aware of the added import.
                program.scope.crawl();
            },
        },
    };
};
