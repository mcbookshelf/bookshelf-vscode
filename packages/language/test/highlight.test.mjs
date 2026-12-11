// Applies the TextMate grammar to the samples the way a TextMate engine would -- repeatedly
// take the leftmost match, preferring the pattern listed first on a tie, entering and leaving
// begin/end blocks, and applying the patterns of a capture inside it -- and checks that every
// character ends up scoped, and scoped as expected. Semantic tokens
// (src/lsp/semantic-tokens.ts) refine this in the editor.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { samples } from './samples.mjs';

const grammar = JSON.parse(readFileSync(new URL('../../extension/syntaxes/bsdoc.tmLanguage.json', import.meta.url), 'utf-8'));

/**
 * The rules a pattern list stands for, includes and pattern groups flattened.
 */
function resolve(patterns) {
    return patterns.flatMap((pattern) => {
        if (!pattern.include) {
            return [pattern];
        }
        const rule = grammar.repository[pattern.include.slice(1)];
        if (!rule) {
            throw new Error(`${pattern.include} is not in the repository`);
        }
        return rule.match || rule.begin ? [rule] : resolve(rule.patterns);
    });
}

const topLevel = resolve(grammar.patterns);

/**
 * The leftmost match of `rules` in `line` from `offset`, the rule listed first winning a tie.
 * '\G' matches at `anchor`, where the open block began on this line, and nowhere without one.
 */
function leftmost(rules, line, offset, anchor = -1) {
    let best;
    for (const rule of rules) {
        const source = (rule.match ?? rule.begin).replaceAll('\\G', anchor < 0 ? '(?!)' : `(?<=^.{${anchor}})`);
        const regex = new RegExp(source, 'dg');
        regex.lastIndex = offset;
        const match = regex.exec(line);
        if (match && (best === undefined || match.index < best.index)) {
            best = match;
            best.rule = rule;
            if (match.index === offset) break; // nothing can start earlier
        }
    }
    return best;
}

/**
 * The scope of every character of `line`, or undefined where no pattern matched. `blocks` is
 * the stack of begin/end rules open at the start of the line, and is updated in place.
 */
function scopeLine(line, blocks = []) {
    const scopes = new Array(line.length).fill(undefined);
    let offset = 0;
    let anchor = -1;
    while (offset <= line.length) {
        const block = blocks.at(-1);
        // the end of the open block competes with its own patterns, and wins a tie
        const rules = block ? [{ match: block.end, captures: block.endCaptures, isEnd: true }, ...resolve(block.patterns)] : topLevel;
        const best = leftmost(rules, line, offset, anchor);
        if (best === undefined) {
            break;
        }
        paint(scopes, line, best, best.rule);
        anchor = -1;
        if (best.rule.isEnd) {
            blocks.pop();
            if (best[0].length === 0 && best.index < line.length) {
                continue; // a lookahead: the line is then scanned with the rules outside the block
            }
        } else if (best.rule.begin) {
            blocks.push(best.rule);
            anchor = best.index + best[0].length;
        }
        offset = Math.max(best.index + best[0].length, offset + 1);
    }
    return scopes;
}

function paint(scopes, line, match, rule) {
    const fill = (start, end, scope) => {
        for (let i = start; i < end && scope; i++) {
            scopes[i] = scope;
        }
    };
    fill(match.index, match.index + match[0].length, rule.name);
    for (const [group, { name, patterns }] of Object.entries(rule.captures ?? rule.beginCaptures ?? {})) {
        const range = match.indices?.[Number(group)];
        if (!range) {
            continue;
        }
        fill(range[0], range[1], name);
        // the patterns of a capture apply inside it only
        const rules = patterns ? resolve(patterns) : [];
        for (let offset = range[0]; offset < range[1];) {
            const inner = leftmost(rules, line.slice(0, range[1]), offset);
            if (inner === undefined) {
                break;
            }
            paint(scopes, line, inner, inner.rule);
            offset = Math.max(inner.index + inner[0].length, offset + 1);
        }
    }
}

/**
 * The scope of the first `text` in the last line of `lines`, the lines before it scanned first.
 */
const scopeOf = (lines, text) => {
    const blocks = [];
    const all = lines.split('\n');
    all.slice(0, -1).forEach(line => scopeLine(line, blocks));
    const index = all.at(-1).indexOf(text);
    if (index < 0) {
        throw new Error(`'${text}' is not in: ${all.at(-1)}`);
    }
    return scopeLine(all.at(-1), blocks)[index] ?? '';
};

describe('the samples', () => {
    it.each(samples)('every character of $file carries a scope, whitespace aside', ({ text }) => {
        const blocks = [];
        const unscoped = text.split(/\r?\n/).flatMap((line, index) => {
            const scopes = scopeLine(line, blocks);
            const characters = [...line].map((char, i) => (scopes[i] === undefined && char.trim() ? `${i}:${char}` : '')).filter(Boolean);
            return characters.length > 0 ? [`line ${index + 1}: ${line} (${characters.join(' ')})`] : [];
        });
        expect(unscoped).toEqual([]);
    });
});

describe('the scopes', () => {
    it('the description and every doc', () => {
        expect(scopeOf('> Read & modify a value.', '>')).toMatch(/^punctuation\.definition\.comment/);
        expect(scopeOf('> Read & modify a value.', 'Read')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('  > a continuation line', 'a continuation')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('  @state > a state carries no type', 'a state carries')).toMatch(/^comment\.block\.documentation/);
    });

    it("a comment is a whole line; after code, '#' is not one", () => {
        expect(scopeOf('# a comment', 'a comment')).toMatch(/^comment\.line\.number-sign/);
        expect(scopeOf('   # indented', 'indented')).toMatch(/^comment\.line\.number-sign/);
        expect(scopeOf('name see #example:foo', '#example')).toMatch(/^string\.unquoted/);
    });

    it('the head: a word of the language, free text as value', () => {
        expect(scopeOf('name Some Name', 'name')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('name Some Name', 'Some')).toMatch(/^string\.unquoted/);
        expect(scopeOf('weak_dependencies example.log, example.block', 'weak_dependencies')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('weak_dependencies example.log, example.block', 'example.log')).toMatch(/^string\.unquoted/);
        expect(scopeOf('licence MIT', 'licence'), 'not a word of the head').toMatch(/^meta\.identifier/);
    });

    it('metadata, in the head or in a feature', () => {
        expect(scopeOf('authors Alice, Bob', 'authors')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('  since 2022/04/14 1.18.2', 'since')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('  since 2022/04/14 1.18.2', '2022/04/14')).toMatch(/^string\.unquoted/);
        expect(scopeOf('  deprecated', 'deprecated')).toMatch(/^support\.type\.property-name/);
    });

    it('a colon makes the same word a field, and what follows a type', () => {
        expect(scopeOf('  since: int', 'since')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('  since: int', 'int')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('  since?: int', 'since')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('  input: int', 'input')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('  deprecated: boolean', 'deprecated')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('  name: string', 'name')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('  feature: int', 'feature')).toMatch(/^meta\.field\.name/);
    });

    it('fields and types', () => {
        expect(scopeOf('    count: int', 'count')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('    count: int', 'int')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('    count: interval', 'interval'), 'a word which starts like a type').toMatch(/^meta\.identifier/);
        expect(scopeOf('    maybe?: boolean', '?')).toMatch(/^keyword\.operator\.optional/);
        expect(scopeOf('    function: string', 'function')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('    1: int', '1')).toMatch(/^meta\.field\.name/);
        expect(scopeOf('    limits: struct', ':')).toMatch(/^punctuation\.separator/);
        expect(scopeOf('    region: struct > region to fill', 'struct')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('    region: struct > a struct', 'a struct')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('    points: [struct] @ 2.. > doc', '[')).toMatch(/^punctuation\.separator/);
        expect(scopeOf('    bytes: byte @ 0..1 [] @ 1..', '@')).toMatch(/^punctuation\.separator/);
        expect(scopeOf('    bytes: byte @ 0..1 [] @ 1..', '..')).toMatch(/^keyword\.operator\.range/);
        expect(scopeOf('    open: number @ 0<..<1', '<..<')).toMatch(/^keyword\.operator\.range/);
        expect(scopeOf('    open: number @ 0<..<1', '1')).toMatch(/^constant\.numeric/);
        expect(scopeOf('    loose: number @ -1..1', '-1')).toMatch(/^constant\.numeric/);
        expect(scopeOf('    single: float @ 0.5..1.', '0.5')).toMatch(/^constant\.numeric/);
        expect(scopeOf('    single: float @ 0.5..1.', '1.')).toMatch(/^constant\.numeric/);
        expect(scopeOf('    either: int | string', '|')).toMatch(/^keyword\.operator\.range/);
        expect(scopeOf('    pair: [int, string]', ',')).toMatch(/^punctuation\.separator/);
        expect(scopeOf('    aliased: $block', '$')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf('    aliased: $block', 'block')).toMatch(/^variable\.parameter/);
        expect(scopeOf('    attributed: #[id="item"] string', '#[id="item"]')).toMatch(/^entity\.other\.attribute-name/);
        expect(scopeOf('    properties?: #[as=mcdoc:block_states[[id]]] struct', '#[as')).toMatch(/^entity\.other\.attribute-name/);
        expect(scopeOf('    properties?: #[as=mcdoc:block_states[[id]]] struct', 'struct')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('    title: ::java::util::text::Text', '::java::util::text::Text')).toMatch(/^support\.type\.mcdoc/);
        expect(scopeOf('$text: ::java::util::text::Text > a text component', '::java::util::text::Text')).toMatch(/^support\.type\.mcdoc/);
        expect(scopeOf('    lines: [::java::util::text::Text] @ 1..15', '::java::util::text::Text')).toMatch(/^support\.type\.mcdoc/);
    });

    it('features, contexts, inputs and outputs', () => {
        expect(scopeOf('feature function run > doc', 'feature')).toMatch(/^keyword\.control\.feature/);
        expect(scopeOf('feature function run > doc', 'function')).toMatch(/^storage\.type\.registry/);
        expect(scopeOf('feature function run > doc', 'run')).toMatch(/^entity\.name\.function/);
        expect(scopeOf('feature function run > doc', 'doc')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('feature function example:run', 'example')).toMatch(/^entity\.name\.function/);
        expect(scopeOf('feature entity_type_tag is_mob', 'entity_type_tag')).toMatch(/^storage\.type\.registry/);
        expect(scopeOf('feature structure oak/1', 'oak/1')).toMatch(/^entity\.name\.function/);
        expect(scopeOf('  @executor: player | entity > doc', '@executor')).toMatch(/^keyword\.control\.context/);
        expect(scopeOf('  @executor: player | entity > doc', 'player')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('  @state > doc', '@state')).toMatch(/^keyword\.control\.context/);
        expect(scopeOf('  input arguments', 'input')).toMatch(/^keyword\.control\.slot/);
        expect(scopeOf('  input arguments', 'arguments')).toMatch(/^storage\.type\.kind/);
        expect(scopeOf('  output state > doc', 'state')).toMatch(/^storage\.type\.kind/);
        expect(scopeOf('  output result: float @ 0.. > doc', 'float')).toMatch(/^support\.type\.primitive/);
        const target = '  output storage example.lib:shared payload/count: int > doc';
        expect(scopeOf(target, 'example.lib')).toMatch(/^entity\.name\.function/);
        expect(scopeOf(target, ':shared')).toMatch(/^entity\.name\.function/);
        expect(scopeOf(target, 'payload/count')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf(target, '/count')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf(target, 'int')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('  input storage example:shared here', 'example:shared')).toMatch(/^entity\.name\.function/);
        expect(scopeOf('  input storage example:shared here', 'here')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('  input storage here', 'here')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('  input storage here > a doc', 'a doc')).toMatch(/^comment\.block\.documentation/);
    });

    it("'$' definitions, and the lines and fields they paste", () => {
        expect(scopeOf('$max_distance: number @ 0..2047 > doc', '$')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf('$max_distance: number @ 0..2047 > doc', 'max_distance')).toMatch(/^variable\.parameter/);
        expect(scopeOf('$max_distance: number @ 0..2047 > doc', 'number')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('$position:', 'position')).toMatch(/^variable\.parameter/);
        expect(scopeOf('  $ray', '$')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf('  $ray', 'ray')).toMatch(/^variable\.parameter/);
    });

    it('one line after the name of a definition is scoped as in a feature', () => {
        expect(scopeOf('$updated: output state > the bar is updated', 'updated')).toMatch(/^variable\.parameter/);
        expect(scopeOf('$updated: output state > the bar is updated', 'output')).toMatch(/^keyword\.control\.slot/);
        expect(scopeOf('$updated: output state > the bar is updated', 'state')).toMatch(/^storage\.type\.kind/);
        expect(scopeOf('$updated: output state > the bar is updated', 'the bar')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('$viewer: @executor: player > who looks', '@executor')).toMatch(/^keyword\.control\.context/);
        expect(scopeOf('$viewer: @executor: player > who looks', 'player')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('$dated: since 2024/01/01 1.20', 'since')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('$dated: since 2024/01/01 1.20', '2024')).toMatch(/^string\.unquoted/);
        expect(scopeOf('$flagged: deprecated', 'deprecated')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('$operands: input storage example.lib:shared in', 'example.lib:shared')).toMatch(/^entity\.name\.function/);
        expect(scopeOf('$operands: input storage\n  a: int', 'a'), 'the block ends with its line').toMatch(/^meta\.field\.name/);
        expect(scopeOf('$input: int', 'int'), 'a type, not a line').toMatch(/^support\.type\.primitive/);
    });

    it('a list, and the properties of its items: free text, whatever the key', () => {
        expect(scopeOf('$face[bottom, east]', 'face')).toMatch(/^variable\.parameter/);
        expect(scopeOf('$face[bottom, east]', 'bottom')).toMatch(/^variable\.other\.enummember/);
        expect(scopeOf('$face[bottom, east]', 'east')).toMatch(/^variable\.other\.enummember/);
        expect(scopeOf('$flag[1, 2]', '2')).toMatch(/^variable\.other\.enummember/);
        expect(scopeOf('$side[x]:', 'x')).toMatch(/^variable\.other\.enummember/);
        expect(scopeOf('$axis[x]:\n  nth: first', 'nth')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('$axis[x]:\n  nth: first', 'first')).toMatch(/^string\.unquoted/);
        expect(scopeOf('$axis[x]:\n  since: 2025/01/25 1.21.4', 'since')).toMatch(/^support\.type\.property-name/);
        expect(scopeOf('$axis[x]:\n  since: 2025/01/25 1.21.4', '2025')).toMatch(/^string\.unquoted/);
        expect(scopeOf('$axis[x]:\n  where: `on_exit`, an int: 1', 'int')).toMatch(/^string\.unquoted/);
    });

    it('the block of a list ends with the next line which is not indented', () => {
        expect(scopeOf('$axis[x]:\n  nth: first\n\n  # comment\n  where: far', 'far')).toMatch(/^string\.unquoted/);
        expect(scopeOf('$axis[x]:\n  nth: first\n$t: int', 'int')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('$axis[x]:\n  nth: first\n$position: struct\n  nth: int', 'int')).toMatch(/^support\.type\.primitive/);
        expect(scopeOf('$axis[x]:\n  nth: first\nfeature function a\n  since: int', 'since')).toMatch(/^meta\.field\.name/);
    });

    it("'${list}' and '${list.key}' are replaced in an id, a doc and a metadata value: the braces mark where the name ends", () => {
        const repeated = 'feature function evaluate/${spline} > Get the point of a ${spline.name} at a time.';
        expect(scopeOf(repeated, 'evaluate/')).toMatch(/^entity\.name\.function/);
        expect(scopeOf(repeated, '${spline}')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf(repeated, '{spline}')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf(repeated, 'spline} >')).toMatch(/^variable\.parameter/);
        expect(scopeOf(repeated, '} >')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf(repeated, 'spline.name')).toMatch(/^variable\.parameter/);
        expect(scopeOf(repeated, '.name')).toMatch(/^punctuation\.accessor/);
        expect(scopeOf(repeated, 'name} at')).toMatch(/^variable\.other\.property/);
        expect(scopeOf(repeated, '} at')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf(repeated, ' at a time')).toMatch(/^comment\.block\.documentation/);
        const sound = 'feature function play_${sound}_sound > Play the ${sound} sound.';
        expect(scopeOf(sound, 'play_')).toMatch(/^entity\.name\.function/);
        expect(scopeOf(sound, 'sound}_')).toMatch(/^variable\.parameter/);
        expect(scopeOf(sound, '}_')).toMatch(/^keyword\.control\.bsdoc/);
        expect(scopeOf(sound, '_sound >')).toMatch(/^entity\.name\.function/);
        expect(scopeOf(sound, 'sound} sound')).toMatch(/^variable\.parameter/);
        expect(scopeOf(sound, ' sound.')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('feature predicate ${point}/${axis}', 'axis')).toMatch(/^variable\.parameter/);
        expect(scopeOf('  since ${spline.since}', 'spline')).toMatch(/^variable\.parameter/);
        expect(scopeOf('  since ${spline.since}', 'since}')).toMatch(/^variable\.other\.property/);
        expect(scopeOf('  since ${spline.since}', '.since')).toMatch(/^punctuation\.accessor/);
        expect(scopeOf('  output result: float > the ${axis} coordinate.', 'axis')).toMatch(/^variable\.parameter/);
        expect(scopeOf('  output result: float > the ${axis} coordinate.', 'coordinate')).toMatch(/^comment\.block\.documentation/);
    });

    it("without braces, a '$name' is no list: text in a doc or a metadata value, part of the name in an id", () => {
        expect(scopeOf('feature function evaluate/$spline > doc', '$spline')).toMatch(/^entity\.name\.function/);
        expect(scopeOf('  > the $axis coordinate', 'axis')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('  since $spline.since', 'spline')).toMatch(/^string\.unquoted/);
        expect(scopeOf('  > costs $5', '$5')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf('  > a block {facing:"east"}', '{facing'), "braces with no '$' are text").toMatch(/^comment\.block\.documentation/);
    });

    it('a doc is free text, so the words inside it stay documentation', () => {
        const described = '  input macro: $s > a macro holds a struct of int';
        expect(scopeOf(described, 'a macro holds')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf(described, 'struct of')).toMatch(/^comment\.block\.documentation/);
        expect(scopeOf(described, 'macro:')).toMatch(/^storage\.type\.kind/);
    });
});
