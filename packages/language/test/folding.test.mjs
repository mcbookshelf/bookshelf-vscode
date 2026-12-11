import { EmptyFileSystem } from 'langium';
import { parseHelper } from 'langium/test';
import { describe, expect, it } from 'vitest';
import { createBsdocServices } from '../src/index.ts';

const services = createBsdocServices(EmptyFileSystem).Bsdoc;
const parse = parseHelper(services);

let count = 0;

const foldingsOf = async (text) => {
    const doc = await parse(text, { documentUri: `file:///${count++}/modules/example/module.bs` });
    const ranges = await services.lsp.FoldingRangeProvider.getFoldingRanges(doc, { textDocument: { uri: doc.textDocument.uri } });
    return ranges.map(range => `${range.startLine + 1}-${range.endLine + 1}`).sort((a, b) => parseInt(a) - parseInt(b));
};

describe('folding', () => {
    it('folds a definition, a feature, a line and a field over their blocks, from line to line', async () => {
        const text = [
            '$point: struct',
            '  x: int',
            '  y: int',
            '',
            'feature function run > doc',
            '  input storage',
            '    a: struct',
            '      b: int',
            '  output success',
        ].join('\n');
        expect(await foldingsOf(text)).toEqual(['1-3', '5-9', '6-8', '7-8']);
    });

    it('ends a fold at the last line of its block, not at the blank lines and comments after it', async () => {
        expect(await foldingsOf(`$point: struct\n  x: int\n\n# a comment\n\n$other: int\n`)).toEqual(['1-2']);
    });

    it('folds nothing on one line', async () => {
        expect(await foldingsOf(`$t: int\nfeature function run > doc\n`)).toEqual([]);
    });
});
