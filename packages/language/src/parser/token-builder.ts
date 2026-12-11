import type { CustomPatternMatcherFunc, IToken, TokenType, TokenVocabulary } from 'chevrotain';
import { IndentationAwareTokenBuilder, type GrammarAST, type TokenBuilderOptions } from 'langium';
import { KEYS_WITH_TEXT, KINDS, REGISTRIES, ROLES } from '../rules.js';

export const LINE_BREAK_TOKENS = new Set(['NL', 'INDENT', 'DEDENT']);

const WORDS_BEFORE_TEXT = new Set<string>(KEYS_WITH_TEXT);
const REGISTRY_WORDS = new Set<string>(Object.keys(REGISTRIES));
const ROLE_WORDS = new Set<string>(ROLES);
const KIND_WORDS = new Set<string>(KINDS);

const INDENT_WIDTH = 2;

const restOfLine = /[^ \t\r\n][^\r\n]*/y;
const fieldColon = /\??[ \t]*:/y;
const featureId = /[A-Za-z0-9_.$:\/{}-]+/y;
const resourceLocation = /[a-z0-9_.-]+:[a-z0-9_.\/-]+/y;
const tabIndentation = /([ \t]*\t[ \t]*)[^ \t\r\n#]/y;

function matchAt(pattern: RegExp, text: string, offset: number): RegExpExecArray | null {
    pattern.lastIndex = offset;
    return pattern.exec(text);
}

/**
 * A comment is a whole line: after code, '#' opens an attribute, and in a doc or a text it is
 * text.
 */
const matchComment: CustomPatternMatcherFunc = (text, offset) => {
    const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
    if (text[offset] !== '#' || text.slice(lineStart, offset).trim() !== '') {
        return null;
    }
    const end = text.indexOf('\n', offset);
    return [text.slice(offset, end === -1 ? text.length : end).replace(/\r$/, '')];
};

/**
 * Builds the indentation tokens, and the tokens whose pattern depends on the ones before them
 * on the line: Chevrotain has no contextual lexer, and free text would otherwise match everywhere.
 */
export class BsdocTokenBuilder extends IndentationAwareTokenBuilder {

    cutAtCursor = false;

    private blockIsList: boolean[] = [];

    private readonly customTokens: Record<string, TokenType> = {
        TEXT: { name: 'TEXT', PATTERN: (text, offset, tokens) => this.matchText(text, offset, tokens), LINE_BREAKS: false },
        FEATURE_ID: { name: 'FEATURE_ID', PATTERN: (text, offset, tokens) => this.matchFeatureId(text, offset, tokens), LINE_BREAKS: false },
        RESOURCE_LOCATION: { name: 'RESOURCE_LOCATION', PATTERN: (text, offset, tokens) => this.matchResourceLocation(text, offset, tokens), LINE_BREAKS: false },
        SL_COMMENT: { name: 'SL_COMMENT', PATTERN: matchComment, LINE_BREAKS: false, GROUP: 'hidden', START_CHARS_HINT: ['#'] },
    };

    override buildTokens(grammar: GrammarAST.Grammar, options?: TokenBuilderOptions): TokenVocabulary {
        const tokens = super.buildTokens(grammar, options) as TokenType[];
        // the contextual tokens may start like a keyword: they go right after DEDENT, INDENT and WS
        const contextual = ['TEXT', 'FEATURE_ID', 'RESOURCE_LOCATION'].map(name => this.customTokens[name]);
        const others = tokens.filter(token => !contextual.includes(token));
        return [...others.slice(0, 3), ...contextual, ...others.slice(3)];
    }

    override buildTerminalToken(terminal: GrammarAST.TerminalRule): TokenType {
        return this.customTokens[terminal.name] ?? super.buildTerminalToken(terminal);
    }

    private matchText(text: string, offset: number, tokens: IToken[]): [string] | null {
        const last = tokens.length - 1;
        const afterWord = WORDS_BEFORE_TEXT.has(nameOf(tokens, last)) && startsFeatureLine(tokens, last) && !matchAt(fieldColon, text, offset);
        const listProperty = nameOf(tokens, last) === ':' && last >= 1 && startsLine(tokens, last - 1) && this.blockIsList.at(-1);
        if (!afterWord && !listProperty) {
            return null;
        }
        const match = matchAt(restOfLine, text, offset);
        return match ? [match[0].trimEnd()] : null;
    }

    private matchFeatureId(text: string, offset: number, tokens: IToken[]): RegExpExecArray | null {
        const last = tokens.length - 1;
        if (!REGISTRY_WORDS.has(nameOf(tokens, last)) || nameOf(tokens, last - 1) !== 'feature' || !startsLine(tokens, last - 1)) {
            return null;
        }
        return matchAt(featureId, text, offset);
    }

    private matchResourceLocation(text: string, offset: number, tokens: IToken[]): RegExpExecArray | null {
        const last = tokens.length - 1;
        if (!KIND_WORDS.has(nameOf(tokens, last)) || !ROLE_WORDS.has(nameOf(tokens, last - 1)) || !startsFeatureLine(tokens, last - 1)) {
            return null;
        }
        return matchAt(resourceLocation, text, offset);
    }

    /**
     * A blank, comment or tab-indented line keeps the indentation of the block. A line cut at the
     * cursor is not blank.
     */
    protected override matchWhitespace(text: string, offset: number, tokens: IToken[], groups: Record<string, IToken[]>) {
        const result = super.matchWhitespace(text, offset, tokens, groups);
        const next = text[offset + result.currIndentLevel];
        const blank = next === '#' || next === '\n' || next === '\r' || (next === undefined && !this.cutAtCursor);
        const tabs = result.match?.[0].includes('\t');
        return blank || tabs ? { ...result, currIndentLevel: result.prevIndentLevel } : result;
    }

    protected override indentMatcher(text: string, offset: number, tokens: IToken[], groups: Record<string, IToken[]>): ReturnType<CustomPatternMatcherFunc> {
        const previous = this.indentationStack.at(-1)!;
        const match = super.indentMatcher(text, offset, tokens, groups);
        if (!match) {
            return match;
        }
        const head = lineStart(tokens, tokens.length - 2);
        this.blockIsList.push(nameOf(tokens, head) === 'VARIABLE' && nameOf(tokens, head + 1) === '[');
        const width = match[0].length - previous;
        if (width !== INDENT_WIDTH) {
            this.report(text, offset, match[0].length, `a block is indented by ${INDENT_WIDTH} spaces, not ${width}`);
        }
        return match;
    }

    protected override dedentMatcher(text: string, offset: number, tokens: IToken[], groups: Record<string, IToken[]>): ReturnType<CustomPatternMatcherFunc> {
        // the first matcher tried at the start of a line: tabs are reported here, once
        if (this.isStartOfLine(text, offset)) {
            const tabs = matchAt(tabIndentation, text, offset);
            if (tabs) {
                this.report(text, offset, tabs[1].length, 'a line is indented with spaces, not tabs');
            }
        }
        const reported = this.diagnostics.length;
        const match = super.dedentMatcher(text, offset, tokens, groups);
        if (this.diagnostics.length > reported) {
            this.diagnostics.at(-1)!.message = 'a line is indented like the block it belongs to, this one like none';
        }
        this.blockIsList.length = this.indentationStack.length - 1;
        return match;
    }

    override flushRemainingDedents(text: string): IToken[] {
        this.blockIsList = [];
        return super.flushRemainingDedents(text);
    }

    private report(text: string, offset: number, length: number, message: string): void {
        this.diagnostics.push({ severity: 'error', message, offset, length, line: this.getLineNumber(text, offset), column: 1 });
    }
}

function nameOf(tokens: IToken[], index: number): string {
    return tokens[index]?.tokenType.name ?? '';
}

function startsLine(tokens: IToken[], index: number): boolean {
    return index === 0 || LINE_BREAK_TOKENS.has(nameOf(tokens, index - 1));
}

function lineStart(tokens: IToken[], index: number): number {
    while (index > 0 && !startsLine(tokens, index)) {
        index--;
    }
    return index;
}

function startsFeatureLine(tokens: IToken[], index: number): boolean {
    const afterDefinitionName = nameOf(tokens, index - 1) === ':' && nameOf(tokens, index - 2) === 'VARIABLE' && startsLine(tokens, index - 2);
    return startsLine(tokens, index) || afterDefinitionName;
}
