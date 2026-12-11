// Langium only completes keywords and cross-references, so anything worth proposing has to be
// one of the two rather than a terminal.
import { EmptyFileSystem } from 'langium';
import { expectCompletion } from 'langium/test';
import { describe, expect, it } from 'vitest';
import { createBsdocServices } from '../src/index.ts';

const completion = expectCompletion(createBsdocServices(EmptyFileSystem).Bsdoc);

const header = `> An example module.

name Example
slug example
version 5.0.0
`;

const proposalsAt = async (text) => {
    let labels;
    await completion({ text, index: 0, assert: (completions) => { labels = completions.items.map(item => item.label); } });
    return labels.sort();
};
const firstEditAt = async (text) => {
    let edit;
    await completion({ text, index: 0, assert: (completions) => { edit = completions.items[0].textEdit; } });
    return edit;
};

const HEAD = ['documentation', 'name', 'slug', 'tags', 'version', 'weak_dependencies'];
const METADATA = ['authors', 'contributors', 'deprecated', 'experimental', 'since'];
const CONTEXTS = ['@dimension', '@executor', '@position', '@rotation', '@state'];
const REGISTRIES = ['block_tag', 'context_float_provider', 'context_int_provider', 'entity_type_tag', 'function', 'loot_table', 'predicate', 'structure'];
const DATA = ['any', 'boolean', 'byte', 'double', 'float', 'int', 'long', 'number', 'short', 'string', 'struct'];
const FUNCTION_LINES = [...CONTEXTS, ...METADATA, 'input', 'output'].sort();

const inFeature = (lines, registry = 'function') => `${header}feature ${registry} f > doc
  authors A
  since 2022/11/14 1.18.2
${lines}`;

describe('the lines of the file', () => {
    it("proposes a word of the head or 'feature', then a registry, then nothing for the free id", async () => {
        expect(await proposalsAt(`${header}<|>`)).toEqual([...HEAD, ...METADATA, 'feature'].sort());
        expect(await proposalsAt(`${header}feature <|>`)).toEqual(REGISTRIES);
        expect(await proposalsAt(`${header}feature function <|>`)).toEqual([]);
    });

    it('proposes nothing for the value of a property, which is free text', async () => {
        expect(await proposalsAt(`${header}tags <|>`)).toEqual([]);
    });
});

describe('the lines of a feature', () => {
    it('proposes metadata, and what its registry takes', async () => {
        expect(await proposalsAt(inFeature('  <|>'))).toEqual(FUNCTION_LINES);
        expect(await proposalsAt(inFeature('  <|>', 'block_tag'))).toEqual(METADATA);
        expect(await proposalsAt(`${header}feature function f > doc\n  <|>`), 'the first line of a feature').toEqual(FUNCTION_LINES);
        expect(await proposalsAt(`${header}feature function f\n  <|>`), 'without a doc').toEqual(FUNCTION_LINES);
        expect(await proposalsAt(inFeature('  @position\n  output success\n  <|>')), 'after lines without a doc').toEqual(FUNCTION_LINES);
    });

    it('proposes only a feature at the start of a line, which closes the feature', async () => {
        expect(await proposalsAt(inFeature('<|>'))).toEqual(['feature']);
        expect(await proposalsAt(inFeature('  input arguments\n    a: int\n<|>'))).toEqual(['feature']);
        expect(await proposalsAt(inFeature('  input arguments\n    a: int\n  <|>')), 'back in the feature').toEqual(FUNCTION_LINES);
    });

    it("proposes after 'input' or 'output' only the kinds the registry takes there", async () => {
        expect(await proposalsAt(inFeature('  input <|>'))).toEqual(['arguments', 'macro', 'state', 'storage']);
        expect(await proposalsAt(inFeature('  output <|>'))).toEqual(['result', 'state', 'storage', 'success']);
        expect(await proposalsAt(inFeature('  output <|>', 'predicate'))).toEqual(['success']);
        expect(await proposalsAt(inFeature('  input <|>', 'loot_table'))).toEqual(['state', 'storage']);
        expect(await proposalsAt(inFeature('  output s<|>'))).toEqual(['state', 'storage', 'success']);
    });

    it('proposes nothing for a storage path, which is a free name', async () => {
        expect(await proposalsAt(inFeature('  input storage <|>'))).toEqual([]);
        expect(await proposalsAt(inFeature('  input storage example.lib:shared <|>'))).toEqual([]);
    });
});

describe('types', () => {
    it("proposes after a colon only the types the line takes, not the '[' which opens a list", async () => {
        expect(await proposalsAt(inFeature('  input storage: <|>'))).toEqual(DATA);
        expect(await proposalsAt(inFeature('  @position: <|>'))).toEqual(['entity', 'player', 'xyz']);
        expect(await proposalsAt(inFeature('  @rotation: <|>'))).toEqual(['entity', 'player', 'xy']);
        expect(await proposalsAt(inFeature('  @executor: <|>'))).toEqual(['entity', 'player']);
        expect(await proposalsAt(inFeature('  @dimension: <|>'))).toEqual(['any', 'end', 'nether', 'overworld']);
        expect(await proposalsAt(inFeature('  output result: <|>'))).toEqual(['float', 'int']);
        expect(await proposalsAt(inFeature('  @executor: player | <|>'))).toEqual(['entity', 'player']);
    });

    it('proposes data for a field whatever the line, and nothing for its free name', async () => {
        expect(await proposalsAt(inFeature('  input macro\n    p: <|>'))).toEqual(DATA);
        expect(await proposalsAt(inFeature('  input macro\n    <|>'))).toEqual([]);
        expect(await proposalsAt(inFeature('  input storage\n    p: [<|>'))).toEqual(DATA);
        expect(await proposalsAt(inFeature('  input storage\n    p: #[id="block"] <|>'))).toEqual(DATA);
        expect(await proposalsAt(inFeature('  input storage\n    p: struct\n      q: <|>'))).toEqual(DATA);
    });

    it('proposes any type for a definition, or one line written after its name, and fields or lines in its block', async () => {
        expect(await proposalsAt(`${header}$v: <|>`)).toEqual([...DATA, 'end', 'entity', 'nether', 'overworld', 'player', 'xy', 'xyz', ...CONTEXTS, ...METADATA, 'input', 'output'].sort());
        expect(await proposalsAt(`${header}$v: output <|>`)).toEqual(['arguments', 'macro', 'result', 'state', 'storage', 'success']);
        expect(await proposalsAt(`${header}$v: @position: <|>`)).toEqual(['entity', 'player', 'xyz']);
        expect(await proposalsAt(`${header}$v:\n  <|>`)).toEqual(FUNCTION_LINES);
    });

    it('proposes nothing for the text of a list property', async () => {
        expect(await proposalsAt(`${header}$v[a]:\n  key: <|>`)).toEqual([]);
    });
});

describe("'$' definitions", () => {
    const definitions = `${header}$my_type: string > doc
$my_struct: struct
  x: int
$my_lines:
  @position > doc
$my_list[a, b]
`;

    it('proposes the definitions which fit: types and structs as a type, lines among lines, structs among fields', async () => {
        expect(await proposalsAt(definitions + inFeature('  input storage: $<|>'))).toEqual(['$my_struct', '$my_type']);
        expect(await proposalsAt(definitions + inFeature('  input storage: $my_s<|>'))).toEqual(['$my_struct']);
        expect(await proposalsAt(definitions + inFeature('  input storage\n    p: $<|>'))).toEqual(['$my_struct', '$my_type']);
        expect(await proposalsAt(definitions + inFeature('  $<|>'))).toEqual(['$my_lines']);
        expect(await proposalsAt(definitions + inFeature('  input storage\n    $<|>'))).toEqual(['$my_struct']);
        expect(await proposalsAt(definitions + inFeature('  input storage\n    p: int\n    $<|>'))).toEqual(['$my_struct']);
        expect(await proposalsAt(definitions + inFeature('  input storage\n    p: int\n  $<|>'))).toEqual(['$my_lines']);
        expect(await proposalsAt(definitions + `$other: struct\n  y: int\n  $<|>`)).toEqual(['$my_struct']);
        expect(await proposalsAt(definitions + `$other:\n  @rotation\n  $<|>`)).toEqual(['$my_lines']);
    });

    it("replaces the '$' already typed", async () => {
        const edit = await firstEditAt(definitions + inFeature('  $<|>'));
        const range = edit.range ?? edit.replace;
        expect(edit.newText).toBe('$my_lines');
        expect(range.end.character - range.start.character, "the '$' is replaced, not doubled").toBe(1);
    });
});

describe('lists', () => {
    const lists = `${header}$axis[x]:\n  side: west\n$axis[y]:\n  side: bottom\n  nth: second\n$point[a]\n`;

    it("proposes after '${' every list in the id, and only the lists of the id in a text of the feature", async () => {
        expect(await proposalsAt(lists + 'feature function get/${<|>')).toEqual(['${axis}', '${point}']);
        expect(await proposalsAt(lists + 'feature function get_${a<|>_side')).toEqual(['${axis}', '${point}']);
        expect(await proposalsAt(lists + 'feature function get/${axis} > the ${<|>')).toEqual(['${axis}']);
        expect(await proposalsAt(lists + 'feature function get/${axis}\n  since ${<|>')).toEqual(['${axis}']);
        expect(await proposalsAt(lists + 'feature function get/${axis}\n  output result: int > the ${<|>')).toEqual(['${axis}']);
        expect(await proposalsAt(lists + 'feature function get > the ${<|>')).toEqual([]);
    });

    it("proposes after '${list.' the keys its items give", async () => {
        expect(await proposalsAt(lists + 'feature function get/${axis} > the ${axis.<|>')).toEqual(['${axis.nth}', '${axis.side}']);
    });

    it("replaces the whole '${...}', its closing brace included", async () => {
        const edit = await firstEditAt(lists + 'feature function get/${axis} > the ${ax<|>} side');
        expect(edit.newText).toBe('${axis}');
        expect(edit.range.end.character - edit.range.start.character, "'${ax}' is replaced, not followed by a second '}'").toBe('${ax}'.length);
    });
});
