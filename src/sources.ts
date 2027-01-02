// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/sources.ts
//
//

import { appendCitation, type Citations } from "./citations.ts";
import type { Message } from "./payload.ts";

/**
 * Where the text of an assistant's reply is read from:
 *
 * - `parts`: `content.parts`, the Markdown the model wrote, with the
 *   interface's components, such as `<Cite ref="…"/>`, written inline as
 *   JSX-like tags.
 * - `fallback`: `metadata.model_dil_v2.fallbackMarkdown`, the Markdown the
 *   interface derives from it, with citations and links as markers in the
 *   Unicode private use area and punctuation escaped.
 */
export type TextSource = "parts" | "fallback";

export const TEXT_SOURCES: readonly TextSource[] = ["parts", "fallback"];

/** What converting a reply's text met but could not represent. */
export type Warn = (message: string) => void;

const FENCE = /^(\s*)(`{3,}|~{3,})/;

interface Fence {
    char: string;
    length: number;
}

function closes(line: string, fence: Fence): boolean {
    const match = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
    return (
        match !== null &&
        match[1]?.[0] === fence.char &&
        match[1].length >= fence.length
    );
}

/**
 * Rewrites each line of `text` outside fenced code with `rewrite`, which
 * also sees the lines that follow it and may take some of them.
 */
function outsideFences(
    text: string,
    rewrite: (line: string, rest: string[]) => string,
    {
        open = (line: string) => line,
        close = (line: string) => line,
    }: {
        open?: (line: string) => string;
        close?: (line: string) => string;
    } = {},
): string {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const out: string[] = [];
    let fence: Fence | null = null;
    while (lines.length > 0) {
        let line = lines.shift() as string;
        if (fence !== null) {
            line = close(line);
            if (closes(line, fence)) {
                fence = null;
            }
            out.push(line);
            continue;
        }
        line = open(line);
        const opened = FENCE.exec(line);
        if (opened?.[2] !== undefined) {
            fence = { char: opened[2][0] as string, length: opened[2].length };
            out.push(line);
            continue;
        }
        out.push(rewrite(line, lines));
    }
    return out.join("\n");
}

/** Applies `rewrite` to the stretches of `line` outside code spans. */
function outsideCodeSpans(
    line: string,
    rewrite: (text: string, done: string) => string,
): string {
    let done = "";
    let index = 0;
    while (index < line.length) {
        const tick = line.indexOf("`", index);
        if (tick === -1) {
            break;
        }
        const run = /^`+/.exec(line.slice(tick))?.[0] as string;
        const end = new RegExp(`(?<!\`)${run}(?!\`)`, "g");
        end.lastIndex = tick + run.length;
        const closed = end.exec(line);
        if (closed === null) {
            done = rewrite(line.slice(index, tick + run.length), done);
            index = tick + run.length;
            continue;
        }
        done = rewrite(line.slice(index, tick), done);
        done += line.slice(tick, closed.index + run.length);
        index = closed.index + run.length;
    }
    return rewrite(line.slice(index), done);
}

function fenceFor(code: string): string {
    const longest = Math.max(
        2,
        ...[...code.matchAll(/`+/g)].map(([run]) => run.length),
    );
    return "`".repeat(longest + 1);
}

const PARTS_TAG = /<(\/?)([A-Za-z][\w.]*)((?:\s+[^>]*?)?)\s*(\/?)>/g;

function citeKeys(attributes: string): string[] {
    const single = /\bref\s*=\s*"([^"]*)"/.exec(attributes);
    if (single?.[1] !== undefined) {
        return [single[1]];
    }
    const many = /\brefs\s*=\s*\{(\[[^\]]*\])\}/.exec(attributes);
    if (many?.[1] !== undefined) {
        try {
            const keys: unknown = JSON.parse(many[1]);
            if (Array.isArray(keys)) {
                return keys.filter((key) => typeof key === "string");
            }
        } catch {
            // Reported by the caller as an unresolved citation.
        }
    }
    return [];
}

/** Tags of the interface that carry nothing a transcript keeps. */
const DROPPED = new Set(["FileCite", "MemoryCite", "escape", "WritingBlock"]);

const MARKER =
    /\u{E200}([^\u{E200}-\u{E202}]*)\u{E202}([^\u{E200}\u{E201}]*)\u{E201}/gu;

/** The citation keys of a `genui` marker's JSON, or `null` for another. */
function genuiKeys(json: string): string[] | null {
    let value: unknown;
    try {
        value = JSON.parse(json);
    } catch {
        return null;
    }
    const citation = (value as { citation?: unknown } | null)?.citation as
        | { ref?: unknown; refs?: unknown }
        | undefined;
    if (typeof citation !== "object" || citation === null) {
        return null;
    }
    const keys = Array.isArray(citation.refs) ? citation.refs : [citation.ref];
    return keys.filter((key): key is string => typeof key === "string");
}

/**
 * Replaces the interface's markers in `line`, each a type and its fields
 * between characters of the Unicode private use area: a `cite` marker, or
 * a `genui` marker whose JSON is a citation, becomes a citation; a `url`
 * marker a link; and a `filecite` marker nothing. The markers never occur
 * in code, but a link's label may be code, so they are replaced across code
 * spans.
 */
function replaceMarkers(line: string, citations: Citations, warn: Warn) {
    let result = "";
    let index = 0;
    for (const match of line.matchAll(MARKER)) {
        const [marker, type = "", body = ""] = match;
        result += line.slice(index, match.index);
        index = match.index + marker.length;
        const fields = body.split("\u{E202}");
        if (type === "cite") {
            result = appendCitation(result, citations.cite(fields));
        } else if (type === "genui") {
            const keys = genuiKeys(body);
            if (keys === null) {
                warn(`unknown genui marker ${body} dropped`);
            } else {
                if (keys.length === 0) {
                    warn(`unreadable citation ${body}`);
                }
                result = appendCitation(result, citations.cite(keys));
            }
        } else if (type === "url" && fields.length === 2) {
            result += `[${fields[0]}](${fields[1]})`;
        } else if (type !== "filecite") {
            warn(`unknown marker ${type} dropped`);
        }
    }
    return result + line.slice(index);
}

/**
 * Converts the Markdown of `content.parts` to plain GitHub Flavored
 * Markdown: `<Cite>`, or a `genui` citation marker, becomes a citation,
 * `<CodeBlock>` a fenced code block, a `<WritingBlock>` document its
 * content, and the `<escape>` around a code block, `<FileCite>` and
 * `<MemoryCite>` nothing.
 */
export function fromParts(
    text: string,
    citations: Citations,
    warn: Warn,
): string {
    return outsideFences(
        text,
        (line, rest) => {
            const block = /^(\s*)<CodeBlock\b([^>]*)>(.*)$/.exec(line);
            if (block !== null) {
                const [, indent = "", attributes = "", first = ""] = block;
                const code: string[] = [];
                let tail = first;
                while (!tail.includes("</CodeBlock>")) {
                    code.push(tail);
                    if (rest.length === 0) {
                        warn("<CodeBlock> is never closed");
                        tail = "</CodeBlock>";
                        break;
                    }
                    tail = rest.shift() as string;
                }
                const [last = "", after = ""] = tail.split("</CodeBlock>");
                if (last.trim() !== "") {
                    code.push(last);
                }
                const body = code.join("\n");
                const language =
                    /\blanguage\s*=\s*"([^"]*)"/.exec(attributes)?.[1] ?? "";
                const fence = fenceFor(body);
                return [
                    "",
                    `${indent}${fence}${language}`,
                    ...code.map((codeLine) => `${indent}${codeLine}`),
                    `${indent}${fence}`,
                    "",
                    after.trim() === "" ? "" : `${indent}${after.trim()}`,
                ].join("\n");
            }
            const marked = replaceMarkers(line, citations, warn);
            return outsideCodeSpans(marked, (segment, done) => {
                let result = done;
                let index = 0;
                for (const match of segment.matchAll(PARTS_TAG)) {
                    const [tag, , name = "", attributes = ""] = match;
                    result += segment.slice(index, match.index);
                    index = match.index + tag.length;
                    if (name === "Cite") {
                        const keys = citeKeys(attributes);
                        if (keys.length === 0) {
                            warn(`unreadable citation ${tag}`);
                        }
                        result = appendCitation(result, citations.cite(keys));
                    } else if (!DROPPED.has(name)) {
                        if (/^[A-Z]/.test(name)) {
                            warn(`unknown component <${name}> kept as is`);
                        }
                        result += tag;
                    }
                }
                return result + segment.slice(index);
            });
        },
        {
            open: (line) => line.replace(/^(\s*)<escape>(?=`{3,}|~{3,})/, "$1"),
            close: (line) =>
                line.replace(/^(\s*(?:`{3,}|~{3,}))<\/escape>/, "$1"),
        },
    );
}

/**
 * Converts `fallbackMarkdown` to plain GitHub Flavored Markdown: a `cite`
 * marker, or a `genui` citation marker, becomes a citation, a `url` marker
 * a link, the `:::writing` directive around a document its content, and a
 * `filecite` marker nothing.
 */
export function fromFallback(
    text: string,
    citations: Citations,
    warn: Warn,
): string {
    let writing = 0;
    return outsideFences(text, (line) => {
        if (/^\s*:::writing\{[^}]*\}\s*$/.test(line)) {
            writing++;
            return "";
        }
        if (writing > 0 && /^\s*:::\s*$/.test(line)) {
            writing--;
            return "";
        }
        if (/^\s*:::/.test(line)) {
            warn(`unknown directive ${line.trim()} kept as is`);
        }
        return replaceMarkers(line, citations, warn);
    });
}

/** The text a message's chosen source holds, or `null` if it holds none. */
export function sourceText(
    message: Message,
    source: TextSource,
): string | null {
    if (source === "fallback") {
        const text = message.metadata?.model_dil_v2?.fallbackMarkdown;
        return typeof text === "string" && text.trim() !== "" ? text : null;
    }
    const parts = (message.content.parts ?? []).filter(
        (part): part is string => typeof part === "string",
    );
    const text = parts.join("\n\n");
    return text.trim() === "" ? null : text;
}
