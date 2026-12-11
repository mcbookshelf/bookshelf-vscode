import type { AstNode } from 'langium';
import * as ast from '../generated/ast.js';
import { resolveType } from './types.js';

export type Shape = 'type' | 'struct' | 'lines' | 'list';

export function shapeOf(definition: ast.Definition | undefined): Shape | undefined {
    if (!definition) {
        return undefined;
    }
    if (definition.list) {
        return 'list';
    }
    if (!definition.type) {
        return 'lines';
    }
    return ast.isStructType(resolveType(definition.type)) ? 'struct' : 'type';
}

export function expectedShape(reference: ast.ReferenceType | ast.Paste, owner: AstNode | undefined = reference.$container): Shape {
    if (ast.isReferenceType(reference)) {
        return 'type';
    }
    const pastedAmongLines = ast.isFeature(owner) || (ast.isDefinition(owner) && !owner.type);
    return pastedAmongLines ? 'lines' : 'struct';
}

export function canBeUsedAs(definition: ast.Definition, shape: Shape): boolean {
    const actual = shapeOf(definition);
    return actual === shape || (shape === 'type' && actual === 'struct');
}
