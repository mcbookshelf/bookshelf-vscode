import { AstUtils, CstUtils, type AstNode, type LangiumDocument, type LeafCstNode, type MaybePromise } from 'langium';
import { AstNodeHoverProvider } from 'langium/lsp';
import type { Hover, HoverParams } from 'vscode-languageserver';
import { shapeOf } from '../model/definitions.js';
import { expandedPaths, metadataOf } from '../model/features.js';
import { bracedReferencesIn, listsInId, listsOf } from '../model/lists.js';
import { docOf, typeOf, typeToString } from '../model/types.js';
import * as ast from '../generated/ast.js';

const TEXT_TOKENS = new Set(['DOC', 'FEATURE_ID', 'TEXT']);

const MAX_SHOWN = 12;

const isHoverable = (node: AstNode): node is ast.Definition | ast.Feature | ast.Slot | ast.Context | ast.Field =>
    ast.isDefinition(node) || ast.isFeature(node) || ast.isSlot(node) || ast.isContext(node) || ast.isField(node);

const code = (text: string) => '```bs\n' + text + '\n```';
const doc = (text: string | undefined) => text ? `\n\n${text}` : '';
const typed = (head: string, type: string | undefined) => code(type ? `${head}: ${type}` : head);

export class BsdocHoverProvider extends AstNodeHoverProvider {

    override async getHoverContent(document: LangiumDocument, params: HoverParams): Promise<Hover | undefined> {
        const offset = document.textDocument.offsetAt(params.position);
        const root = document.parseResult.value.$cstNode;
        const leaf = root && CstUtils.findLeafNodeAtOffset(root, offset);
        const list = leaf && this.listContent(leaf, offset);
        if (list) {
            return { contents: { kind: 'markdown', value: list } };
        }
        const hover = await super.getHoverContent(document, params);
        if (hover || !leaf) {
            return hover;
        }
        // on a word inside a line, such as its type: the line
        const node = AstUtils.getContainerOfType(leaf.astNode, isHoverable);
        const content = node && await this.getAstNodeHoverContent(node);
        return content ? { contents: { kind: 'markdown', value: content } } : undefined;
    }

    protected override getAstNodeHoverContent(node: AstNode): MaybePromise<string | undefined> {
        if (ast.isDefinition(node)) {
            return this.definitionContent(node);
        }
        if (ast.isFeature(node)) {
            return this.featureContent(node);
        }
        if (ast.isSlot(node)) {
            const feature = AstUtils.getContainerOfType(node, ast.isFeature);
            const head = [node.role, node.kind, node.id, node.path].filter(Boolean).join(' ');
            return typed(head, typeOf(node, feature?.registry)) + doc(docOf(node));
        }
        if (ast.isContext(node)) {
            return typed(node.kind, typeOf(node)) + doc(docOf(node));
        }
        if (ast.isField(node)) {
            return code(`${node.name}${node.optional ? '?' : ''}: ${typeOf(node) ?? ''}`) + doc(docOf(node));
        }
        return undefined;
    }

    private listContent(leaf: LeafCstNode, offset: number): string | undefined {
        if (!TEXT_TOKENS.has(leaf.tokenType.name)) {
            return undefined;
        }
        const at = offset - leaf.offset;
        const lists = listsOf(leaf.astNode);
        const reference = bracedReferencesIn(leaf.text, lists).find(reference => reference.offset <= at && at <= reference.offset + reference.length);
        const list = reference?.list;
        if (!list) {
            return undefined;
        }
        const key = reference.key;
        const items = [...list.items.values()];
        const values = key
            ? items.map(item => `- \`${item.name}\`: ${item.properties.get(key)?.value ?? '*not defined*'}`).join('\n')
            : items.map(item => `\`${item.name}\``).join(', ');
        return code(`\${${list.name}${key ? '.' + key : ''}}`) + '\n\n' + values;
    }

    private definitionContent(definition: ast.Definition): string {
        const name = `$${definition.name}`;
        if (definition.list) {
            const list = listsOf(definition).get(definition.name)!;
            const keys = [...list.keys].map(key => `\`${key}\``);
            const properties = keys.length > 0 ? `\n\nProperties: ${keys.join(', ')}` : '';
            return code(`${name}[${[...list.items.keys()].join(', ')}]`) + properties;
        }
        if (definition.type && definition.body.length === 0) {
            return code(`${name}: ${typeToString(definition.type)}`) + doc(definition.description);
        }
        // a struct or lines: the block as written, without its docs
        const lines = (definition.$cstNode?.text ?? name)
            .split(/\r?\n/)
            .map(line => line.replace(/\s*>.*$/, ''))
            .filter(line => line.trim());
        const shown = lines.length > MAX_SHOWN ? [...lines.slice(0, MAX_SHOWN), '  ...'] : lines;
        const pasted = shapeOf(definition) === 'lines' ? '\n\nLines pasted in a feature.' : '';
        return code(shown.join('\n')) + doc(definition.description) + pasted;
    }

    private featureContent(feature: ast.Feature): string {
        const metadata = metadataOf(feature);
        const details: string[] = [];
        const names = listsInId(feature).length > 0 ? expandedPaths(feature).map(path => `\`${path}\``) : [];
        if (names.length > 0) {
            const more = names.length > MAX_SHOWN ? `, and ${names.length - MAX_SHOWN} more` : '';
            details.push(`Repeated as: ${names.slice(0, MAX_SHOWN).join(', ')}${more}`);
        }
        for (const key of ['authors', 'contributors', 'since'] as const) {
            const value = metadata.get(key)?.value;
            if (value) {
                details.push(`${key[0].toUpperCase()}${key.slice(1)}: ${value}`);
            }
        }
        if (metadata.has('deprecated')) {
            details.push('Deprecated.');
        }
        if (metadata.has('experimental')) {
            details.push('Experimental.');
        }
        return code(`feature ${feature.registry} ${feature.id}`) + doc(feature.description) + details.map(doc).join('');
    }
}
