import { EmptyFileSystem } from 'langium';
import { parseHelper } from 'langium/test';
import { describe, expect, it } from 'vitest';
import { createBsdocServices } from '../src/index.ts';
import { samples } from './samples.mjs';

const parse = parseHelper(createBsdocServices(EmptyFileSystem).Bsdoc);

let count = 0;
const uri = (path = 'modules/example/module.bs') => `file:///${count++}/${path}`;

const errorsOf = (doc) => [...doc.parseResult.lexerErrors, ...doc.parseResult.lexerReport.diagnostics, ...doc.parseResult.parserErrors].map(e => e.message);
const parseValid = async (text, path) => {
    const doc = await parse(text, { documentUri: uri(path) });
    expect(errorsOf(doc), text).toEqual([]);
    return doc.parseResult.value;
};
const parses = async (text) => errorsOf(await parse(text, { documentUri: uri() })).length === 0;
const indentationErrors = async (text) => (await parse(text, { documentUri: uri() })).parseResult.lexerReport.diagnostics.map(e => `${e.line}: ${e.message}`);

const propertyOf = (module, key) => module.head.findLast(item => item.$type === 'Property' && item.key === key)?.value;
const metadataOf = (node, key) => (node.head ?? node.body).findLast(item => item.$type === 'Metadata' && item.key === key);
const definition = (module, name) => module.head.find(item => item.$type === 'Definition' && item.name === name);
const types = (items) => items.map(item => item.$type);

const header = `> An example module.

name Example
slug example
version 5.0.0
`;

describe('the samples', () => {
    it.each(samples)('$file parses', async ({ text, path }) => {
        expect((await parseValid(text, path)).head.length).toBeGreaterThan(0);
    });
});

describe('the head: the doc of the module, then a word and its value', () => {
    it('reads the description', async () => {
        expect((await parseValid(`> desc\n`)).description).toBe('desc');
        expect((await parseValid(`# a comment\n\n> desc\n`)).description, 'comment and blank lines before the description').toBe('desc');
        expect((await parseValid(`\n> desc\n`)).description, 'a leading blank line').toBe('desc');
        expect((await parseValid(`  # an indented comment\n> desc\n`)).description, 'an indented comment opens no block').toBe('desc');
        expect((await parseValid(``)).description, 'an empty file').toBeUndefined();
        expect((await parseValid(`name Example\n`)).description, 'no description').toBeUndefined();
    });

    it('reads a property value as free text', async () => {
        const module = await parseValid(`${header}tags runtime, datapack-only
weak_dependencies example.log, example.block
documentation https://example.com/docs/module.html
name input storage: struct > 1..2, and "quotes" too! # not a comment
`);
        expect(propertyOf(module, 'tags')).toBe('runtime, datapack-only');
        expect(propertyOf(module, 'weak_dependencies')).toBe('example.log, example.block');
        expect(propertyOf(module, 'documentation')).toBe('https://example.com/docs/module.html');
        expect(propertyOf(module, 'name'), 'free text holds anything').toBe('input storage: struct > 1..2, and "quotes" too! # not a comment');
        expect(propertyOf(await parseValid(`name    Some Name   \n`), 'name'), 'surrounding whitespace is not part of the value').toBe('Some Name');
        expect(propertyOf(await parseValid(`name\n`), 'name'), 'a missing value parses, validation reports it').toBeUndefined();
    });

    it('rejects what is not a word of the head and its value', async () => {
        expect(await parses(`name\nSome Name\n`), 'a value on the next line').toBe(false);
        expect(await parses(`licence MIT\n`), 'the words of the head are the ones of the language').toBe(false);
        expect(await parses(`name: Example\n`), 'the old syntax, with a colon').toBe(false);
    });

    it('reads the metadata', async () => {
        const module = await parseValid(`${header}authors Alice, Bob
contributors Carol
since 2022/04/14 1.18.2
deprecated
experimental
`);
        expect(metadataOf(module, 'authors').value).toBe('Alice, Bob');
        expect(metadataOf(module, 'contributors').value).toBe('Carol');
        expect(metadataOf(module, 'since').value).toBe('2022/04/14 1.18.2');
        expect(metadataOf(module, 'deprecated').value).toBeUndefined();
        expect(metadataOf(module, 'experimental')).toBeTruthy();
        expect(await parses(`deprecated true\n`), "'deprecated' takes no value").toBe(false);
    });
});

describe('line ends, comments and docs', () => {
    it('parses line ends, blank lines and comments', async () => {
        expect(await parses(`> desc\nname Example`), 'the last line needs no line break').toBe(true);
        expect(await parses(`> desc\nname Example\n# trailing comment`), 'a trailing comment line without a line break').toBe(true);
        expect(await parses(`> desc\n\n\n   \nname Example\n\n`), 'blank lines, some holding spaces').toBe(true);
        expect(await parses(`> desc\r\nname Example\r\nfeature function a\r\n  since 2022/04/14 1.18.2\r\n  input arguments\r\n    a: int\r\n`), 'windows line ends').toBe(true);
        expect(await parses(`> desc\n  # indented comment\nname Example\n`), 'an indented comment line').toBe(true);
        expect(await parses(`${header}feature function a\n  @position\n      # a comment deeper than the block\n  @rotation\n# and one less deep\n  @dimension\n`), 'a comment opens and closes no block').toBe(true);
        expect(await parses(`${header}feature function a\n  input arguments\n    a: int`), 'the blocks left open at the end of the file are closed').toBe(true);
        expect(await parses(`> desc\n$x: int # not a comment\n`), 'a comment never follows code').toBe(false);
    });

    it('reads a doc at the end of its line, on the next line, or as the first line of the block', async () => {
        const module = await parseValid(`${header}$a: int > same line
$b: int
> next line
$c: int

> after a blank line
$d: int > first
  > second
  >   third, trimmed
$e: int > with # inside
$f: struct
  > the first line of the block
  x: int
$g: struct > on the line

  > and again as the first line of the block: one doc
  x: int
$h: int > a paragraph
>
> and another
$lines:
  > lines take their doc as the first line of their block
  @position
`);
        expect(definition(module, 'a').description).toBe('same line');
        expect(definition(module, 'b').description).toBe('next line');
        expect(definition(module, 'c').description).toBe('after a blank line');
        expect(definition(module, 'd').description).toBe('first\nsecond\nthird, trimmed');
        expect(definition(module, 'e').description).toBe('with # inside');
        expect(definition(module, 'f').description).toBe('the first line of the block');
        expect(definition(module, 'f').body.length).toBe(1);
        expect(definition(module, 'g').description).toBe('on the line\nand again as the first line of the block: one doc');
        expect(definition(module, 'h').description, "a '>' alone makes a new paragraph").toBe('a paragraph\n\nand another');
        expect(definition(module, 'lines').description).toBe('lines take their doc as the first line of their block');
    });

    it('rejects a doc out of place', async () => {
        expect(await parses(`${header}$a: int\n  > a doc is not a block: this line has none\n`), 'an indented doc needs a block').toBe(false);
        expect(await parses(`${header}$lines: > doc\n  @position\n`), 'lines have no type to follow the colon').toBe(false);
    });
});

describe("'$' definitions: a type, a struct, lines or a list, one namespace", () => {
    it('reads each kind of definition', async () => {
        const module = await parseValid(`${header}$block: #[id="block"] string > a type
$union: #[id="block"] string | struct > a type holding a struct
  id: #[id="block"] string
  properties?: #[as=mcdoc:block_states[[id]]] struct
$position: struct
  x: int > a struct
  y: int
  z: int
$ray:
  contributors Bob
  @position > lines
  input arguments
    max_distance?: number
  output success
  $more
$more:
  @rotation
$face[bottom, east, north, south, top, west]
$flag[1, 2, 4, 8]
$axis[x]:
  nth: first
  since: 2025/01/25 1.21.4
$axis[y, z]:
  nth: another, with a colon: and a > too
`);
        expect(definition(module, 'block').type.$type).toBe('PrimitiveType');
        expect(definition(module, 'block').description).toBe('a type');
        const union = definition(module, 'union');
        expect(union.type.$type).toBe('UnionType');
        expect(union.type.members[0].attributes).toEqual(['#[id="block"]']);
        expect(union.type.members[1].$type).toBe('StructType');
        expect(types(union.body)).toEqual(['Field', 'Field']);
        expect(union.body[1].optional).toBe(true);
        expect(union.body[1].type.attributes, 'nested brackets in an attribute').toEqual(['#[as=mcdoc:block_states[[id]]]']);
        expect(definition(module, 'position').type.$type).toBe('StructType');
        expect(definition(module, 'position').body.map(field => field.name)).toEqual(['x', 'y', 'z']);
        expect(definition(module, 'position').body[0].description).toBe('a struct');
        expect(types(definition(module, 'ray').body)).toEqual(['Metadata', 'Context', 'Slot', 'Slot', 'Paste']);
        expect(definition(module, 'ray').body[4].reference.$refText).toBe('more');
        expect(definition(module, 'face').list).toBe(true);
        expect(definition(module, 'face').items).toEqual(['bottom', 'east', 'north', 'south', 'top', 'west']);
        expect(definition(module, 'flag').items, 'numbers as items').toEqual(['1', '2', '4', '8']);
        expect(definition(module, 'axis').properties.map(p => [p.key, p.value]), 'a language word as a key').toEqual([['nth', 'first'], ['since', '2025/01/25 1.21.4']]);
        const yz = module.head.filter(item => item.name === 'axis')[1];
        expect(yz.items, 'a definition can name several items').toEqual(['y', 'z']);
        expect(yz.properties[0].value, 'the text of a property runs to the end of the line').toBe('another, with a colon: and a > too');
        expect((await parseValid(`${header}$word[since, input, struct, int, end]\n`)).head.at(-1).items, 'language words as items').toEqual(['since', 'input', 'struct', 'int', 'end']);
    });

    it("reads a name as any run of letters, digits, '_' and '-' that does not start with '-'", async () => {
        const names = ['000dd', '0d', '1d', '42', '7z-a', '00_x', '007', '01', '1-2', '_x', 'x', 'X9', 'a-b', '0', '-3', '9_', '2d-3d'];
        expect((await parseValid(`${header}$list[${names.join(', ')}]\n`)).head.at(-1).items, 'every such name is a list item').toEqual(names);
        const fields = names.filter(name => !name.startsWith('-'));
        expect((await parseValid(`${header}$size: struct\n${fields.map(name => `  ${name}: int @ 0..31 > doc\n`).join('')}`)).head.at(-1).body.map(field => field.name), 'and a field').toEqual(fields);
        expect((await parseValid(`${header}feature function a/007/2d > doc\n`)).features[0].id, 'and a segment of an id').toBe('a/007/2d');
        await parseValid(`${header}$a: int @ 0..31\n$b: [float] @ 3\n$c: float @ -1.5..1.5\n$d: int @ -5..-1\n$e: [int @ 0..40000] @ 1..\n`);
    });

    it('rejects a malformed definition', async () => {
        expect(await parses(`${header}$x[-a]\n`), "a name does not start with '-'").toBe(false);
        expect(await parses(`${header}$a: int @ 007..9\n`), 'a number has no leading zero: it is a name there').toBe(false);
        expect(await parses(`${header}$x:\n`), "'$x:' needs a type or a block").toBe(false);
        expect(await parses(`${header}$x[a]:\n`), "'$x[a]:' needs properties").toBe(false);
        expect(await parses(`${header}$x[]\n`), 'a list needs an item').toBe(false);
        expect(await parses(`${header}$x = int\n`), 'the old syntax, with an equals sign').toBe(false);
        expect(await parses(`${header}$axis-aligned: int\n`), "a '$' name holds no '-'").toBe(false);
        expect((await parseValid(`${header}$dimension: [overworld, nether, end]\n`)).head.at(-1).type.tuple, 'after a colon comes a type: this is a tuple, not a list').toBe(true);
    });

    it('reads one line written directly after the name: no line starts like a type', async () => {
        const module = await parseValid(`${header}$updated: output state > the bar is updated
$viewer: @executor: player > who looks
$dated: since 2024/01/01 1.20
$flagged: deprecated
$operands: input storage example.lib:shared in > the operands
  a: int
$alias: $viewer
$input: int
`);
        expect(types(definition(module, 'updated').body)).toEqual(['Slot']);
        expect(definition(module, 'updated').body[0].description).toBe('the bar is updated');
        expect(definition(module, 'updated').description, 'the doc is the one of the line').toBeUndefined();
        expect(definition(module, 'viewer').body[0].kind).toBe('@executor');
        expect(definition(module, 'viewer').body[0].type.name).toBe('player');
        expect(definition(module, 'dated').body[0].value).toBe('2024/01/01 1.20');
        expect(definition(module, 'flagged').body[0].key).toBe('deprecated');
        expect(definition(module, 'operands').body[0].id).toBe('example.lib:shared');
        expect(definition(module, 'operands').body[0].body.map(field => field.name)).toEqual(['a']);
        expect(definition(module, 'alias').type.$type, "a paste aside: '$a: $b' is a type").toBe('ReferenceType');
        expect(definition(module, 'input').type.name, 'a name is not a line').toBe('int');
        expect(await parses(`${header}$two: @position @rotation\n`), 'one line only').toBe(false);
    });
});

describe('features and their lines', () => {
    const feature = (body) => `${header}feature function fill_block > Fill a region.
  authors Alice
  since 2024/12/30 1.21.4
${body}`;
    const first = async (body) => (await parseValid(feature(body))).features[0];

    it('reads the lines of a feature', async () => {
        const f = await first(`  @position > position to place at
  @executor: player[]
  @state
  input arguments
    block: string
  input state > something read
  output result: int @ 0..
  output success
  $placed
`);
        expect(f.registry).toBe('function');
        expect(f.id).toBe('fill_block');
        expect(f.description).toBe('Fill a region.');
        expect(metadataOf(f, 'authors').value).toBe('Alice');
        expect(types(f.body)).toEqual(['Metadata', 'Metadata', 'Context', 'Context', 'Context', 'Slot', 'Slot', 'Slot', 'Slot', 'Paste']);
        expect(f.body[2].kind).toBe('@position');
        expect(f.body[2].description).toBe('position to place at');
        expect(f.body[3].type.$type).toBe('ArrayType');
        expect([f.body[5].role, f.body[5].kind, f.body[5].type]).toEqual(['input', 'arguments', undefined]);
        expect(f.body[5].body.map(field => field.name)).toEqual(['block']);
        expect(f.body[6].description).toBe('something read');
        expect(f.body[7].type.range.min).toBe(0);
        expect(f.body[9].reference.$refText).toBe('placed');
    });

    it('rejects a line which is not one of a feature', async () => {
        expect(await parses(`${header}feature function a\n  $local: int\n`), "a '$' definition lives before the features, not in one").toBe(false);
        expect(await parses(`${header}feature function a\n  context position\n`), "the old syntax, with 'context'").toBe(false);
        expect(await parses(`${header}feature function a\n  updated 2026/09/19 26.3\n`), "'updated' is not written").toBe(false);
    });

    it('reads the resource location and the path of a storage', async () => {
        const storage = async (line) => (await first(`  ${line}\n`)).body.at(-1);
        expect((await storage('input storage example.lib:shared args: int')).id).toBe('example.lib:shared');
        expect((await storage('input storage example.lib:shared args: int')).path).toBe('args');
        expect((await storage('output storage example.lib:data some/path: int > where the value goes')).path).toBe('some/path');
        expect((await storage('input storage in/deep: int')).path).toBe('in/deep');
        expect((await storage('input storage function/int/since: int')).path, 'language words in a path').toBe('function/int/since');
        expect((await storage('input storage: int')).path).toBeUndefined();
        expect((await storage('output storage count: int')).id, 'a name and a colon are not a resource location').toBeUndefined();
        expect((await storage('input storage example:shared args: int')).id, 'a namespace without a dot').toBe('example:shared');
        expect((await storage('output storage count:int')).id, 'a colon followed by a word is a resource location: a type comes after a space').toBe('count:int');
    });

    it('reads the id of a feature', async () => {
        const idOf = async (line) => (await parseValid(`${header}${line}\n`)).features[0].id;
        expect(await idOf('feature function example:fill > doc'), 'a namespaced feature id').toBe('example:fill');
        expect(await idOf('feature function int > doc'), 'a language word as a feature id').toBe('int');
        expect(await idOf('feature predicate get_entity/living > doc'), 'a path as a feature id').toBe('get_entity/living');
        expect(await idOf('feature predicate flag/1 > doc'), 'a number as a path segment').toBe('flag/1');
        expect(await idOf('feature context_float_provider ${point}/${axis} > doc'), 'lists as path segments').toBe('${point}/${axis}');
        expect(await idOf('feature function play_${sound}_sound > doc'), 'a list inside a name').toBe('play_${sound}_sound');
        expect(await idOf('feature function get/$axis > doc'), 'a list without braces parses, for validation to report it').toBe('get/$axis');
    });

    it('reads the doc of a feature and the features that follow', async () => {
        expect((await parseValid(`${header}feature function fill\n  > doc as the first line of the block\n  since 2024/12/30 1.21.4\n`)).features[0].description).toBe('doc as the first line of the block');
        expect((await parseValid(`${header}feature function fill\n> doc on the next line\n  since 2024/12/30 1.21.4\n`)).features[0].body.length).toBe(1);
        expect((await parseValid(`${header}feature function fill\n  > a doc and nothing else\n`)).features[0].description).toBe('a doc and nothing else');
        expect((await parseValid(`${header}feature function a\nfeature function b\nfeature predicate a\n`)).features.map(f => f.id)).toEqual(['a', 'b', 'a']);
        expect(await parses(`${header}feature function a @state > doc\n`), 'a line needs its own line').toBe(false);
        expect(await parses(`${header}feature function a > doc @state\n`), 'a doc swallows its line').toBe(true);
        expect(await parses(`${header}feature function_tag a\n`), 'a function tag is not a registry').toBe(false);
    });

    it("reads fields indented under a line, with 'struct' when something else is on the line", async () => {
        const structs = (await first(`  input arguments
    run: string > command to run at each point
    limits: struct
      batch?: int @ 1.. > blocks placed each tick
    region: struct > region to fill
      from: $position
      to: $position
    points: [struct] @ 2.. > points of the path, in order
      at: $position
      wait?: int @ 0..
    speed: struct | number > blocks per tick
      min: number
      max: number
    empty: struct
    $position
`)).body.at(-1).body;
        expect(types(structs)).toEqual(['Field', 'Field', 'Field', 'Field', 'Field', 'Field', 'Paste']);
        expect(structs[1].type.$type).toBe('StructType');
        expect(structs[1].body[0].optional).toBe(true);
        expect(structs[2].type.$type).toBe('StructType');
        expect(structs[2].description).toBe('region to fill');
        expect(structs[2].body[0].type.$type).toBe('ReferenceType');
        expect(structs[3].type.$type).toBe('ListType');
        expect(structs[3].type.range.min).toBe(2);
        expect(structs[3].body.length).toBe(2);
        expect(structs[4].type.$type).toBe('UnionType');
        expect(structs[5].body.length, "'struct' with no field under it is an empty struct").toBe(0);
    });

    it('indents by two spaces per level, with no tabs', async () => {
        expect(await indentationErrors(feature(`  input arguments\n      a: int\n`))).toEqual(['10: a block is indented by 2 spaces, not 4']);
        expect(await indentationErrors(feature(`  input arguments\n   a: int\n`))).toEqual(['10: a block is indented by 2 spaces, not 1']);
        expect(await indentationErrors(feature(`  input arguments\n\ta: int\n`))).toEqual(['10: a line is indented with spaces, not tabs']);
        expect(await indentationErrors(feature(`  input arguments\n    a: int\n   b: int\n`))).toEqual(['11: a line is indented like the block it belongs to, this one like none']);
        expect(await indentationErrors(feature(`  input arguments\n    a: struct\n      b: int\n  output success\n`)), 'a line may close several blocks').toEqual([]);
    });
});

describe('a language word is a name wherever a colon follows it', () => {
    it('reads such a word as a field, and without a colon as a line', async () => {
        const module = await parseValid(`${header}$words: struct
  since: int
  since?: int
  input: int
  output: struct
    storage: int
  name: string
  authors: string
  deprecated: boolean
  feature: int
  struct: struct
  1: int
$lines:
  since 2022/04/14 1.18.2
  input storage: int
  deprecated
`);
        expect(types(definition(module, 'words').body)).toEqual(new Array(10).fill('Field'));
        expect(definition(module, 'words').body.map(field => field.name)).toEqual(['since', 'since', 'input', 'output', 'name', 'authors', 'deprecated', 'feature', 'struct', '1']);
        expect(types(definition(module, 'lines').body)).toEqual(['Metadata', 'Slot', 'Metadata']);
    });

    it("parses a field under a bare '$name:', for validation to ask for '$name: struct'", async () => {
        expect(types(definition(await parseValid(`${header}$mixed:\n  since: int\n  since 2022/04/14 1.18.2\n`), 'mixed').body)).toEqual(['Field', 'Metadata']);
    });
});

describe('types', () => {
    const typed = async (type) => (await parseValid(`${header}$t: ${type}\n`)).head.at(-1).type;
    const bounds = async (type) => typed(type).then(t => [t.range.min, t.range.operator, t.range.max]);

    it('reads a range', async () => {
        expect((await typed('int @ 0..15')).range.min).toBe(0);
        expect((await typed('int @ 0..15')).range.max).toBe(15);
        expect((await typed('int @ 3')).range.value).toBe(3);
        expect((await typed('int @ ..3')).range.min).toBeUndefined();
        expect((await typed('int @ -3..')).range.min).toBe(-3);
        expect((await typed('double @ 0.5..1.')).range.max, "'1.' is a float").toBe(1);
        expect((await typed('double @ .5..')).range.min).toBe(0.5);
    });

    it("excludes a bound with a '<' on its side", async () => {
        expect(await bounds('number @ 0<..1')).toEqual([0, '<..', 1]);
        expect(await bounds('number @ 0..<1')).toEqual([0, '..<', 1]);
        expect(await bounds('number @ 0<..<1')).toEqual([0, '<..<', 1]);
        expect(await bounds('number @ 0<..')).toEqual([0, '<..', undefined]);
        expect(await bounds('number @ ..<1')).toEqual([undefined, '..<', 1]);
        expect(await parses(`${header}$t: number @ 0..<\n`), "'..<' needs a maximum").toBe(false);
        expect(await parses(`${header}$t: number @ <..1\n`), "'<..' needs a minimum").toBe(false);
    });

    it('reads lists, tuples and arrays', async () => {
        expect((await typed('[string]')).tuple).toBe(false);
        expect((await typed('[string] @ 2..')).range.min).toBe(2);
        expect((await typed('[[number] @ 1..3] @ 2..')).elements[0].range.max, 'a list of lists').toBe(3);
        expect((await typed('[int, string]')).tuple).toBe(true);
        expect((await typed('[int,]')).elements.length, 'a one element tuple').toBe(1);
        expect((await typed('int[]')).$type).toBe('ArrayType');
        expect((await typed('int[] @ 3')).range.value).toBe(3);
        expect((await typed('int @ 0..1 [] @ 3')).element.range.max, 'a value range then a size').toBe(1);
        expect((await typed('#[x] int[] @ 3')).attributes, 'an attribute applies to the array as a whole').toEqual(['#[x]']);
        expect((await typed('player[] | entity')).$type, 'an executor array in a union').toBe('UnionType');
        expect(await parses(`${header}$t: string[]\n`), "only int, byte, long, entity and player take '[]'").toBe(false);
        expect(await parses(`${header}$t: xyz[]\n`), "'xyz' takes no '[]'").toBe(false);
        expect(await parses(`${header}$t: int[][]\n`), 'arrays do not nest').toBe(false);
        expect(await parses(`${header}$t: entity @ 1 []\n`), 'an entity element takes no range').toBe(false);
    });

    it('reads unions, references, structs and mcdoc types', async () => {
        expect((await typed('int | string | boolean')).members.length, 'a flat union').toBe(3);
        expect((await typed('$other')).$type).toBe('ReferenceType');
        expect((await typed('#[x] $other')).attributes[0]).toBe('#[x]');
        expect((await typed('struct')).$type).toBe('StructType');
        expect((await typed('#[x] struct')).attributes).toEqual(['#[x]']);
        expect((await typed('::java::util::text::Text')).$type).toBe('McdocType');
        expect((await typed('::java::util::text::Text')).path, 'the path of an mcdoc type, kept verbatim').toBe('::java::util::text::Text');
        expect((await typed('#[x] ::java::util::text::Text')).attributes[0]).toBe('#[x]');
        expect((await typed('[::a::B | [::a::B, ::a::B]] @ 1..15')).elements[0].members.length, 'mcdoc types in a list, a tuple and a union').toBe(2);
        expect((await typed('#[match_regex="^(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[dst])?$"] string | int')).members.length, 'an attribute holding brackets').toBe(2);
        expect(await parses(`${header}$t: {\n  a: int\n}\n`), 'the old syntax, with braces').toBe(false);
    });
});
