import { EmptyFileSystem } from 'langium';
import { parseHelper } from 'langium/test';
import { describe, expect, it } from 'vitest';
import { bracedReferencesIn, createBsdocServices, expandedPaths, itemCombinations, listsOf, substitute } from '../src/index.ts';
import { samples } from './samples.mjs';

const parse = parseHelper(createBsdocServices(EmptyFileSystem).Bsdoc);

let count = 0;
const uri = (path = 'modules/example/module.bs') => `file:///${count++}/${path}`;

const diagnosticsOf = async (text, severity, path) => {
    const doc = await parse(text, { validation: true, documentUri: uri(path) });
    expect(doc.parseResult.lexerErrors.map(e => e.message), text).toEqual([]);
    expect(doc.parseResult.parserErrors.map(e => e.message), text).toEqual([]);
    return (doc.diagnostics ?? []).filter(d => d.severity === severity).map(d => `${d.range.start.line + 1}: ${d.message}`);
};
const errorsOf = (text, path) => diagnosticsOf(text, 1, path);
const warningsOf = (text) => diagnosticsOf(text, 2);
const parseModule = async (text) => (await parse(text, { documentUri: uri() })).parseResult.value;

const expectValid = async (text) => expect(await errorsOf(text), text).toEqual([]);
const expectError = async (text, message, line) => {
    const errors = await errorsOf(text);
    if (line === undefined) {
        expect(errors.map(error => error.replace(/^\d+: /, '')), text).toEqual([message]);
    } else {
        expect(errors, text).toEqual([`${line}: ${message}`]);
    }
};

/**
 * A feature holding `lines`, then the authors and the date every feature needs: its lines come
 * right after its own line, so a line of the text is counted as it reads.
 */
const feature = (lines, registry = 'function', id = 'run', doc = 'A feature.') =>
    `feature ${registry} ${id} > ${doc}\n${lines}  authors Alice\n  since 2024/01/01 1.20.4\n`;

describe('the samples', () => {
    it.each(samples)('$file has no error and no warning', async ({ text, path }) => {
        expect([...await diagnosticsOf(text, 1, path), ...await diagnosticsOf(text, 2, path)]).toEqual([]);
    });
});

describe('the head: what the builder owns is not checked, but a word needs its value and its place', () => {
    it('accepts any tag, version and feature id, and a head missing properties', async () => {
        await expectValid(`tags Not A Tag\nversion whenever\n` + feature(``, 'function', 'other:x') + feature(``, 'function', '__private'));
        expect(await errorsOf(`name Example\n`)).toEqual([]);
    });

    it('needs a value after a word', async () => {
        expect(await errorsOf(`name\nauthors\ndeprecated\n`)).toEqual(["1: 'name' needs a value", "2: 'authors' needs a value"]);
    });

    it("writes the head before the '$' definitions", async () => {
        await expectError(`$t: int\ntags runtime\n` + feature(`  input storage: $t\n`), "'tags' is written after '$t': the head of the module comes before its '$' definitions", 2);
    });

    it('writes contributors on features or in pasted lines: in the head, nothing would clear them', async () => {
        await expectError(`contributors Bob\n` + feature(``), "'contributors' is written on features, not in the head", 1);
        await expectValid(`$helped: contributors Bob\n` + feature(`  $helped\n`) + feature(`  contributors Carol\n`, 'function', 'other'));
    });

    it('holds properties and nothing else in a bundle', async () => {
        expect(await errorsOf(`> A bundle.\nname All\nslug example-all\nversion 1.0.0\ntags runtime\ndocumentation https://example.com/docs\n`, 'bundle.bs')).toEqual([]);
        expect((await errorsOf(`name All\nweak_dependencies example.log\nauthors Alice\nsince 2024/01/01 1.20.4\n$t[a]\nfeature block_tag a/\${t}\n`, 'bundle.bs')).length).toBe(5);
    });
});

describe("'$' definitions: defined once, used by their shape", () => {
    it('accepts a type, lines and a struct used where they fit', async () => {
        await expectValid(`$block: string > doc\n` + feature(`  input storage: $block\n`));
        await expectValid(`$placed:\n  output state > doc\n` + feature(`  $placed\n`));
        await expectValid(`$position: struct\n  x: int\n` + feature(`  input arguments: $position\n  output storage: [$position]\n  input storage\n    $position\n    y: int\n`));
    });

    it('declares a name once', async () => {
        await expectError(`$x: int\n$x: int\n` + feature(`  input storage: $x\n`), "'$x' is already declared on line 1", 2);
        await expectError(`$x: int\n$x[a, b]\n` + feature(`  input storage: $x\n`), "'$x' is already declared on line 1", 2);
    });

    it('reports a name which is not defined', async () => {
        await expectError(feature(`  input storage: $nope\n`), "Could not resolve reference to Definition named 'nope'.");
        await expectError(feature(`  $nope\n`), "Could not resolve reference to Definition named 'nope'.");
    });

    it("reads a '$' name in a type as a type", async () => {
        await expectError(`$lines:\n  @position\n` + feature(`  input storage: $lines\n  $lines\n`), "'$lines' is lines, not a type: it is declared on line 1", 4);
        await expectError(`$list[a, b]\n` + feature(`  input storage: $list\n`, 'function', 'x/${list}'), "'$list' is a list, not a type: it is declared on line 1", 3);
    });

    it('pastes lines among lines, and a struct among fields', async () => {
        await expectError(`$t: int\n` + feature(`  $t\n  input storage: $t\n`), "'$t' is a type, not lines: it is declared on line 1", 3);
        await expectError(`$s: struct\n  x: int\n` + feature(`  $s\n  input storage: $s\n`), "'$s' is a struct, not lines: it is declared on line 1", 4);
        await expectError(`$lines:\n  @position\n` + feature(`  $lines\n  input storage\n    $lines\n`), "'$lines' is lines, not a struct: it is declared on line 1", 6);
        await expectError(`$t: int\n` + feature(`  input storage\n    $t\n    x: $t\n`), "'$t' is a type, not a struct: it is declared on line 1", 4);
        await expectValid(`$s: struct > a struct with a doc\n  x: int\n$alias: $s\n` + feature(`  input storage\n    $alias\n`));
        await expectValid(`$a:\n  @position\n$b:\n  $a\n  @rotation\n` + feature(`  $b\n`));
    });

    it('reads one line written after a name as lines all the same', async () => {
        await expectValid(`$updated: output state > doc\n$dated: since 2024/06/01 1.21\n` + feature(`  $dated\n  $updated\n`));
        await expectError(`$updated: output state > doc\n` + feature(`  input storage: $updated\n  $updated\n`), "'$updated' is lines, not a type: it is declared on line 1", 3);
        await expectError(`$pos: @position\n` + feature(`  $pos\n`, 'block_tag'), "a block_tag declares no context (pasted from '$pos')", 3);
        await expectError(`$wrong: @executor: xyz\n` + feature(`  $wrong\n`), "'xyz' is not a type @executor takes", 1);
    });

    it("puts fields under '$name: struct', since the block under a bare '$name:' holds lines", async () => {
        expect(await errorsOf(`$mixed:\n  x: int\n  @position\n  since 2024/06/01 1.21\n  y: int\n` + feature(`  $mixed\n`)))
            .toEqual(["2: a field belongs to a struct: write '$mixed: struct'", "5: a field belongs to a struct: write '$mixed: struct'"]);
    });

    it('announces a type with a colon, and gives a field one', async () => {
        await expectError(feature(`  input arguments:\n    a: int\n`), 'a colon announces a type: remove it, the fields under the line need none', 2);
        await expectError(feature(`  input storage\n    limits:\n      a: int\n`), "'limits' needs a type: write 'struct' for the fields under it", 3);
        await expectValid(feature(`  input storage\n    limits: struct\n      a: int\n  output storage out > a doc\n    b: int\n`));
    });

    it('reports a cycle through a type, a field or a paste', async () => {
        expect(await errorsOf(`$a: $b\n$b: $a\n` + feature(`  input storage: $a | $b\n`)))
            .toEqual(["1: '$a' refers to itself through $a > $b", "2: '$b' refers to itself through $b > $a"]);
        await expectError(`$a: [$a]\n` + feature(`  input storage: $a\n`), "'$a' refers to itself through $a");
        await expectError(`$a: struct\n  next?: $a\n` + feature(`  input storage: $a\n`), "'$a' refers to itself through $a");
        await expectError(`$a:\n  $a\n  @position\n` + feature(`  $a\n`), "'$a' refers to itself through $a");
    });

    it('warns about a definition never referenced', async () => {
        expect(await warningsOf(`$unused: int\n$used: int\n$idle[a]\n$busy[a]\n` + feature(`  input storage: $used\n`, 'function', 'x/${busy}')))
            .toEqual(["1: '$unused' is never referenced", "3: '$idle' is never referenced"]);
    });
});

describe('lists: an item and a property are defined once', () => {
    it('accepts an item and a property given once', async () => {
        await expectValid(`$axis[x]:\n  nth: first\n$axis[y, z]:\n  nth: other\n` + feature(``, 'block_tag', '${axis}'));
    });

    it('reports an item given twice', async () => {
        await expectError(`$axis[x, y]\n$axis[y]\n` + feature(``, 'block_tag', '${axis}'), "'y' is already an item of '$axis', on line 1", 2);
        await expectError(`$axis[x, x]\n` + feature(``, 'block_tag', '${axis}'), "'x' is already an item of '$axis', on line 1", 1);
    });

    it('reports a property given twice, or without a value', async () => {
        await expectError(`$axis[x]:\n  nth: first\n  nth: second\n` + feature(``, 'block_tag', '${axis}'), "'nth' is already given on line 2", 3);
        await expectError(`$axis[x]:\n  nth:\n` + feature(``, 'block_tag', '${axis}'), "'nth' needs a value", 2);
    });
});

describe('repetition: a feature with a list in its id exists once per item', () => {
    // seven lines: a feature written after them starts on line 8
    const lists = `$axis[x]:\n  side: west\n  only: here\n$axis[y]:\n  side: bottom\n$point[entry, exit]\n$t: int > the type \${axis} is not replaced here\n`;

    it("accepts a list in braces, which mark where its name ends: '${list}', '${list.key}'", async () => {
        await expectValid(lists + feature(`  since \${axis.side}\n  @position > the \${axis} side, \${axis.side}, not {facing:"east"}.\n  input storage: $t > \${axis}.mcfunction and \${axis}-aligned\n  input arguments\n    a: int > \${axis} and \${point}s\n`, 'function', 'get_${axis}_side/${point}'));
    });

    it("reads a '$word' as text, and so a list without braces in a feature not repeated over it", async () => {
        await expectValid(lists + feature(`  input storage: $t > costs $5, see $t, $nothing and $axis\n`));
    });

    it('reports a name in braces which is not a list', async () => {
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get/${nope}'), "'${nope}' is not a list", 8);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get/${t}'), "'${t}' is not a list", 8);
        await expectError(lists + feature(`  input storage: $t > a \${nope}\n`, 'function', 'get/${axis}'), "'${nope}' is not a list", 9);
    });

    it('reports a list without braces in an id, and a list of the id without braces in a text', async () => {
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get/$axis'), "write the list '$axis' as '${axis}'", 8);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get_$axis_side'), "write the list '$axis_side' as '${axis_side}'", 8);
        await expectError(lists + feature(`  input storage: $t > the $axis side\n`, 'function', 'get/${axis}'), "write the list '$axis' as '${axis}'", 9);
        await expectError(lists + feature(`  since $axis.side\n  input storage: $t\n`, 'function', 'get/${axis}'), "write the list '$axis' as '${axis}'", 9);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get/${axis}', 'Get the $axis side.'), "write the list '$axis' as '${axis}'", 8);
    });

    it("reports a brace in an id which is not part of a '${list}'", async () => {
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get_{axis}'), "'get_{axis}' has a brace that is not part of a '${list}'", 8);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get_${axis'), "'get_${axis' has a brace that is not part of a '${list}'", 8);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get_${axis}}'), "'get_${axis}}' has a brace that is not part of a '${list}'", 8);
    });

    it('replaces in a text only a list of the id, and a key every item gives', async () => {
        await expectError(lists + feature(`  input storage: $t > the \${axis} coordinate\n`), "the list '${axis}' is not in the id of this feature", 9);
        await expectError(lists + feature(`  since \${axis.side}\n  input storage: $t\n`), "the list '${axis}' is not in the id of this feature", 9);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'a/${point}', 'Get the ${axis.side} side.'), "the list '${axis}' is not in the id of this feature", 8);
        await expectError(lists + feature(`  input storage: $t > only \${axis.only}\n`, 'function', 'get/${axis}'), "'${axis.only}' is not defined for the item 'y'", 9);
        await expectError(lists + feature(`  input storage: $t > a \${axis.nope}\n`, 'function', 'get/${axis}'), "'${axis.nope}': no item of '${axis}' gives 'nope'", 9);
    });

    it('replaces pasted lines in the feature which pastes them', async () => {
        const pasted = lists + `$lines:\n  @position > the \${axis} side\n`;
        await expectValid(pasted + feature(`  $lines\n  input storage: $t\n`, 'function', 'get/${axis}'));
        await expectError(pasted + feature(`  $lines\n  input storage: $t\n`), "'$lines' uses the list '${axis}', which is not in the id of this feature", 11);
        const pastedBare = lists + `$lines:\n  @position > the $axis side\n`;
        await expectValid(pastedBare + feature(`  $lines\n  input storage: $t\n`));
        await expectError(pastedBare + feature(`  $lines\n  input storage: $t\n`, 'function', 'get/${axis}'), "write the list '$axis' as '${axis}' (pasted from '$lines')", 11);
    });

    it('reports two features with the same registry and name, repeated or not', async () => {
        await expectValid(lists + feature(`  input storage: $t\n`, 'function', 'get/${axis}') + feature(`  output success\n`, 'predicate', 'get/${axis}') + feature(``, 'function', 'get/z'));
        await expectError(feature(``) + feature(``), "'function run' is already declared on line 1", 4);
        await expectError(feature(``) + feature(``, 'function', 'example:run'), "'function run' is already declared on line 1", 4);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get/${axis}') + feature(``, 'function', 'get/y'), "'function get/y' is already declared on line 8", 12);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', '${axis}/${point}') + feature(``, 'function', '${axis}/exit'), "'function x/exit' is already declared on line 8", 12);
        await expectError(lists + feature(`  input storage: $t\n`, 'function', 'get_${axis}_side') + feature(``, 'function', 'get_y_side'), "'function get_y_side' is already declared on line 8", 12);
    });
});

describe('what a text holds, and what a repeated feature becomes', () => {
    const repeated = () => parseModule(`$spline[bezier]:\n  name: Bézier spline\n$spline[linear]:\n  name: linear spline\n$order[a]\n$order3[b]\n$axis[x, y, z]\n$point[entry, exit]\n`
        + `feature context_float_provider \${point}/\${axis}/\${point} > The \${axis} coordinate where the ray \${point.verb} a \${spline.name}.\n`);

    it('finds the lists written in braces', async () => {
        const lists = listsOf(await repeated());
        const found = (text) => bracedReferencesIn(text, lists).map(r => text.slice(r.offset, r.offset + r.length) + (r.list ? '' : '?'));
        expect(found('${order}3, ${order3}, ${spline.name}s, ${axis}_aligned, ${axis}-aligned'), 'the braces mark where a name ends').toEqual(['${order}', '${order3}', '${spline.name}', '${axis}', '${axis}']);
        expect(found('${spline.mcfunction}, ${nothing}'), "in braces, '.key' is read even when no item gives it, for validation to report it").toEqual(['${spline.mcfunction}', '${nothing}?']);
        expect(found('$spline.name, $order and $axis'), "a '$name' without braces is no list").toEqual([]);
        expect(found('a block {facing:"east"}, ${, ${axis, $}, costs $5'), "braces with no '$', or not closed, are text").toEqual([]);
    });

    it('expands the paths: the leftmost list changes last, and a list written twice stands for the same item', async () => {
        expect(expandedPaths((await repeated()).features[0])).toEqual(['entry/x/entry', 'entry/y/entry', 'entry/z/entry', 'exit/x/exit', 'exit/y/exit', 'exit/z/exit']);
    });

    it('leaves a key no item gives, and a name without braces, as written', async () => {
        const module = await repeated();
        const [first] = itemCombinations(module.features[0]);
        expect(substitute('the ${axis} of ${spline.name}s, ${point.verb}, $axis', [...first, listsOf(module).get('spline').items.get('bezier')]))
            .toBe('the x of Bézier splines, ${point.verb}, $axis');
    });

    it("repeats 'play_${sound}_sound' over '$sound'", async () => {
        const sounds = await parseModule(`$sound[break, fall, hit, place, step]\nfeature function play_\${sound}_sound > Play the \${sound} sound of the current block state.\n`);
        expect(expandedPaths(sounds.features[0])).toEqual(['play_break_sound', 'play_fall_sound', 'play_hit_sound', 'play_place_sound', 'play_step_sound']);
    });
});

describe('inheritance: the head, then the pasted lines, then the lines of the feature', () => {
    const head = `> doc\n\nname Example\n`;
    const bare = `feature function run > A feature with no authors and no date.\n`;

    it('reports authors and since when nothing gives them', async () => {
        expect(await errorsOf(head + bare)).toEqual([
            "4: 'authors' is missing: write it in the feature, in the lines it pastes or in the head of the module",
            "4: 'since' is missing: write it in the feature, in the lines it pastes or in the head of the module",
        ]);
    });

    it('finds them through the head and the pasted lines, or in the feature', async () => {
        expect(await errorsOf(head + `authors Alice\n$lines:\n  since 2024/01/01 1.20.4\n$more:\n  $lines\n` + bare + `  $more\n`), 'through the head and the pasted lines').toEqual([]);
        expect(await errorsOf(head + bare + `  authors Alice\n  since 2024/01/01 1.20.4\n`), 'in the feature').toEqual([]);
    });
});

describe('lines: what a registry accepts', () => {
    it('accepts every line a function takes', async () => {
        await expectValid(feature(`  @executor: entity\n  @position\n  @rotation\n  @dimension\n  @state\n  input storage: int\n  input state\n  output storage: int\n  output state\n  output result\n  output success\n`));
        await expectValid(feature(`  input arguments\n    a: int\n  input storage\n    b: int\n`));
    });

    it('reports an input or an output the registry does not take', async () => {
        await expectError(feature(`  output macro\n    a: int\n`), 'a function takes no macro as output, only result, success, storage or state');
        await expectError(feature(`  input result\n`), 'a function takes no result as input, only arguments, macro, storage or state', 2);
        await expectError(feature(`  input macro\n    a: int\n  output success\n`, 'predicate'), 'a predicate takes no macro as input, only storage or state');
        await expectError(feature(`  output success\n  output result\n`, 'predicate'), 'a predicate takes no result as output, only success', 3);
        await expectError(feature(`  output success\n`, 'loot_table'), 'a loot_table takes no success as output, only state');
        await expectError(feature(`  output result\n  output state\n`, 'context_int_provider'), 'a context_int_provider takes no state as output, only result');
    });

    it('reports a context, an input or an output in a registry which declares none', async () => {
        expect(await errorsOf(feature(`  @state\n  input state\n  output state\n`, 'block_tag')))
            .toEqual(['2: a block_tag declares no context', '3: a block_tag declares no input', '4: a block_tag declares no output']);
        await expectError(feature(`  @position\n`, 'entity_type_tag'), 'an entity_type_tag declares no context');
        await expectError(feature(`  output success\n`, 'structure'), 'a structure declares no output');
        await expectValid(feature(`  authors Bob\n  deprecated\n`, 'structure'));
    });

    it('checks a pasted line all the same, and reports it where it is pasted', async () => {
        await expectError(`$pos:\n  @position\n` + feature(`  $pos\n`, 'block_tag'), "a block_tag declares no context (pasted from '$pos')", 4);
    });

    it('reports an output a registry cannot go without', async () => {
        await expectError(feature(``, 'predicate'), "a predicate needs an 'output success'", 1);
        await expectError(feature(``, 'context_float_provider'), "a context_float_provider needs an 'output result'", 1);
        await expectValid(`$r:\n  output result: float\n` + feature(`  $r\n`, 'context_float_provider'));
    });

    it('takes one macro form', async () => {
        await expectError(feature(`  input macro\n    a: int\n  input arguments\n    a: int\n`), "a feature takes one macro form: 'input arguments' and 'input macro' cannot both be declared", 4);
        await expectError(`$args:\n  input arguments\n    a: int\n` + feature(`  input macro\n    a: int\n  $args\n`), "a feature takes one macro form: 'input arguments' and 'input macro' cannot both be declared (pasted from '$args')", 7);
    });
});

describe('kinds and their types', () => {
    it('reports a type on a state or a success', async () => {
        await expectError(feature(`  @state: int\n`), 'a state carries no type');
        await expectError(feature(`  input state: int\n`), 'a state carries no type');
        await expectError(feature(`  output success: int\n`), 'a success carries no type, it is always 0 or 1');
        await expectError(feature(`  output state\n    a: int\n`), 'a state carries no type');
    });

    it('needs a type for a storage, a macro and arguments', async () => {
        await expectError(feature(`  input storage\n`), "'storage' needs a type");
        await expectError(feature(`  input macro\n`), "'macro' needs a type");
        await expectError(feature(`  input arguments\n`), "'arguments' needs a type");
        await expectError(feature(`  output storage count:int\n`), "'storage' needs a type", 2);
    });

    it('checks the type of a context', async () => {
        await expectValid(feature(`  @executor: player\n  @executor: entity[]\n  @executor: player | entity\n  @executor: player[] | entity\n`));
        await expectError(feature(`  @executor: xyz\n`), "'xyz' is not a type @executor takes");
        await expectError(feature(`  @executor: [player]\n`), "'[player]' is not a type @executor takes");
        await expectValid(feature(`  @position: xyz | entity\n  @position: player\n`));
        await expectError(feature(`  @position: xy\n`), "'xy' is not a type @position takes");
        await expectError(feature(`  @position: int\n`), "'int' is not a type @position takes");
        await expectValid(feature(`  @rotation: xy | player\n`));
        await expectError(feature(`  @rotation: xyz\n`), "'xyz' is not a type @rotation takes");
        await expectValid(feature(`  @dimension: overworld | nether | end | any\n`));
        await expectError(feature(`  @dimension: entity\n`), "'entity' is not a type @dimension takes");
        await expectValid(`$pos: xyz | entity\n` + feature(`  @position: $pos\n`));
    });

    it('checks the type of a result', async () => {
        await expectValid(feature(`  output result: int @ 0..15\n`));
        await expectError(feature(`  output result: float\n`), "'float' is not a type this result takes, it is an int");
        await expectError(feature(`  output result\n    a: int\n`), 'a struct is not a type this result takes, it is an int');
        await expectValid(feature(`  output result: float @ 0..1\n`, 'context_float_provider'));
        await expectError(feature(`  output result: int\n`, 'context_float_provider'), "'int' is not a type this result takes, it is a float");
    });

    it('checks lines where they are pasted, since lines alone do not know their registry', async () => {
        await expectError(`$r:\n  output result: float\n` + feature(`  $r\n`), "'float' is not a type this result takes, it is an int (pasted from '$r')", 4);
        await expectError(`$r:\n  output result: string\n` + feature(`  $r\n`, 'context_int_provider'), "'string' is not a type this result takes, it is an int or float", 2);
    });

    it('needs a struct for a macro and arguments', async () => {
        await expectError(feature(`  input macro: int\n`), "'int' is not a type a macro takes, it needs a struct");
        await expectError(feature(`  input arguments: [int]\n`), "'[int]' is not a type arguments take, they need a struct");
        await expectError(feature(`  input arguments: [struct]\n    a: int\n`), "'[struct]' is not a type arguments take, they need a struct");
        await expectValid(feature(`  input arguments: struct\n    a: int\n`));
        await expectValid(`$s: struct\n  a: int\n$alias: $s\n` + feature(`  input macro: $alias\n`));
    });

    it('reads a type mcdoc defines as data: a storage or a field takes it, a context or a result does not', async () => {
        await expectValid(`$text: ::java::util::text::Text\n` + feature(`  input arguments\n    title: $text\n    lines: [$text | [$text, $text]] @ 1..15\n  output storage: ::java::util::text::Text\n`));
        await expectError(feature(`  @position: ::java::util::text::Text\n`), "'::java::util::text::Text' is not a type @position takes");
        await expectError(feature(`  output result: ::java::util::text::Text\n`), "'::java::util::text::Text' is not a type this result takes, it is an int");
        await expectError(feature(`  input macro: ::java::util::text::Text\n`), "'::java::util::text::Text' is not a type a macro takes, it needs a struct");
    });
});

describe('data types', () => {
    it('accepts every data type', async () => {
        await expectValid(feature(`  input storage\n    a: int @ 0..1\n    b: [string] @ 2..\n    c: [int, string]\n    d: byte[] @ 3\n    e: struct\n    f: int | string\n    g: number\n    h: any\n`));
    });

    it('reports a type which is not data', async () => {
        await expectError(feature(`  input storage: player\n`), "'player' is not a data type");
        await expectError(feature(`  input storage\n    a: struct\n      b: [xyz]\n`), "'xyz' is not a data type", 4);
        await expectError(feature(`  input storage: player[]\n`), "'player' is not a data type");
        await expectError(feature(`  input storage\n    a: entity[]\n`), "'entity' is not a data type");
        await expectError(feature(`  input macro\n    a: entity\n`), "'entity' is not a data type");
        await expectError(feature(`  input arguments\n    a: nether\n`), "'nether' is not a data type");
        await expectError(`$s: struct\n  a: xy\n` + feature(`  input storage: $s\n`), "'xy' is not a data type", 2);
    });

    it("reports an error through a '$' name where the name is misused, since it may be fine elsewhere", async () => {
        await expectError(`$pos: xyz\n` + feature(`  @position: $pos\n  input storage: $pos\n`), "'xyz' is not a data type", 4);
    });
});

describe("structs: one 'struct' on a line, for the fields under it", () => {
    it('accepts fields under a struct', async () => {
        await expectValid(feature(`  input storage: [struct] @ 2..\n    a: int\n  output storage: struct | number\n    b: int\n`));
    });

    it('reports a field without a type, and fields which belong to no struct', async () => {
        await expectError(feature(`  input storage\n    a:\n`), "'a' needs a type", 3);
        await expectError(feature(`  input storage: [int]\n    a: int\n`), "these fields belong to no struct: '[int]' holds none", 2);
        await expectError(feature(`  input storage\n    a: int\n      b: int\n`), "these fields belong to no struct: 'int' holds none", 3);
        await expectError(`$t: int\n  a: int\n` + feature(`  input storage: $t\n`), "these fields belong to no struct: 'int' holds none", 1);
    });

    it("reports a second 'struct' on a line", async () => {
        await expectError(feature(`  input storage: [struct, struct]\n    a: int\n`), "a line has one 'struct', since one block of fields follows it: name the others with '$'", 2);
    });

    it('declares a field once', async () => {
        await expectError(feature(`  input storage\n    p: int\n    q: int\n    p: boolean\n`), "'p' is already declared on line 3", 5);
        await expectError(`$t: struct\n  p: int\n  q: int\n  p: boolean\n` + feature(`  input storage: $t\n`), "'p' is already declared on line 2", 4);
    });
});

describe('ranges', () => {
    it('reports a minimum greater than the maximum', async () => {
        await expectError(`$t: int @ 3..2\n` + feature(`  input storage: $t\n`), 'the minimum 3 is greater than the maximum 2');
        await expectError(`$t: float @ 5.2..1.5\n` + feature(`  input storage: $t\n`), 'the minimum 5.2 is greater than the maximum 1.5');
    });

    it('reports a bound which is not a whole number where one is needed', async () => {
        await expectError(`$t: int @ 1.5\n` + feature(`  input storage: $t\n`), 'a bound must be a whole number, not 1.5');
        await expectError(`$t: int[] @ 1.5\n` + feature(`  input storage: $t\n`), 'a bound must be a whole number, not 1.5');
        await expectError(`$t: [int] @ 0.5..\n` + feature(`  input storage: $t\n`), 'a bound must be a whole number, not 0.5');
        await expectError(`$t: string @ 1.5\n` + feature(`  input storage: $t\n`), 'a bound must be a whole number, not 1.5');
    });

    it('accepts decimal bounds on a decimal type', async () => {
        await expectValid(`$t: float @ .5..1.\n` + feature(`  input storage: $t\n`));
        await expectValid(`$t: double @ 1.5..5.2\n` + feature(`  input storage: $t\n`));
        await expectValid(`$t: number @ 0<..<5.2\n` + feature(`  input storage: $t\n`));
    });
});

describe('indentation', () => {
    it('reports two spaces per level with the other errors', async () => {
        const doc = await parse(feature(`  input storage\n      a: int\n`), { validation: true, documentUri: uri() });
        expect(doc.diagnostics.map(d => `${d.range.start.line + 1}: ${d.message}`)).toEqual(['3: a block is indented by 2 spaces, not 4']);
    });
});
