import { EmptyFileSystem } from 'langium';
import { parseHelper } from 'langium/test';
import { createBsdocServices } from 'bsdoc-language';
import { describe, expect, it } from 'vitest';
import { samples } from '../../language/test/samples.mjs';
import { moduleJson } from '../src/generator.ts';

const parse = parseHelper(createBsdocServices(EmptyFileSystem).Bsdoc);

describe('the JSON of a module', () => {
    it.each(samples)('$file gives the JSON in test/snapshots', async ({ file, path, text }) => {
        const doc = await parse(text, { validation: true, documentUri: `file:///${path}` });
        expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === 1)).toEqual([]);
        const json = JSON.stringify(moduleJson(doc.parseResult.value), undefined, 2);
        await expect(json).toMatchFileSnapshot(`snapshots/${file.replace(/\.bs$/, '.json')}`);
    });
});
