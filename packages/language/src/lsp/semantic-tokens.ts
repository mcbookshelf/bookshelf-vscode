import { GrammarUtils, type AstNode } from 'langium';
import { AbstractSemanticTokenProvider, type SemanticTokenAcceptor } from 'langium/lsp';
import { SemanticTokenModifiers, SemanticTokenTypes } from 'vscode-languageserver';
import { bracedReferencesIn, listsOf, rangeIn, textsOf } from '../model/lists.js';
import * as ast from '../generated/ast.js';

/**
 * Refines the TextMate grammar where it cannot tell: a 'key: text' line is a property under a
 * list and a field elsewhere, and a '${name}' in a text is replaced only when it is a list. The
 * '${' and '}' around a name are left out of its token, to keep the colour TextMate gives them.
 */
export class BsdocSemanticTokenProvider extends AbstractSemanticTokenProvider {

    protected override highlightElement(node: AstNode, acceptor: SemanticTokenAcceptor): void {
        if (ast.isListProperty(node)) {
            acceptor({ node, property: 'key', type: SemanticTokenTypes.property });
            acceptor({ node, property: 'value', type: SemanticTokenTypes.string });
        } else if (ast.isDefinition(node)) {
            this.highlightName(node, 'name', acceptor, SemanticTokenModifiers.declaration);
            node.items.forEach((_, index) => acceptor({ node, property: 'items', index, type: SemanticTokenTypes.enumMember }));
        } else if (ast.isPaste(node) || ast.isReferenceType(node)) {
            this.highlightName(node, 'reference', acceptor);
        }
        if (ast.isPrimitiveType(node) || ast.isListType(node) || ast.isStructType(node) || ast.isReferenceType(node) || ast.isMcdocType(node)) {
            acceptor({ node, property: 'attributes', type: SemanticTokenTypes.decorator });
        }
        for (const text of textsOf(node)) {
            for (const reference of bracedReferencesIn(text.content, listsOf(node))) {
                if (!reference.list) {
                    continue;
                }
                const name = reference.offset + 2;
                acceptor({ range: rangeIn(text, name, reference.name.length), type: SemanticTokenTypes.parameter });
                if (reference.key !== undefined) {
                    acceptor({ range: rangeIn(text, name + reference.name.length + 1, reference.key.length), type: SemanticTokenTypes.property });
                }
            }
        }
    }

    private highlightName(node: AstNode, property: string, acceptor: SemanticTokenAcceptor, modifier?: string): void {
        const cst = GrammarUtils.findNodeForProperty(node.$cstNode, property);
        if (cst && cst.length > 1) {
            const { start, end } = cst.range;
            acceptor({ range: { start: { line: start.line, character: start.character + 1 }, end }, type: SemanticTokenTypes.parameter, modifier });
        }
    }
}
