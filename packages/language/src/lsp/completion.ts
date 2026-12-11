import { AstUtils, CstUtils, GrammarAST, GrammarUtils, type AstNode, type AstNodeDescription, type LangiumDocument, type ReferenceInfo, type Stream } from 'langium';
import { DefaultCompletionProvider, type CompletionAcceptor, type CompletionContext, type CompletionValueItem, type NextFeature } from 'langium/lsp';
import { CompletionItemKind, type CompletionItem, type CompletionList, type CompletionOptions, type CompletionParams, type InsertReplaceEdit, type TextEdit } from 'vscode-languageserver';
import { canBeUsedAs, expectedShape, shapeOf } from '../model/definitions.js';
import { listsInId, listsOf, type List } from '../model/lists.js';
import { typeToString } from '../model/types.js';
import { CONTEXT_KIND_TYPES, DATA_PRIMITIVES, KINDS_WITH_DATA, REGISTRIES } from '../rules.js';
import * as ast from '../generated/ast.js';

const TYPE_RULES = new Set(['PrimitiveName', 'ArrayElement', 'StructType']);

const DATA_TYPES: readonly string[] = [...DATA_PRIMITIVES, 'struct'];

const isBlock = (node: AstNode): node is ast.Feature | ast.Definition | ast.Slot | ast.Field =>
    ast.isFeature(node) || ast.isDefinition(node) || ast.isSlot(node) || ast.isField(node);

export class BsdocCompletionProvider extends DefaultCompletionProvider {

    override readonly completionOptions: CompletionOptions = { triggerCharacters: [' ', '$', '{', ':', '|', '@'] };

    override async getCompletion(document: LangiumDocument, params: CompletionParams): Promise<CompletionList | undefined> {
        return this.listCompletion(document, params) ?? super.getCompletion(document, params);
    }

    private listCompletion(document: LangiumDocument, params: CompletionParams): CompletionList | undefined {
        const text = document.textDocument.getText();
        const offset = document.textDocument.offsetAt(params.position);
        const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
        const typed = /\$\{([A-Za-z_][A-Za-z0-9_]*)?(?:(\.)([A-Za-z_][A-Za-z0-9_]*)?)?$/.exec(text.slice(lineStart, offset));
        if (!typed) {
            return undefined;
        }
        const [, name, dot] = typed;
        const lists = this.listsAt(document, offset);
        let proposals: CompletionItem[];
        if (dot) {
            const keys = lists.find(list => list.name === name)?.keys ?? [];
            proposals = [...keys].map(key => ({ label: `\${${name}.${key}}`, kind: CompletionItemKind.Property }));
        } else {
            proposals = lists.map(list => ({ label: `\${${list.name}}`, kind: CompletionItemKind.Variable, detail: [...list.items.keys()].join(', ') }));
        }
        const rest = /^[A-Za-z0-9_.]*\}?/.exec(text.slice(offset))![0];
        const range = {
            start: document.textDocument.positionAt(lineStart + typed.index),
            end: document.textDocument.positionAt(offset + rest.length),
        };
        const items = proposals.map(item => ({ ...item, filterText: item.label, textEdit: { range, newText: item.label } }));
        return { isIncomplete: false, items };
    }

    private listsAt(document: LangiumDocument, offset: number): List[] {
        const module = document.parseResult.value as ast.Module;
        const leaf = module.$cstNode && CstUtils.findLeafNodeAtOffset(module.$cstNode, offset - 1);
        const feature = leaf && AstUtils.getContainerOfType(leaf.astNode, ast.isFeature);
        const id = feature && GrammarUtils.findNodeForProperty(feature.$cstNode, 'id');
        const inId = id && id.offset <= offset - 1 && offset <= id.end;
        return feature && !inId ? listsInId(feature) : [...listsOf(module).values()];
    }

    protected override completionFor(context: CompletionContext, next: NextFeature, acceptor: CompletionAcceptor): void | Promise<void> {
        if (GrammarAST.isKeyword(next.feature) && !this.keywordFits(context, next.feature)) {
            return;
        }
        return super.completionFor(context, next, acceptor);
    }

    private keywordFits(context: CompletionContext, keyword: GrammarAST.Keyword): boolean {
        const rule = AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)?.name ?? '';
        const text = context.textDocument.getText();
        // a language word is also a name, which is free
        const nextToDollar = text.charAt(context.tokenOffset - 1) === '$' || text.charAt(context.tokenOffset) === '$';
        if (rule === 'Word' || nextToDollar) {
            return false;
        }
        const feature = this.ownerAt(context, ast.isFeature);
        const rules = feature ? REGISTRIES[feature.registry] : undefined;
        if (rule === 'ContextKind') {
            return !rules || rules.context;
        }
        if (keyword.value === 'input' || keyword.value === 'output') {
            return !rules || rules[keyword.value].length > 0;
        }
        if (rule === 'Kind') {
            const lineBefore = text.slice(text.lastIndexOf('\n', context.tokenOffset - 1) + 1, context.tokenOffset);
            const role = /(\S+)\s*$/.exec(lineBefore)?.[1] as ast.Slot['role'];
            return !rules || (rules[role] ?? []).includes(keyword.value as ast.Kind);
        }
        if (TYPE_RULES.has(rule)) {
            const expected = this.expectedTypes(context.node);
            return !expected || expected.includes(keyword.value);
        }
        return true;
    }

    private expectedTypes(node: AstNode | undefined): readonly string[] | undefined {
        for (let current = node; current; current = current.$container) {
            if (ast.isField(current) || ast.isListType(current)) {
                return DATA_TYPES;
            }
            if (ast.isContext(current)) {
                return CONTEXT_KIND_TYPES[current.kind]?.primitives ?? [];
            }
            if (ast.isSlot(current)) {
                return current.kind === 'result' ? ['int', 'float']
                    : KINDS_WITH_DATA[current.kind] ? DATA_TYPES
                    : [];
            }
            if (ast.isDefinition(current) || ast.isFeature(current)) {
                return undefined;
            }
        }
        return undefined;
    }

    /**
     * The nearest node less indented than the cursor: the node at the cursor may be the line before.
     */
    private ownerAt<T extends AstNode>(context: CompletionContext, guard: (node: AstNode) => node is T): T | undefined {
        const text = context.textDocument.getText({ start: { line: context.position.line, character: 0 }, end: context.position });
        const indentation = /^[ \t]*/.exec(text)![0].length;
        for (let current = context.node; current; current = current.$container) {
            if (guard(current) && (current.$cstNode?.range.start.character ?? 0) < indentation) {
                return current;
            }
        }
        return undefined;
    }

    protected override getReferenceCandidates(refInfo: ReferenceInfo, context: CompletionContext): Stream<AstNodeDescription> {
        const candidates = super.getReferenceCandidates(refInfo, context);
        const reference = refInfo.container;
        if (!ast.isReferenceType(reference) && !ast.isPaste(reference)) {
            return candidates;
        }
        const self = this.ownerAt(context, ast.isDefinition);
        const expected = expectedShape(reference, this.ownerAt(context, isBlock));
        return candidates
            .filter(description => ast.isDefinition(description.node) && description.node !== self && canBeUsedAs(description.node, expected))
            // a list has one description per '$name[...]'
            .distinct(description => description.name);
    }

    protected override createReferenceCompletionItem(description: AstNodeDescription, refInfo: ReferenceInfo, context: CompletionContext): CompletionValueItem {
        const definition = description.node as ast.Definition | undefined;
        const shape = shapeOf(definition);
        return {
            ...super.createReferenceCompletionItem(description, refInfo, context),
            label: '$' + description.name,
            kind: CompletionItemKind.Variable,
            detail: shape === 'type' ? typeToString(definition?.type) : shape,
            documentation: definition?.description,
        };
    }

    protected override buildCompletionTextEdit(context: CompletionContext, label: string, newText: string): TextEdit | InsertReplaceEdit | undefined {
        const afterDollar = context.textDocument.getText().charAt(context.tokenOffset - 1) === '$';
        if (label.startsWith('$') && afterDollar) {
            context = { ...context, tokenOffset: context.tokenOffset - 1 };
        }
        return super.buildCompletionTextEdit(context, label, newText);
    }
}
