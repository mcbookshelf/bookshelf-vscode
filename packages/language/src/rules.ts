import type * as ast from './generated/ast.js';

export const REGISTRIES: Record<ast.Registry, { context: boolean, input: readonly ast.Kind[], output: readonly ast.Kind[], required?: ast.Kind }> = {
    function: { context: true, input: ['arguments', 'macro', 'storage', 'state'], output: ['result', 'success', 'storage', 'state'] },
    predicate: { context: true, input: ['storage', 'state'], output: ['success'], required: 'success' },
    loot_table: { context: true, input: ['storage', 'state'], output: ['state'] },
    context_int_provider: { context: true, input: ['storage', 'state'], output: ['result'], required: 'result' },
    context_float_provider: { context: true, input: ['storage', 'state'], output: ['result'], required: 'result' },
    block_tag: { context: false, input: [], output: [] },
    entity_type_tag: { context: false, input: [], output: [] },
    structure: { context: false, input: [], output: [] },
};

export const ROLES: ReadonlyArray<ast.Slot['role']> = ['input', 'output'];

export const KINDS: readonly ast.Kind[] = ['state', 'result', 'success', 'macro', 'storage', 'arguments'];

export const KINDS_WITHOUT_TYPE: Partial<Record<ast.Kind, string>> = {
    state: 'a state carries no type',
    success: 'a success carries no type, it is always 0 or 1',
};

export const KINDS_WITH_DATA: Partial<Record<ast.Kind, 'struct' | 'data'>> = {
    macro: 'struct',
    arguments: 'struct',
    storage: 'data',
};

export const resultType = (registry: ast.Registry | undefined): 'int' | 'float' => registry === 'context_float_provider' ? 'float' : 'int';

export const CONTEXT_KIND_TYPES: Partial<Record<ast.ContextKind, { primitives: readonly string[], arrays: boolean, fallback: string }>> = {
    '@executor': { primitives: ['player', 'entity'], arrays: true, fallback: 'entity[]' },
    '@position': { primitives: ['xyz', 'player', 'entity'], arrays: false, fallback: 'xyz' },
    '@rotation': { primitives: ['xy', 'player', 'entity'], arrays: false, fallback: 'xy' },
    '@dimension': { primitives: ['overworld', 'nether', 'end', 'any'], arrays: false, fallback: 'any' },
};

export const DATA_PRIMITIVES: readonly string[] = ['byte', 'short', 'int', 'long', 'float', 'double', 'number', 'string', 'boolean', 'any'];

export const KEYS_WITH_TEXT: ReadonlyArray<ast.Property['key'] | ast.Metadata['key']> = [
    'name', 'slug', 'version', 'documentation', 'tags', 'weak_dependencies', 'authors', 'contributors', 'since',
];
