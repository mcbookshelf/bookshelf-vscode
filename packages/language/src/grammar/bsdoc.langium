grammar Bsdoc

import './terminals'
import './mcdoc'

// Validation checks that the head comes before the definitions.
entry Module:
    NL? (description=DOC NL)? head+=HeadItem* features+=Feature*;

HeadItem:
    Property | Metadata | Definition;

Property:
    key=HeadKey value=TEXT? NL;

HeadKey returns string:
    'name' | 'slug' | 'version' | 'documentation' | 'tags' | 'weak_dependencies';

Metadata:
    (key=('authors' | 'contributors' | 'since') value=TEXT? | key=('deprecated' | 'experimental')) NL;

// One line can follow the name directly, since no line starts like a type: '$x: output state'.
// Fields under '$x:' parse, for validation to ask for '$x: struct'.
Definition:
    name=VARIABLE
    ( ':' ( type=Type MemberBlock
          | body+=DefinitionLine
          | NL INDENT (description=DOC NL)? body+=BlockItem+ DEDENT )
    | list?='[' items+=Name (',' items+=Name)* ']'
      ( ':' NL INDENT properties+=ListProperty+ DEDENT | NL )
    );

BlockItem:
    Line | Field;

// A paste is left out: '$a: $b' is a type.
DefinitionLine infers Line:
    Metadata | Context | Slot;

ListProperty:
    key=Name ':' value=TEXT? NL;

Feature:
    'feature' registry=Registry id=FEATURE_ID
    ( description=DOC NL (INDENT body+=Line+ DEDENT)?
    | NL ( description=DOC NL (INDENT body+=Line+ DEDENT)?
         | INDENT (description=DOC NL)? body+=Line* DEDENT )?
    );

Line:
    Metadata | Context | Slot | Paste;

Context:
    kind=ContextKind (':' type=Type)? End;

ContextKind returns string:
    '@executor' | '@position' | '@rotation' | '@dimension' | '@state';

// A colon without a type parses, for validation to ask to remove it.
Slot:
    role=('input' | 'output') kind=Kind id=RESOURCE_LOCATION? path=PathName?
    (colon?=':' type=Type?)? MemberBlock;

Kind returns string:
    'state' | 'result' | 'success' | 'macro' | 'storage' | 'arguments';

Registry returns string:
    'function' | 'predicate' | 'loot_table' | 'context_int_provider' | 'context_float_provider' | 'block_tag' | 'entity_type_tag' | 'structure';

PathName returns string:
    Name ('/' Name)*;
