import { AstUtils } from 'langium';
import {
    allLinesOf,
    docOf,
    featurePath,
    isContext,
    isDefinition,
    isProperty,
    isSlot,
    itemCombinations,
    metadataOf,
    substitute,
    typeOf,
    type Feature,
    type ListItem,
    type Module,
} from 'bsdoc-language';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { extractDestinationAndName } from './util.js';

export function generateJson(model: Module, filePath: string, destination: string | undefined): string {
    const data = extractDestinationAndName(filePath, destination);
    const generatedFilePath = `${path.join(data.destination, data.name)}.json`;
    if (!fs.existsSync(data.destination)) {
        fs.mkdirSync(data.destination, { recursive: true });
    }
    fs.writeFileSync(generatedFilePath, JSON.stringify(moduleJson(model), undefined, 2));
    return generatedFilePath;
}

export function moduleJson(model: Module) {
    return {
        id: AstUtils.getDocument(model).uri.path.split('/').at(-2) ?? '',
        description: model.description ?? '',
        ...Object.fromEntries(model.head.filter(isProperty).map(property => [property.key, property.value ?? ''])),
        definitions: [...new Set(model.head.filter(isDefinition).map(definition => definition.name))],
        features: model.features.flatMap(feature => itemCombinations(feature).map(items => featureJson(feature, items))),
    };
}

function featureJson(feature: Feature, items: ListItem[]) {
    const replaced = (text: string | undefined) => text === undefined ? undefined : substitute(text, items);
    const lines = allLinesOf(feature).map(({ line }) => line);
    const metadata = [...metadataOf(feature)].map(([key, line]) => [key, replaced(line.value) ?? true]);
    return {
        registry: feature.registry,
        name: substitute(featurePath(feature), items),
        description: replaced(feature.description) ?? '',
        ...Object.fromEntries(metadata),
        context: lines.filter(isContext).map(line => ({
            kind: line.kind,
            type: typeOf(line),
            doc: replaced(docOf(line)),
        })),
        slots: lines.filter(isSlot).map(line => ({
            role: line.role,
            kind: line.kind,
            type: typeOf(line, feature.registry),
            doc: replaced(docOf(line)),
        })),
    };
}
