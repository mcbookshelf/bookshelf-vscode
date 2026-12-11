# The language package

The grammar of `.bs` and its language services, built with [Langium](https://langium.org).

- [src/rules.ts](src/rules.ts): the tables of the language: registries, kinds, context types.
- [src/grammar](src/grammar): the grammar. Langium infers the syntax tree from it, in [src/generated](src/generated) (written by `npm run langium:generate`, not committed).
- [src/model](src/model): what the tree means: definitions, lists, features and types.
- [src/validation](src/validation): the checks, one file per subject; [index.ts](src/validation/index.ts) lists them all.
- [src/lsp](src/lsp): completion, hover, folding and semantic tokens.
- [src/parser](src/parser): indentation, and the tokens which depend on what precedes them on the line.
- [src/module.ts](src/module.ts): plugs the above into Langium.
- [test](test): one file per subject, run with `npm test` from the root; [test/samples](test/samples) holds one small module per concept, which every test reads.
