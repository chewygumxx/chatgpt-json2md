// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/markdown.ts
//
//

import type {
    Definition,
    Heading,
    LinkReference,
    Nodes,
    Parents,
    Root,
    RootContent,
} from "mdast";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify, { type Options } from "remark-stringify";
import { unified } from "unified";
import { CITE_SCHEME } from "./citations.ts";

const parser = unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm);

/** The house style of `@chewygumxx/remark-preset` and its markdownlint. */
const STYLE: Options = {
    bullet: "-",
    emphasis: "*",
    strong: "*",
    fence: "`",
    fences: true,
    rule: "-",
    listItemIndent: "one",
    incrementListMarker: true,
    resourceLink: false,
    // Definitions, the citations' among them, read as one block.
    join: [
        (left, right) =>
            left.type === "definition" && right.type === "definition"
                ? 0
                : undefined,
    ],
};

const stringifier = unified()
    .use(remarkFrontmatter)
    .use(remarkGfm)
    .use(remarkStringify, STYLE);

/** Parses GitHub Flavored Markdown with front matter. */
export function parse(markdown: string): Root {
    return parser.parse(markdown);
}

/** Writes `root` in the house style. */
export function stringify(root: Root): string {
    return stringifier.stringify(root);
}

function isParent(node: Nodes): node is Parents {
    return "children" in node;
}

/**
 * Replaces each node `replace` returns for: an array replaces the node, and
 * `undefined` keeps it and descends into it.
 */
function rewrite(
    node: Nodes,
    replace: (child: RootContent) => RootContent[] | undefined,
): void {
    if (!isParent(node)) {
        return;
    }
    const children: RootContent[] = [];
    for (const child of node.children as RootContent[]) {
        const replaced = replace(child);
        if (replaced === undefined) {
            rewrite(child, replace);
            children.push(child);
        } else {
            children.push(...replaced);
        }
    }
    (node as { children: RootContent[] }).children = children;
}

function* walk(node: Nodes): Generator<Nodes> {
    yield node;
    if (isParent(node)) {
        for (const child of node.children) {
            yield* walk(child);
        }
    }
}

const ANNOTATIONS =
    /^<response-annotations>\s*([\s\S]*?)\s*<\/response-annotations>$/;

/** One passage of a reply that the user annotated, as the interface sends. */
interface Annotation {
    id?: unknown;
    text?: unknown;
    annotation?: unknown;
    source?: {
        messageId?: unknown;
        startOffset?: unknown;
        endOffset?: unknown;
    };
}

/**
 * The nodes for a `<response-annotations>` block, which the interface puts
 * in a prompt for the passages of its replies that the user highlighted,
 * as JSON: under a heading one level below `depth`, each passage becomes a
 * block quote, after a comment naming it and the message it quotes, and the
 * user's note on it, Markdown, follows. `undefined` if `html` is not one.
 */
function annotations(html: string, depth: number): RootContent[] | undefined {
    const json = ANNOTATIONS.exec(html.trim())?.[1];
    if (json === undefined) {
        return undefined;
    }
    let value: unknown;
    try {
        value = JSON.parse(json);
    } catch {
        return undefined;
    }
    if (!Array.isArray(value)) {
        return undefined;
    }
    const passages = (value as (Annotation | null)[]).filter(
        (annotation) => typeof annotation?.text === "string",
    ) as (Annotation & { text: string })[];
    return passages.flatMap(({ id, text, annotation, source }, index) => {
        const lines: string[] = [];
        if (typeof id === "string") {
            lines.push(`annotation: ${id}`);
        }
        if (typeof source?.messageId === "string") {
            lines.push(`message: ${source.messageId}`);
        }
        const { startOffset: start, endOffset: end } = source ?? {};
        if (typeof start === "number" && typeof end === "number") {
            lines.push(`offsets: ${start}-${end}`);
        }
        const quote: RootContent = {
            type: "blockquote",
            children: text
                .split(/\n+/)
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => ({
                    type: "paragraph",
                    children: [{ type: "text", value: line }],
                })),
        };
        const note =
            typeof annotation === "string" ? parse(annotation).children : [];
        return [
            heading(
                Math.min(6, depth + 1) as Heading["depth"],
                `Annotation ${index + 1}`,
            ),
            ...(lines.length > 0 ? [comment(lines)] : []),
            quote,
            ...note,
        ];
    });
}

/** Expands each top-level `<response-annotations>` block of `root`. */
function expandAnnotations(root: Root): void {
    let depth = 2;
    root.children = root.children.flatMap((node) => {
        if (node.type === "heading") {
            depth = node.depth;
        }
        return node.type === "html"
            ? (annotations(node.value, depth) ?? [node])
            : [node];
    });
}

/**
 * Adapts the Markdown of one message for its place in a transcript under a
 * level 2 heading:
 *
 * - a prompt's response annotations become block quotes and notes;
 * - its headings descend to level 3 and below, never skipping a level;
 * - its own reference links become inline links, so that its definitions
 *   cannot meet another message's or the citations';
 * - citation placeholders become reference links to the numbered sources;
 * - fenced code without a language is marked `text`.
 */
export function adaptMessage(markdown: string): RootContent[] {
    const root = parse(markdown);
    expandAnnotations(root);
    const definitions = new Map<string, Definition>();
    for (const node of walk(root)) {
        if (node.type === "definition") {
            definitions.set(node.identifier, node);
        }
    }
    rewrite(root, (node) => {
        if (node.type === "definition") {
            return [];
        }
        if (node.type === "linkReference" || node.type === "imageReference") {
            const definition = definitions.get(node.identifier);
            if (definition === undefined) {
                return undefined;
            }
            const { url, title } = definition;
            if (node.type === "imageReference") {
                return [{ type: "image", url, title, alt: node.alt }];
            }
            return [{ type: "link", url, title, children: node.children }];
        }
        if (node.type === "link" && node.url.startsWith(CITE_SCHEME)) {
            const number = node.url.slice(CITE_SCHEME.length);
            const reference: LinkReference = {
                type: "linkReference",
                identifier: number,
                label: number,
                referenceType: "full",
                children: node.children,
            };
            return [reference];
        }
        return undefined;
    });
    emphasisToHeadings(root);
    const headings = [...walk(root)].filter(
        (node): node is Heading => node.type === "heading",
    );
    for (const heading of headings) {
        trimHeading(heading);
    }
    const shift = 3 - Math.min(3, ...headings.map(({ depth }) => depth));
    let previous = 2;
    for (const heading of headings) {
        const depth = Math.min(6, heading.depth + shift, previous + 1);
        heading.depth = depth as Heading["depth"];
        previous = depth;
    }
    for (const node of walk(root)) {
        if (node.type === "code" && !node.lang) {
            node.lang = "text";
        }
        if (node.type === "text") {
            node.value = node.value.replaceAll("\t", "    ");
        }
        if (isParent(node)) {
            separateBlockquotes(node);
        }
    }
    return root.children;
}

/** The punctuation markdownlint's MD026 rejects at the end of a heading. */
const TRAILING = /[.,;:!。，；：！]+$/;

/** Drops the punctuation that ends a heading. */
function trimHeading(node: Heading): void {
    let last = node.children.at(-1);
    while (last !== undefined && last.type !== "text" && isParent(last)) {
        last = last.children.at(-1);
    }
    if (last?.type === "text") {
        last.value = last.value.trimEnd().replace(TRAILING, "");
    }
}

/**
 * Makes a heading of each top-level paragraph that is nothing but bold or
 * italic text without closing punctuation, which markdownlint's MD036
 * takes for a heading written as emphasis. It descends one level below the
 * heading before it.
 */
function emphasisToHeadings(root: Root): void {
    let depth = 2;
    root.children = root.children.map((node) => {
        if (node.type === "heading") {
            depth = node.depth;
            return node;
        }
        const [only] = node.type === "paragraph" ? node.children : [];
        if (
            node.type !== "paragraph" ||
            node.children.length !== 1 ||
            (only?.type !== "strong" && only?.type !== "emphasis")
        ) {
            return node;
        }
        // MD036 checks only emphasis of plain text: a link, code or nested
        // emphasis, such as a bold link to a file, is no heading.
        const [words] = only.children;
        if (
            only.children.length !== 1 ||
            words?.type !== "text" ||
            words.value.includes("\n") ||
            /[.,;:!?。，；：！？]$/.test(words.value.trim())
        ) {
            return node;
        }
        return {
            type: "heading",
            depth: Math.min(6, depth + 1) as Heading["depth"],
            children: only.children,
        };
    });
}

/**
 * Separates adjacent block quotes with an empty HTML comment, as the blank
 * line between them alone fails markdownlint's MD028.
 */
function separateBlockquotes(node: Parents): void {
    const children = node.children as RootContent[];
    for (let index = children.length - 1; index > 0; index--) {
        if (
            children[index]?.type === "blockquote" &&
            children[index - 1]?.type === "blockquote"
        ) {
            children.splice(index, 0, { type: "html", value: "<!-- -->" });
        }
    }
}

/** A level `depth` heading of plain text. */
export function heading(depth: Heading["depth"], text: string): Heading {
    return {
        type: "heading",
        depth,
        children: [{ type: "text", value: text }],
    };
}

/** An HTML comment holding `lines`, none of which can close it early. */
export function comment(lines: readonly string[]): RootContent {
    const body = lines.map((line) => line.replaceAll("-->", "-- >"));
    return { type: "html", value: ["<!--", ...body, "-->"].join("\n") };
}
