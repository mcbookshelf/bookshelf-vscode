import { createTokenInstance, type IToken } from 'chevrotain';
import { DefaultLexer, type IndentationLexingReport, type LangiumCoreServices, type LexerResult, type TokenizeOptions } from 'langium';
import { LINE_BREAK_TOKENS, type BsdocTokenBuilder } from './token-builder.js';

export class BsdocLexer extends DefaultLexer {

    private readonly builder: BsdocTokenBuilder;

    constructor(services: LangiumCoreServices) {
        super(services);
        this.builder = services.parser.TokenBuilder as BsdocTokenBuilder;
    }

    override tokenize(text: string, options?: TokenizeOptions): LexerResult {
        const cutAtCursor = options?.mode === 'partial';
        this.builder.cutAtCursor = cutAtCursor;
        const result = super.tokenize(text, options);
        const report = result.report as IndentationLexingReport;
        if (!cutAtCursor) {
            this.endLastLine(result.tokens, text);
        }
        if (!cutAtCursor || /[\r\n]$/.test(text)) {
            result.tokens.push(...report.remainingDedents);
        }
        report.remainingDedents = [];
        result.tokens = withoutEmptyBlocks(result.tokens);
        return result;
    }

    private endLastLine(tokens: IToken[], text: string): void {
        const last = tokens.at(-1);
        if (!last || LINE_BREAK_TOKENS.has(last.tokenType.name)) {
            return;
        }
        const line = last.endLine ?? 1;
        const column = last.endColumn ?? 0;
        tokens.push(createTokenInstance(this.definition['NL'], '', text.length, text.length, line, line, column + 1, column));
    }
}

function withoutEmptyBlocks(tokens: IToken[]): IToken[] {
    const kept: IToken[] = [];
    for (const token of tokens) {
        if (token.tokenType.name === 'DEDENT' && kept.at(-1)?.tokenType.name === 'INDENT') {
            kept.pop();
        } else {
            kept.push(token);
        }
    }
    return kept;
}
