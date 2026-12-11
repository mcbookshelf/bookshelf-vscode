# The command line

Writes a module as JSON, for the tools which do not read `.bs`. After `npm run build` at the root:

```bash
node bin/cli.js generate path/to/module.bs -d out
```

- The file is validated first: on an error, each one is printed with its line, and nothing is written.
- The JSON is written to `<destination>/<file name>.json`, `generated/` in the current folder by default. Its `id` is the name of the folder holding the module.
- A feature repeated over a list gives one entry per item, with the list replaced in its id and its texts.

- [src/main.ts](src/main.ts): the `generate` command.
- [src/generator.ts](src/generator.ts): the JSON of a module.
- [src/util.ts](src/util.ts): reads and validates the file.
- [test](test): checks the JSON of each sample of the language against [test/snapshots](test/snapshots).
