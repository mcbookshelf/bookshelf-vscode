import './terminals'
import './bsdoc'

// A union is flat: 'a | b | c' is one node with three members.
Type:
    Base ({infer UnionType.members+=current} ('|' members+=Base)+)?;

Base infers Type:
    ArrayType | PrimitiveType | ListType | StructType | ReferenceType | McdocType;

ArrayType:
    attributes+=ATTRIBUTE* element=ArrayElement '[' ']' ('@' range=Range)?;

ArrayElement infers PrimitiveType:
      name=('int' | 'byte' | 'long') ('@' range=Range)?
    | name=('entity' | 'player');

PrimitiveType:
    attributes+=ATTRIBUTE* name=PrimitiveName ('@' range=Range)?;

// '[a]' is a list, '[a, b]' and '[a,]' are tuples
ListType:
    attributes+=ATTRIBUTE* '[' elements+=Type
    ( ']' ('@' range=Range)?
    | tuple?=',' (elements+=Type (',' elements+=Type)*)? ']' );

StructType:
    {infer StructType} attributes+=ATTRIBUTE* 'struct';

ReferenceType:
    attributes+=ATTRIBUTE* reference=[Definition:VARIABLE];

McdocType:
    attributes+=ATTRIBUTE* path=MCDOC_PATH;

// A missing type parses, for validation to ask for it.
Field:
    name=Name (optional?='?')? ':' type=Type? MemberBlock;

Member:
    Field | Paste;

Paste:
    reference=[Definition:VARIABLE] NL;

// A '<' on a side excludes that bound.
Range:
      min=NumberValue operator=('..' | '<..') max=NumberValue?
    | min=NumberValue operator=('..<' | '<..<') max=NumberValue
    | operator=('..' | '..<') max=NumberValue
    | value=NumberValue;

NumberValue returns number: INT | FLOAT;

PrimitiveName returns string:
    'int' | 'byte' | 'long' | 'short' | 'string' | 'float' | 'double' | 'number' | 'boolean' | 'any' | 'player' | 'entity' | 'xyz' | 'xy' | 'overworld' | 'nether' | 'end';

// A language word is a valid name. 'Word' repeats the words rather than call the rules which
// hold them, so that completion can tell a name from a type, a kind or a registry.
Name returns string:
    ID | INT | Word;

Word returns string:
    'struct' | 'int' | 'byte' | 'long' | 'short' | 'string' | 'float' | 'double' | 'number' | 'boolean' | 'any' | 'player' | 'entity' | 'xyz' | 'xy' | 'overworld' | 'nether' | 'end'
    | 'name' | 'slug' | 'version' | 'documentation' | 'tags' | 'weak_dependencies'
    | 'feature' | 'input' | 'output' | 'authors' | 'contributors' | 'since' | 'deprecated' | 'experimental'
    | 'state' | 'result' | 'success' | 'macro' | 'storage' | 'arguments'
    | 'function' | 'predicate' | 'loot_table' | 'context_int_provider' | 'context_float_provider' | 'block_tag' | 'entity_type_tag' | 'structure';

// The doc of a line without a block: on the line, or on the next one. The line end comes first
// in the second case, as in MemberBlock, for completion to see what follows it.
fragment End:
    description=DOC NL | NL (description=DOC NL)?;

fragment MemberBlock:
      description=DOC NL (INDENT body+=Member+ DEDENT)?
    | NL ( description=DOC NL (INDENT body+=Member+ DEDENT)?
         | INDENT (description=DOC NL)? body+=Member+ DEDENT )?;
