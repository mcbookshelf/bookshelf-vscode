import { AstUtils, type AstNode, type ValidationAcceptor } from 'langium';
import type * as ast from '../generated/ast.js';
import { allLinesOf } from '../model/features.js';
import { bareReferencesIn, bracedReferencesIn, hasStrayBrace, listsInId, listsOf, rangeIn, textsOf } from '../model/lists.js';
import { braced, dollar, lineOf } from './messages.js';

function unbraced(name: string): string {
    return `write the list ${dollar(name)} as ${braced(name)}`;
}

export function checkListItems(definition: ast.Definition, accept: ValidationAcceptor): void {
    if (!definition.list) {
        return;
    }
    const list = listsOf(definition).get(definition.name)!;
    definition.items.forEach((name, index) => {
        const first = list.items.get(name)!.definition;
        if (first !== definition || definition.items.indexOf(name) !== index) {
            accept('error', `'${name}' is already an item of ${dollar(definition.name)}, on line ${lineOf(first)}`, { node: definition, property: 'items', index });
        }
    });
    const keys = new Map<string, ast.ListProperty>();
    for (const property of definition.properties) {
        const first = keys.get(property.key);
        if (first) {
            accept('error', `'${property.key}' is already given on line ${lineOf(first)}`, { node: property, property: 'key' });
        } else {
            keys.set(property.key, property);
        }
    }
}

export function checkListReferences(module: ast.Module, accept: ValidationAcceptor): void {
    const lists = listsOf(module);
    for (const text of AstUtils.streamAllContents(module).flatMap(textsOf)) {
        for (const { name, key, list, offset, length } of bracedReferencesIn(text.content, lists)) {
            const at = { node: text.node, range: rangeIn(text, offset, length) };
            if (!list) {
                accept('error', `${braced(name)} is not a list`, at);
                continue;
            }
            if (key === undefined) {
                continue;
            }
            const missing = [...list.items.values()].filter(item => !item.properties.has(key)).map(item => `'${item.name}'`);
            if (!list.keys.has(key)) {
                accept('error', `${braced(name, key)}: no item of ${braced(name)} gives '${key}'`, at);
            } else if (missing.length > 0) {
                const items = missing.length > 1 ? 'items' : 'item';
                accept('error', `${braced(name, key)} is not defined for the ${items} ${missing.join(', ')}`, at);
            }
        }
    }
}

export function checkId(feature: ast.Feature, accept: ValidationAcceptor): void {
    const id = textsOf(feature).find(text => text.property === 'id');
    if (!id) {
        return;
    }
    if (hasStrayBrace(id.content)) {
        accept('error', `'${feature.id}' has a brace that is not part of a '\${list}'`, { node: feature, property: 'id' });
    }
    for (const bare of bareReferencesIn(id.content)) {
        accept('error', unbraced(bare.name), { node: feature, range: rangeIn(id, bare.offset, bare.length) });
    }
}

/**
 * The texts of a feature use the lists of its id, in braces. A pasted line is reported on the
 * paste it comes through, once per list.
 */
export function checkFeatureTexts(feature: ast.Feature, accept: ValidationAcceptor): void {
    const lists = listsOf(feature);
    const idLists = new Set(listsInId(feature).map(list => list.name));
    const reportedPastes = new Map<ast.Paste, Set<string>>();

    const check = (node: AstNode, pastedBy?: ast.Paste) => {
        for (const text of textsOf(node).filter(text => text.property !== 'id')) {
            const problems = [
                ...bracedReferencesIn(text.content, lists)
                    .filter(reference => reference.list && !idLists.has(reference.name))
                    .map(reference => ({ ...reference, inBraces: true })),
                ...bareReferencesIn(text.content)
                    .filter(reference => idLists.has(reference.name))
                    .map(reference => ({ ...reference, inBraces: false })),
            ];
            for (const { name, offset, length, inBraces } of problems) {
                if (!pastedBy) {
                    const message = inBraces ? `the list ${braced(name)} is not in the id of this feature` : unbraced(name);
                    accept('error', message, { node: text.node, range: rangeIn(text, offset, length) });
                    continue;
                }
                const reported = reportedPastes.get(pastedBy) ?? new Set<string>();
                if (reported.has(name)) {
                    continue;
                }
                reportedPastes.set(pastedBy, reported.add(name));
                const paste = dollar(pastedBy.reference.$refText);
                const message = inBraces
                    ? `${paste} uses the list ${braced(name)}, which is not in the id of this feature`
                    : `${unbraced(name)} (pasted from ${paste})`;
                accept('error', message, { node: pastedBy, property: 'reference' });
            }
        }
    };

    AstUtils.streamAst(feature).forEach(node => check(node));
    for (const { line, pastedBy } of allLinesOf(feature)) {
        if (pastedBy) {
            AstUtils.streamAst(line).forEach(node => check(node, pastedBy));
        }
    }
}
