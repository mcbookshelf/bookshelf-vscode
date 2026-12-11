import { AstUtils, type ValidationAcceptor } from 'langium';
import * as ast from '../generated/ast.js';
import { canBeUsedAs, expectedShape, shapeOf, type Shape } from '../model/definitions.js';
import { listsInId } from '../model/lists.js';
import { dollar, lineOf } from './messages.js';

const SHAPES: Record<Shape, string> = { type: 'a type', struct: 'a struct', lines: 'lines', list: 'a list' };

export function checkDefinitions(module: ast.Module, accept: ValidationAcceptor): void {
    const used = usedNames(module);
    const firsts = new Map<string, ast.Definition>();
    for (const definition of module.head.filter(ast.isDefinition)) {
        const first = firsts.get(definition.name);
        if (!first) {
            firsts.set(definition.name, definition);
            if (!used.has(definition.name)) {
                accept('warning', `${dollar(definition.name)} is never referenced`, { node: definition, property: 'name' });
            }
        } else if (!(first.list && definition.list)) {
            accept('error', `${dollar(definition.name)} is already declared on line ${lineOf(first)}`, { node: definition, property: 'name' });
        }
        if (definition.list) {
            continue;
        }
        if (!definition.type) {
            for (const field of definition.body.filter(ast.isField)) {
                accept('error', `a field belongs to a struct: write '$${definition.name}: struct'`, { node: field, property: 'name' });
            }
        }
        const cycle = cycleOf(definition, [definition]);
        if (cycle) {
            const path = cycle.map(step => '$' + step.name).join(' > ');
            accept('error', `${dollar(definition.name)} refers to itself through ${path}`, { node: definition, property: 'name' });
        }
    }
}

export function checkReference(node: ast.ReferenceType | ast.Paste, accept: ValidationAcceptor): void {
    const target = node.reference.ref;
    const expected = expectedShape(node);
    if (target && !canBeUsedAs(target, expected)) {
        const actual = SHAPES[shapeOf(target)!];
        accept('error', `${dollar(target.name)} is ${actual}, not ${SHAPES[expected]}: it is declared on line ${lineOf(target)}`, { node, property: 'reference' });
    }
}

function usedNames(module: ast.Module): Set<string> {
    const used = new Set<string>();
    for (const node of AstUtils.streamAllContents(module)) {
        if ((ast.isReferenceType(node) || ast.isPaste(node)) && node.reference.ref) {
            used.add(node.reference.ref.name);
        } else if (ast.isFeature(node)) {
            listsInId(node).forEach(list => used.add(list.name));
        }
    }
    return used;
}

function cycleOf(definition: ast.Definition, path: ast.Definition[]): ast.Definition[] | undefined {
    for (const node of AstUtils.streamAst(definition)) {
        const target = ast.isReferenceType(node) || ast.isPaste(node) ? node.reference.ref : undefined;
        if (target === path[0]) {
            return path;
        }
        const cycle = target && !path.includes(target) ? cycleOf(target, [...path, target]) : undefined;
        if (cycle) {
            return cycle;
        }
    }
    return undefined;
}
