import { AstUtils, type AstNode } from 'langium';
import * as ast from '../generated/ast.js';
import { shapeOf } from './definitions.js';
import { itemCombinations, substitute } from './lists.js';

export function featurePath(feature: ast.Feature): string {
    return feature.id.slice(feature.id.indexOf(':') + 1);
}

export function expandedPaths(feature: ast.Feature): string[] {
    return itemCombinations(feature).map(items => substitute(featurePath(feature), items));
}

/**
 * `pastedBy` is the paste written in the feature, even when the line comes through nested pastes.
 */
export interface FeatureLine {
    line: ast.Metadata | ast.Context | ast.Slot;
    pastedBy?: ast.Paste;
}

export function allLinesOf(feature: ast.Feature): FeatureLine[] {
    const lines: FeatureLine[] = [];
    const collect = (body: readonly AstNode[], pastedBy: ast.Paste | undefined, seen: Set<ast.Definition>) => {
        for (const item of body) {
            if (ast.isPaste(item)) {
                const target = item.reference.ref;
                if (target && !seen.has(target) && shapeOf(target) === 'lines') {
                    collect(target.body, pastedBy ?? item, new Set(seen).add(target));
                }
            } else if (ast.isMetadata(item) || ast.isContext(item) || ast.isSlot(item)) {
                lines.push({ line: item, pastedBy });
            }
        }
    };
    collect(feature.body, undefined, new Set());
    return lines;
}

/**
 * The head of the module, then the lines of the feature, the later one winning.
 */
export function metadataOf(feature: ast.Feature): Map<ast.Metadata['key'], ast.Metadata> {
    const head = (AstUtils.findRootNode(feature) as ast.Module).head;
    const lines = [...head, ...allLinesOf(feature).map(({ line }) => line)];
    return new Map(lines.filter(ast.isMetadata).map(line => [line.key, line]));
}
