// Declared by name only: their patterns depend on what precedes them, see 'bsdoc-token-builder.ts'.
terminal TEXT: 'synthetic:text';
terminal FEATURE_ID: 'synthetic:feature-id';
terminal RESOURCE_LOCATION: 'synthetic:resource-location';
terminal INDENT: 'synthetic:indent';
terminal DEDENT: 'synthetic:dedent';
hidden terminal SL_COMMENT: 'synthetic:comment';

// '>' to the end of the line, continued by the next lines starting with '>', blank and comment lines in between skipped.
terminal DOC: />[^\r\n]*(?:(?:\r?\n[ \t]*(?:#[^\r\n]*)?)*\r?\n[ \t]*>[^\r\n]*)*/;

// An mcdoc attribute, kept verbatim, with brackets nesting up to 3 deep.
terminal ATTRIBUTE: /#\[(?:[^\[\]]|\[(?:[^\[\]]|\[(?:[^\[\]]|\[[^\[\]]*\])*\])*\])*\]/;

// The path of an mcdoc type, kept verbatim: '::java::util::text::Text'.
terminal MCDOC_PATH: /(?:::[A-Za-z_][A-Za-z0-9_]*)+/;

// The '$' is stripped by the value converter. No '-': '$axis-aligned' is '$axis' then '-aligned'.
terminal VARIABLE: /\$[_A-Za-z][_A-Za-z0-9]*/;

// Any run of letters, digits, '_' and '-' that does not start with '-': '2d' and '007' are names.
// A plain integer such as '42' is left to INT, which is a name too.
terminal ID: /(?!(?:0|[1-9][0-9]*)(?![_A-Za-z0-9-]))[_A-Za-z0-9][_A-Za-z0-9-]*/;
terminal FLOAT returns number: /-?(?:(?:0|[1-9][0-9]*)\.(?!\.)[0-9]*|\.[0-9]+)/;
terminal INT returns number: /-?(?:0|[1-9][0-9]*)/;

// Swallows the blank and comment lines that follow, so that they never produce a second NL.
terminal NL: /\r?\n(?:[ \t]*(?:#[^\r\n]*)?\r?\n)*/;
hidden terminal WS: /[ \t]+/;
