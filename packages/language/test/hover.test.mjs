import { EmptyFileSystem } from 'langium';
import { parseHelper } from 'langium/test';
import { describe, expect, it } from 'vitest';
import { createBsdocServices } from '../src/index.ts';

const services = createBsdocServices(EmptyFileSystem).Bsdoc;
const parse = parseHelper(services);

let count = 0;

const hoverAt = async (text) => {
    const offset = text.indexOf('<|>');
    const doc = await parse(text.replace('<|>', ''), { documentUri: `file:///${count++}/modules/example/module.bs` });
    const params = { textDocument: { uri: doc.textDocument.uri }, position: doc.textDocument.positionAt(offset) };
    return (await services.lsp.HoverProvider.getHoverContent(doc, params))?.contents.value;
};
const code = (text) => '```bs\n' + text + '\n```';

describe('definitions', () => {
    it('shows a type with its doc, on its name and where it is used', async () => {
        const text = (cursor) => `$size: int @ 0.. > a size\nfeature function run\n  input storage: $si${cursor}ze\n`;
        expect(await hoverAt(`$si<|>ze: int @ 0.. > a size\n`)).toBe(code('$size: int @ 0..') + '\n\na size');
        expect(await hoverAt(text('<|>'))).toBe(code('$size: int @ 0..') + '\n\na size');
    });

    it('shows a struct as written, without the docs of its fields', async () => {
        expect(await hoverAt(`$po<|>int: struct > a point\n  x: int > the x\n  y: int\n`)).toBe(code('$point: struct\n  x: int\n  y: int') + '\n\na point');
    });

    it('cuts a long block after twelve lines', async () => {
        const fields = Array.from({ length: 13 }, (_, index) => `  f${index}: int`);
        expect(await hoverAt(`$lo<|>ng: struct\n${fields.join('\n')}\n`)).toBe(code(['$long: struct', ...fields.slice(0, 11), '  ...'].join('\n')));
    });

    it('says that lines are pasted in a feature', async () => {
        expect(await hoverAt(`$com<|>mon:\n  @position > where\n`)).toBe(code('$common:\n  @position') + '\n\nLines pasted in a feature.');
    });

    it('shows the items of a list and the keys they give', async () => {
        expect(await hoverAt(`$ax<|>is[x]:\n  nth: first\n$axis[y]\n`)).toBe(code('$axis[x, y]') + '\n\nProperties: `nth`');
        expect(await hoverAt(`$fa<|>ce[bottom, top]\n`)).toBe(code('$face[bottom, top]'));
    });
});

describe('features', () => {
    it('shows the id, the doc and the metadata', async () => {
        const text = `feature function r<|>un > Run it.\n  authors Alice\n  contributors Bob\n  since 2024/01/01 1.20.4\n  deprecated\n  experimental\n`;
        expect(await hoverAt(text)).toBe(code('feature function run') + '\n\nRun it.\n\nAuthors: Alice\n\nContributors: Bob\n\nSince: 2024/01/01 1.20.4\n\nDeprecated.\n\nExperimental.');
    });

    it('shows the metadata a feature inherits', async () => {
        expect(await hoverAt(`authors Alice\n$dated: since 2024/01/01 1.20.4\nfeature function r<|>un\n  $dated\n`)).toBe(code('feature function run') + '\n\nAuthors: Alice\n\nSince: 2024/01/01 1.20.4');
    });

    it('lists what a repeated feature becomes, up to twelve paths', async () => {
        expect(await hoverAt(`$axis[x, y]\nfeature function g<|>et/\${axis}\n`)).toBe(code('feature function get/${axis}') + '\n\nRepeated as: `get/x`, `get/y`');
        const items = Array.from({ length: 14 }, (_, index) => `i${index}`);
        const paths = items.slice(0, 12).map(item => `\`get/${item}\``).join(', ');
        expect(await hoverAt(`$many[${items.join(', ')}]\nfeature function g<|>et/\${many}\n`)).toBe(code('feature function get/${many}') + `\n\nRepeated as: ${paths}, and 2 more`);
    });
});

describe('lines and fields', () => {
    it('shows a context with its type, the default one when none is written', async () => {
        expect(await hoverAt(`feature function run\n  @posi<|>tion > where it happens\n`)).toBe(code('@position: xyz') + '\n\nwhere it happens');
        expect(await hoverAt(`feature function run\n  @exec<|>utor: player | entity\n`)).toBe(code('@executor: player | entity'));
    });

    it('shows a storage with its target and path', async () => {
        expect(await hoverAt(`feature function run\n  output sto<|>rage example.lib:shared out/value: int > the value\n`))
            .toBe(code('output storage example.lib:shared out/value: int') + '\n\nthe value');
    });

    it('shows the type of a result as the registry gives it', async () => {
        expect(await hoverAt(`feature context_float_provider run\n  output res<|>ult\n`)).toBe(code('output result: float'));
    });

    it('shows a field, optional or not', async () => {
        expect(await hoverAt(`$s: struct\n  ma<|>ybe?: boolean > a flag\n`)).toBe(code('maybe?: boolean') + '\n\na flag');
    });

    it('shows the line when the cursor is on a word inside it, such as its type', async () => {
        expect(await hoverAt(`feature function run\n  output result: i<|>nt @ 0..\n`)).toBe(code('output result: int @ 0..'));
    });
});

describe("lists in a text: '${list}' and '${list.key}'", () => {
    const lists = `$axis[x]:\n  nth: first\n$axis[y]\n`;

    it('shows the items of a list written in braces, in a doc or in the id', async () => {
        expect(await hoverAt(lists + `feature function get/\${axis} > the \${ax<|>is} side\n`)).toBe(code('${axis}') + '\n\n`x`, `y`');
        expect(await hoverAt(lists + `feature function get/\${ax<|>is}\n`)).toBe(code('${axis}') + '\n\n`x`, `y`');
    });

    it('shows the value of a key for each item', async () => {
        expect(await hoverAt(lists + `feature function get/\${axis} > the \${axis.n<|>th} one\n`)).toBe(code('${axis.nth}') + '\n\n- `x`: first\n- `y`: *not defined*');
    });

    it('shows the feature, not a list, for a name without braces', async () => {
        expect(await hoverAt(lists + `feature function get > the $ax<|>is side\n`)).toBe(code('feature function get') + '\n\nthe $axis side');
    });
});
