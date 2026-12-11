import { EmptyFileSystem } from 'langium';
import { SemanticTokensDecoder } from 'langium/lsp';
import { parseHelper } from 'langium/test';
import { describe, expect, it } from 'vitest';
import { createBsdocServices } from '../src/index.ts';

const services = createBsdocServices(EmptyFileSystem).Bsdoc;
const parse = parseHelper(services);
const provider = services.lsp.SemanticTokenProvider;

let count = 0;

const tokensOf = async (text) => {
    const doc = await parse(text, { documentUri: `file:///${count++}/modules/example/module.bs` });
    const tokens = await provider.semanticHighlight(doc, { textDocument: { uri: doc.textDocument.uri } });
    return SemanticTokensDecoder.decode(tokens, provider.tokenTypes, doc).map(token => `${token.text}: ${token.tokenType}`);
};

describe("'$' names", () => {
    it("marks the name of a definition and of its uses, without the '$'", async () => {
        expect(await tokensOf(`$t: int\n$lines:\n  @position\nfeature function run\n  $lines\n  input storage: $t\n`))
            .toEqual(['t: parameter', 'lines: parameter', 'lines: parameter', 't: parameter']);
    });

    it('marks the attributes of a type', async () => {
        expect(await tokensOf(`$id: #[id="block"] string\n$ids: #[id="item"] [$id]\n`))
            .toEqual(['id: parameter', '#[id="block"]: decorator', 'ids: parameter', '#[id="item"]: decorator', 'id: parameter']);
    });
});

describe('lists', () => {
    it("marks the items, and a 'key: text' line under a list as a property", async () => {
        expect(await tokensOf(`$axis[x, y]:\n  nth: first\n`)).toEqual(['axis: parameter', 'x: enumMember', 'y: enumMember', 'nth: property', 'first: string']);
    });

    it("leaves the same line under a struct to the TextMate grammar, as a field", async () => {
        expect(await tokensOf(`$s: struct\n  nth: int\n`)).toEqual(['s: parameter']);
    });

    it("marks a list and its key in braces, in an id, a doc and a metadata value, the braces left out", async () => {
        expect(await tokensOf(`$axis[x]:\n  nth: first\nfeature function get/\${axis} > the \${axis.nth} one\n  since \${axis.nth}\n`))
            .toEqual(['axis: parameter', 'x: enumMember', 'nth: property', 'first: string', 'axis: parameter', 'axis: parameter', 'nth: property', 'axis: parameter', 'nth: property']);
    });

    it("leaves a name which is not a list, and a list without braces, as text", async () => {
        expect(await tokensOf(`$axis[x]\nfeature function get > the \${nope} and $axis side\n`)).toEqual(['axis: parameter', 'x: enumMember']);
    });
});
