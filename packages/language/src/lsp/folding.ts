import { CstUtils, type AstNode, type CstNode, type LangiumDocument } from 'langium';
import { DefaultFoldingRangeProvider } from 'langium/lsp';
import { FoldingRange, FoldingRangeKind } from 'vscode-languageserver';
import * as ast from '../generated/ast.js';
import { LINE_BREAK_TOKENS } from '../parser/token-builder.js';

export class BsdocFoldingRangeProvider extends DefaultFoldingRangeProvider {

    protected override shouldProcess(node: AstNode): boolean {
        return ast.isFeature(node) || ast.isDefinition(node) || ast.isSlot(node) || ast.isField(node);
    }

    protected override toFoldingRange(document: LangiumDocument, node: CstNode, kind?: string): FoldingRange | undefined {
        if (kind === FoldingRangeKind.Comment) {
            return super.toFoldingRange(document, node, kind);
        }
        const content = CstUtils.flattenCst(node).filter(leaf => !LINE_BREAK_TOKENS.has(leaf.tokenType.name)).toArray();
        const start = node.range.start;
        const end = content.at(-1)?.range.end;
        if (!end || end.line <= start.line) {
            return undefined;
        }
        return FoldingRange.create(start.line, end.line, start.character, end.character, kind);
    }
}
