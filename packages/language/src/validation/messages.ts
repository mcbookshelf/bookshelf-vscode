import type { AstNode } from 'langium';

export function lineOf(node: AstNode): number {
    return (node.$cstNode?.range.start.line ?? 0) + 1;
}

export function dollar(name: string): string {
    return "'$" + name + "'";
}

export function braced(name: string, key?: string): string {
    const inside = key === undefined ? name : name + '.' + key;
    return "'${" + inside + "}'";
}

export function article(word: string): string {
    return /^[aeiou]/.test(word) ? 'an' : 'a';
}
