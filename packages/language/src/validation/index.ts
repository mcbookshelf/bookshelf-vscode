import type { LangiumCoreServices, ValidationChecks } from 'langium';
import type * as ast from '../generated/ast.js';
import { checkDefinitions, checkReference } from './definitions.js';
import { checkFeatureLines, checkFeatureNames, checkRequiredMetadata } from './features.js';
import { checkHead, checkValue } from './head.js';
import { checkFeatureTexts, checkId, checkListItems, checkListReferences } from './lists.js';
import { checkContextType, checkDataType, checkFields, checkRange, checkSlotType } from './types.js';

/**
 * The checks worth running while typing. The values of the head, the stamps, the namespaces,
 * the storages and the folders are left to the builder.
 */
export function registerValidationChecks(services: LangiumCoreServices): void {
    const checks: ValidationChecks<ast.BsdocAstType> = {
        Module: [checkHead, checkDefinitions, checkListReferences, checkFeatureNames],
        Property: checkValue,
        Metadata: checkValue,
        ListProperty: checkValue,
        Definition: [checkFields, checkListItems],
        Slot: [checkFields, checkSlotType],
        Field: [checkFields, checkDataType],
        Context: checkContextType,
        ReferenceType: checkReference,
        Paste: checkReference,
        Feature: [checkId, checkFeatureTexts, checkFeatureLines, checkRequiredMetadata],
        Range: checkRange,
    };
    services.validation.ValidationRegistry.register(checks);
}
