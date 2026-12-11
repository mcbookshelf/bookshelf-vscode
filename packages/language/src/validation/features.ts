import { type AstNode, type DiagnosticInfo, type ValidationAcceptor } from 'langium';
import * as ast from '../generated/ast.js';
import { allLinesOf, expandedPaths, metadataOf, type FeatureLine } from '../model/features.js';
import { resolveType, typeToString } from '../model/types.js';
import { REGISTRIES, resultType } from '../rules.js';
import { article, dollar, lineOf } from './messages.js';

function or(words: readonly string[]): string {
    return words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;
}

export function checkFeatureNames(module: ast.Module, accept: ValidationAcceptor): void {
    const firsts = new Map<string, ast.Feature>();
    for (const feature of module.features) {
        for (const path of new Set(expandedPaths(feature))) {
            const name = `${feature.registry} ${path}`;
            const first = firsts.get(name);
            if (first) {
                accept('error', `'${name}' is already declared on line ${lineOf(first)}`, { node: feature, property: 'id' });
                break;
            }
            firsts.set(name, feature);
        }
    }
}

export function checkFeatureLines(feature: ast.Feature, accept: ValidationAcceptor): void {
    const rules = REGISTRIES[feature.registry];
    const what = `${article(feature.registry)} ${feature.registry}`;
    const lines = allLinesOf(feature);
    const report = (message: string, pastedBy: ast.Paste | undefined, where: DiagnosticInfo<AstNode, string>) => pastedBy
        ? accept('error', `${message} (pasted from ${dollar(pastedBy.reference.$refText)})`, { node: pastedBy, property: 'reference' })
        : accept('error', message, where);

    for (const { line, pastedBy } of lines) {
        if (ast.isContext(line) && !rules.context) {
            report(`${what} declares no context`, pastedBy, { node: line, property: 'kind' });
        } else if (ast.isSlot(line) && !rules[line.role].includes(line.kind)) {
            const allowed = rules[line.role];
            const message = allowed.length === 0
                ? `${what} declares no ${line.role}`
                : `${what} takes no ${line.kind} as ${line.role}, only ${or(allowed)}`;
            report(message, pastedBy, { node: line, property: 'role' });
        } else if (ast.isSlot(line) && pastedBy && line.kind === 'result') {
            // lines take an int or a float as a result: the feature they are pasted in decides
            const resolved = resolveType(line.type);
            const expected = resultType(feature.registry);
            const other = expected === 'int' ? 'float' : 'int';
            if (ast.isPrimitiveType(resolved) && resolved.name === other) {
                report(`'${typeToString(line.type)}' is not a type this result takes, it is ${article(expected)} ${expected}`, pastedBy, { node: line });
            }
        }
    }

    const slots = lines.filter((entry): entry is FeatureLine & { line: ast.Slot } => ast.isSlot(entry.line));
    const macros = slots.filter(({ line }) => line.role === 'input' && (line.kind === 'arguments' || line.kind === 'macro'));
    const otherForm = macros.filter(({ line }) => line.kind !== macros[0].line.kind).at(-1);
    if (otherForm) {
        report("a feature takes one macro form: 'input arguments' and 'input macro' cannot both be declared", otherForm.pastedBy, { node: otherForm.line, property: 'kind' });
    }
    if (rules.required && !slots.some(({ line }) => line.role === 'output' && line.kind === rules.required)) {
        accept('error', `${what} needs an 'output ${rules.required}'`, { node: feature, property: 'id' });
    }
}

export function checkRequiredMetadata(feature: ast.Feature, accept: ValidationAcceptor): void {
    const metadata = metadataOf(feature);
    for (const key of ['authors', 'since'] as const) {
        if (!metadata.has(key)) {
            accept('error', `'${key}' is missing: write it in the feature, in the lines it pastes or in the head of the module`, { node: feature, property: 'id' });
        }
    }
}
