import { readFileSync, readdirSync } from 'node:fs';

const folder = new URL('./samples/', import.meta.url);

export const samples = readdirSync(folder)
    .filter(file => file.endsWith('.bs'))
    .map(file => ({
        file,
        path: `modules/${file.replace(/\.bs$/, '')}/module.bs`,
        text: readFileSync(new URL(file, folder), 'utf-8'),
    }));
