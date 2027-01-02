// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/wrap.ts
//
//

import type { Nodes } from "mdast";
import { parse } from "./markdown.ts";

/** The column prose wraps at, as markdownlint's MD013 checks. */
export const WIDTH = 80;

/**
 * A word that could start a block construct that interrupts a paragraph,
 * were a line to begin with it: a list item, heading, block quote, thematic
 * break, setext underline, fence, HTML block or table.
 */
function opensBlock(word: string): boolean {
    return (
        /^(?:[-+*]|\d{1,9}[.)]|#{1,6}|[-*_=]+)$/.test(word) ||
        /^(?:[>|]|`{3}|~{3})/.test(word) ||
        // An autolink cannot open an HTML block; any other tag might.
        (word.startsWith("<") && !/^<[a-z][a-z\d+.-]{1,31}:/i.test(word))
    );
}

function length(text: string): number {
    return [...text].length;
}

/**
 * Breaks `content` into lines that fit `WIDTH` after their prefixes,
 * only at a single space whose following word cannot open a block and
 * whose preceding word does not end in a backslash, which would make the
 * break a hard one.
 */
function breakLine(prefix: string, indent: string, content: string): string[] {
    const words = content.split(" ");
    const lines: string[] = [];
    let line = words.shift() as string;
    for (const word of words) {
        const candidate = `${line} ${word}`;
        const width = length(lines.length === 0 ? prefix : indent);
        if (
            length(candidate) + width <= WIDTH ||
            line === "" ||
            word === "" ||
            line.endsWith(" ") ||
            line.endsWith("\\") ||
            opensBlock(word)
        ) {
            line = candidate;
        } else {
            lines.push(line);
            line = word;
        }
    }
    lines.push(line);
    return lines.map((text, index) => (index === 0 ? prefix : indent) + text);
}

function* paragraphs(node: Nodes): Generator<Nodes> {
    if (node.type === "paragraph") {
        yield node;
        return;
    }
    if ("children" in node) {
        for (const child of node.children) {
            yield* paragraphs(child);
        }
    }
}

/**
 * Wraps the prose of `markdown` at `WIDTH` columns, splitting each line of a
 * paragraph that overflows at spaces, which CommonMark reads as the same
 * soft line breaks. Headings, tables, code, HTML and definitions are left
 * as they are, as markdownlint allows them to overflow.
 */
export function wrap(markdown: string): string {
    const lines = markdown.split("\n");
    const root = parse(markdown);
    const replacements = new Map<number, string[]>();
    for (const paragraph of paragraphs(root)) {
        const { start, end } = paragraph.position ?? {};
        if (start === undefined || end === undefined) {
            continue;
        }
        const first = lines[start.line - 1] as string;
        const prefix = first.slice(0, start.column - 1);
        const indent = prefix.replace(/[^>]/g, " ");
        for (let number = start.line; number <= end.line; number++) {
            const line = lines[number - 1] as string;
            const lead = number === start.line ? prefix : indent;
            if (length(line) <= WIDTH || !line.startsWith(lead)) {
                continue;
            }
            const content = line.slice(lead.length);
            if (/^\s/.test(content)) {
                continue;
            }
            replacements.set(number, breakLine(lead, indent, content));
        }
    }
    return lines
        .flatMap((line, index) => replacements.get(index + 1) ?? [line])
        .join("\n");
}
