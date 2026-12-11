import { AstUtils, type ValidationAcceptor } from 'langium';
import * as ast from '../generated/ast.js';
import { dollar } from './messages.js';

const BUNDLE = "a bundle holds a doc, 'name', 'slug', 'version', 'tags' and 'documentation', nothing else";

export function checkValue(node: ast.Property | ast.Metadata | ast.ListProperty, accept: ValidationAcceptor): void {
    if (node.value === undefined && node.key !== 'deprecated' && node.key !== 'experimental') {
        accept('error', `'${node.key}' needs a value`, { node, property: 'key' });
    }
}

export function checkHead(module: ast.Module, accept: ValidationAcceptor): void {
    const bundle = AstUtils.getDocument(module).uri.path.endsWith('/bundle.bs');
    let firstDefinition: ast.Definition | undefined;
    for (const item of module.head) {
        if (ast.isDefinition(item)) {
            firstDefinition ??= item;
            if (bundle) {
                accept('error', BUNDLE, { node: item, property: 'name' });
            }
            continue;
        }
        if (firstDefinition) {
            accept('error', `'${item.key}' is written after ${dollar(firstDefinition.name)}: the head of the module comes before its '$' definitions`, { node: item, property: 'key' });
        }
        if (bundle && (!ast.isProperty(item) || item.key === 'weak_dependencies')) {
            accept('error', BUNDLE, { node: item, property: 'key' });
        } else if (item.key === 'contributors') {
            // every feature would inherit them, and nothing clears them for the features without
            accept('error', "'contributors' is written on features, not in the head", { node: item, property: 'key' });
        }
    }
    if (bundle) {
        for (const feature of module.features) {
            accept('error', BUNDLE, { node: feature, property: 'id' });
        }
    }
}
