import * as ast from '../generated/ast.js';
import { CONTEXT_KIND_TYPES, resultType } from '../rules.js';

export function resolveType(type: ast.Type | undefined, seen: Set<ast.Definition> = new Set()): ast.Type | undefined {
    if (!ast.isReferenceType(type)) {
        return type;
    }
    const target = type.reference.ref;
    if (!target?.type || seen.has(target)) {
        return undefined;
    }
    return resolveType(target.type, new Set(seen).add(target));
}

export function typeOf(node: ast.Context | ast.Slot | ast.Field | ast.Definition, registry?: ast.Registry): string | undefined {
    if (node.type) {
        return typeToString(node.type);
    }
    if (ast.isContext(node)) {
        return CONTEXT_KIND_TYPES[node.kind]?.fallback;
    }
    if (node.body.length > 0) {
        return 'struct';
    }
    if (ast.isSlot(node) && node.kind === 'result') {
        return resultType(registry);
    }
    return undefined;
}

export function docOf(node: ast.Context | ast.Slot | ast.Field | ast.Definition): string | undefined {
    const referenced = ast.isReferenceType(node.type) ? node.type.reference.ref : undefined;
    return node.description ?? referenced?.description;
}

export function typeToString(type: ast.Type | undefined): string {
    if (!type) {
        return '';
    }
    if (ast.isUnionType(type)) {
        return type.members.map(typeToString).join(' | ');
    }
    const attributes = type.attributes.map(attribute => attribute + ' ').join('');
    return attributes + typeWithoutAttributes(type);
}

function typeWithoutAttributes(type: Exclude<ast.Type, ast.UnionType>): string {
    if (ast.isPrimitiveType(type)) {
        return type.name + rangeToString(type.range);
    }
    if (ast.isListType(type)) {
        return listToString(type);
    }
    if (ast.isStructType(type)) {
        return 'struct';
    }
    if (ast.isReferenceType(type)) {
        return '$' + type.reference.$refText;
    }
    if (ast.isMcdocType(type)) {
        return type.path;
    }
    return typeToString(type.element) + '[]' + rangeToString(type.range);
}

function listToString(list: ast.ListType): string {
    if (!list.tuple) {
        return `[${typeToString(list.elements[0])}]${rangeToString(list.range)}`;
    }
    const elements = list.elements.map(typeToString).join(', ');
    const trailingComma = list.elements.length === 1 ? ',' : '';
    return `[${elements}${trailingComma}]`;
}

function rangeToString(range: ast.Range | undefined): string {
    if (!range) {
        return '';
    }
    const bounds = range.value ?? `${range.min ?? ''}${range.operator}${range.max ?? ''}`;
    return ` @ ${bounds}`;
}
