/**
 * Removes uninitialized class fields, e.g. `options: Record<string, any>;`, in TypeScript files.
 *
 * Babel 7 did this by default (`allowDeclareFields: false`). Babel 8 keeps such fields, emitting
 * them as native class fields that reset to undefined a value assigned by a parent constructor.
 * Must run before other class transforms.
 *
 * @param {{types: import('@babel/types')}} api
 */
module.exports = function removeTypeOnlyFields({types: t}) {
    // noinspection JSUnusedGlobalSymbols
    return {
        name: 'espo-remove-type-only-fields',
        visitor: {
            Class(path) {
                for (const member of path.get('body.body')) {
                    const node = member.node;

                    // Private and accessor properties are not ClassProperty.
                    if (!t.isClassProperty(node)) {
                        continue;
                    }

                    if (node.value || node.decorators?.length || node.declare) {
                        continue;
                    }

                    member.remove();
                }
            },
        },
    };
};
