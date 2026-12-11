import { AstUtils, type AstNode, type ValidationAcceptor } from 'langium';
import * as ast from '../generated/ast.js';
import { resolveType, typeToString } from '../model/types.js';
import { CONTEXT_KIND_TYPES, DATA_PRIMITIVES, KINDS_WITHOUT_TYPE, KINDS_WITH_DATA, resultType } from '../rules.js';
import { article, lineOf } from './messages.js';

export function checkFields(owner: ast.Definition | ast.Slot | ast.Field, accept: ValidationAcceptor): void {
    const firsts = new Map<string, ast.Field>();
    for (const field of (owner.body as readonly AstNode[]).filter(ast.isField)) {
        const first = firsts.get(field.name);
        if (first) {
            accept('error', `'${field.name}' is already declared on line ${lineOf(first)}`, { node: field, property: 'name' });
        } else {
            firsts.set(field.name, field);
        }
    }
    if (ast.isField(owner) && !owner.type) {
        const hint = owner.body.length > 0 ? ": write 'struct' for the fields under it" : '';
        accept('error', `'${owner.name}' needs a type${hint}`, { node: owner, property: 'name' });
    }
    if (ast.isSlot(owner) && owner.colon && !owner.type) {
        accept('error', 'a colon announces a type: remove it, the fields under the line need none', { node: owner, property: 'colon' });
    }
    if (!owner.type) {
        return;
    }
    const structs = AstUtils.streamAst(owner.type).filter(ast.isStructType).toArray();
    for (const extra of structs.slice(1)) {
        accept('error', "a line has one 'struct', since one block of fields follows it: name the others with '$'", { node: extra });
    }
    if (owner.body.length > 0 && structs.length === 0) {
        accept('error', `these fields belong to no struct: '${typeToString(owner.type)}' holds none`, { node: owner, property: 'type' });
    }
}

export function checkContextType(node: ast.Context, accept: ValidationAcceptor): void {
    const allowed = CONTEXT_KIND_TYPES[node.kind];
    if (!node.type) {
        return;
    }
    if (!allowed) {
        accept('error', 'a state carries no type', { node: node.type });
        return;
    }
    const valid = [...leaves(node.type, { arrays: allowed.arrays, lists: false })]
        .every(leaf => ast.isPrimitiveType(leaf.type) && allowed.primitives.includes(leaf.type.name));
    if (!valid) {
        accept('error', `'${typeToString(node.type)}' is not a type ${node.kind} takes`, { node: node.type });
    }
}

export function checkSlotType(node: ast.Slot, accept: ValidationAcceptor): void {
    const { kind, type } = node;
    const fields = !type && node.body.length > 0;
    const noType = KINDS_WITHOUT_TYPE[kind];
    if (noType) {
        if (type) {
            accept('error', noType, { node: type });
        } else if (fields) {
            accept('error', noType, { node, property: 'kind' });
        }
        return;
    }
    if (KINDS_WITH_DATA[kind] && !type && !fields) {
        accept('error', `'${kind}' needs a type`, { node, property: 'kind' });
        return;
    }
    const resolved = resolveType(type);
    if (kind === 'result') {
        const feature = AstUtils.getContainerOfType(node, ast.isFeature);
        const expected = feature ? [resultType(feature.registry)] : ['int', 'float'];
        const expectation = `it is ${article(expected[0])} ${expected.join(' or ')}`;
        if (fields) {
            accept('error', `a struct is not a type this result takes, ${expectation}`, { node, property: 'kind' });
        } else if (type && resolved && !(ast.isPrimitiveType(resolved) && expected.includes(resolved.name))) {
            accept('error', `'${typeToString(type)}' is not a type this result takes, ${expectation}`, { node: type });
        }
        return;
    }
    if (type && KINDS_WITH_DATA[kind] === 'struct' && resolved && !ast.isStructType(resolved)) {
        const message = kind === 'macro'
            ? `'${typeToString(type)}' is not a type a macro takes, it needs a struct`
            : `'${typeToString(type)}' is not a type arguments take, they need a struct`;
        accept('error', message, { node: type });
    }
    checkDataType(node, accept);
}

export function checkDataType(node: ast.Slot | ast.Field, accept: ValidationAcceptor): void {
    if (!node.type) {
        return;
    }
    for (const leaf of leaves(node.type, { arrays: true, lists: true })) {
        const data = ast.isPrimitiveType(leaf.type)
            ? DATA_PRIMITIVES.includes(leaf.type.name)
            : ast.isStructType(leaf.type) || ast.isMcdocType(leaf.type);
        if (!data) {
            accept('error', `'${typeToString(leaf.type)}' is not a data type`, { node: leaf.reportOn });
        }
    }
}

export function checkRange(range: ast.Range, accept: ValidationAcceptor): void {
    if (range.min !== undefined && range.max !== undefined && range.min > range.max) {
        accept('error', `the minimum ${range.min} is greater than the maximum ${range.max}`, { node: range });
    }
    const type = range.$container;
    const fractional = ast.isPrimitiveType(type) && ['float', 'double', 'number'].includes(type.name);
    if (fractional) {
        return;
    }
    for (const property of ['value', 'min', 'max'] as const) {
        const bound = range[property];
        if (bound !== undefined && !Number.isInteger(bound)) {
            accept('error', `a bound must be a whole number, not ${bound}`, { node: range, property });
        }
    }
}

/**
 * The leaves of a type, through '$' names and unions, and through arrays and lists when asked.
 * An error on a leaf is reported on the '$' name it comes through, if any.
 */
function* leaves(
    type: ast.Type,
    lookInside: { arrays: boolean, lists: boolean },
    reportOn: ast.Type = type,
    seen: Set<ast.Definition> = new Set(),
): Generator<{ type: ast.Type, reportOn: ast.Type }> {
    if (ast.isReferenceType(type)) {
        const target = type.reference.ref;
        if (target?.type && !seen.has(target)) {
            yield* leaves(target.type, lookInside, reportOn, new Set(seen).add(target));
        }
    } else if (ast.isUnionType(type) || (ast.isListType(type) && lookInside.lists)) {
        for (const member of ast.isUnionType(type) ? type.members : type.elements) {
            yield* leaves(member, lookInside, reportOn === type ? member : reportOn, seen);
        }
    } else if (ast.isArrayType(type) && lookInside.arrays) {
        yield* leaves(type.element, lookInside, reportOn === type ? type.element : reportOn, seen);
    } else {
        yield { type, reportOn };
    }
}
