import { AstUtils, GrammarUtils, type AstNode } from 'langium';
import type { Range } from 'vscode-languageserver';
import * as ast from '../generated/ast.js';

export interface ListItem {
    name: string;
    definition: ast.Definition;
    properties: Map<string, ast.ListProperty>;
}

export interface List {
    name: string;
    items: Map<string, ListItem>;
    keys: Set<string>;
}

const listCache = new WeakMap<ast.Module, Map<string, List>>();

export function listsOf(node: AstNode): Map<string, List> {
    const module = AstUtils.findRootNode(node) as ast.Module;
    let lists = listCache.get(module);
    if (lists) {
        return lists;
    }
    lists = new Map();
    for (const definition of module.head.filter(ast.isDefinition).filter(d => d.list)) {
        const list = lists.get(definition.name) ?? { name: definition.name, items: new Map(), keys: new Set() };
        lists.set(definition.name, list);
        const properties = new Map(definition.properties.map(property => [property.key, property]));
        for (const name of definition.items) {
            if (!list.items.has(name)) {
                list.items.set(name, { name, definition, properties });
            }
        }
        properties.forEach((_, key) => list.keys.add(key));
    }
    listCache.set(module, lists);
    return lists;
}

const BRACED_REFERENCE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?\}/g;
const BARE_REFERENCE = /\$([A-Za-z_][A-Za-z0-9_]*)/g;

export function bracedReferencesIn(text: string, lists: Map<string, List>) {
    return [...text.matchAll(BRACED_REFERENCE)].map(match => ({
        offset: match.index,
        length: match[0].length,
        name: match[1],
        key: match[2] as string | undefined,
        list: lists.get(match[1]),
    }));
}

export function bareReferencesIn(text: string) {
    return [...text.matchAll(BARE_REFERENCE)].map(match => ({
        offset: match.index,
        length: match[0].length,
        name: match[1],
    }));
}

export function hasStrayBrace(id: string): boolean {
    const outsideReferences = id.replace(BRACED_REFERENCE, '');
    return /[{}]/.test(outsideReferences);
}

export function listsInId(feature: ast.Feature): List[] {
    const references = bracedReferencesIn(feature.id, listsOf(feature));
    return [...new Set(references.flatMap(reference => reference.list ?? []))];
}

/**
 * One item of each list of the id per combination, the leftmost list changing last.
 */
export function itemCombinations(feature: ast.Feature): ListItem[][] {
    let combinations: ListItem[][] = [[]];
    for (const list of listsInId(feature)) {
        const items = [...list.items.values()];
        combinations = combinations.flatMap(combination => items.map(item => [...combination, item]));
    }
    return combinations;
}

export function substitute(text: string, items: readonly ListItem[]): string {
    return text.replace(BRACED_REFERENCE, (whole, name: string, key: string | undefined) => {
        const item = items.find(item => item.definition.name === name);
        const value = key === undefined ? item?.name : item?.properties.get(key)?.value;
        return value ?? whole;
    });
}

export interface SourceText {
    node: AstNode;
    property: 'id' | 'description' | 'value';
    content: string;
    offset: number;
}

/**
 * The texts in which lists are replaced, as written.
 */
export function textsOf(node: AstNode): SourceText[] {
    const properties: Array<SourceText['property']> = ast.isFeature(node) ? ['id', 'description']
        : ast.isMetadata(node) ? ['value']
        : ast.isContext(node) || ast.isSlot(node) || ast.isField(node) || ast.isDefinition(node) ? ['description']
        : [];
    return properties.flatMap((property) => {
        const cst = GrammarUtils.findNodeForProperty(node.$cstNode, property);
        return cst ? [{ node, property, content: cst.text, offset: cst.offset }] : [];
    });
}

export function rangeIn(text: SourceText, offset: number, length: number): Range {
    const document = AstUtils.getDocument(text.node).textDocument;
    return {
        start: document.positionAt(text.offset + offset),
        end: document.positionAt(text.offset + offset + length),
    };
}
