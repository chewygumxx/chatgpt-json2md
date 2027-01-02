// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/convert.ts
//
//

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Definition, List, RootContent } from "mdast";
import { stringify as yaml } from "yaml";
import { Citations } from "./citations.ts";
import {
    type Exchange,
    exchanges,
    kindOf,
    mergeMessages,
    timestamp,
} from "./conversation.ts";
import { adaptMessage, comment, heading, stringify } from "./markdown.ts";
import { type Message, type Page, parsePage } from "./payload.ts";
import {
    fromFallback,
    fromParts,
    sourceText,
    type TextSource,
    type Warn,
} from "./sources.ts";
import { WIDTH, wrap as wrapProse } from "./wrap.ts";

/** A captured response, as read from a file or standard input. */
export interface Input {
    /** How the front matter names it, such as the file's base name. */
    name: string;
    /** Its bytes, or its text as UTF-8. */
    data: string | Uint8Array;
}

export interface Options {
    /** Where replies' text is read from: `parts` unless stated. */
    source?: TextSource;
    /** Whether prose wraps at 80 columns: `true` unless stated. */
    wrap?: boolean;
    /** Receives what the conversion could not represent. */
    warn?: Warn;
    /** The generator the front matter names: this package unless stated. */
    generator?: { name: string; version: string };
}

const PACKAGE = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { name: string; version: string };

/** The package's name and version. */
export const GENERATOR = { name: PACKAGE.name, version: PACKAGE.version };

function text(data: string | Uint8Array): string {
    return typeof data === "string" ? data : new TextDecoder().decode(data);
}

function sha256(data: string | Uint8Array): string {
    return createHash("sha256").update(data).digest("hex");
}

/** Removes the properties whose value is `null` or `undefined`. */
function compact<T extends Record<string, unknown>>(record: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(record).filter(([, value]) => value != null),
    ) as Partial<T>;
}

/** Word-wraps `text` for an HTML comment, keeping its blank lines. */
function commentText(text: string): string[] {
    return text
        .trim()
        .split("\n")
        .flatMap((line) => {
            const out: string[] = [];
            let current = "";
            for (const word of line.split(/\s+/).filter(Boolean)) {
                if (current && current.length + 1 + word.length > WIDTH) {
                    out.push(current);
                    current = word;
                } else {
                    current = current ? `${current} ${word}` : word;
                }
            }
            out.push(current);
            return out;
        });
}

function attachments(message: Message): string[] {
    const lines: string[] = [];
    for (const part of message.content.parts ?? []) {
        if (typeof part !== "object" || part === null) {
            continue;
        }
        const { content_type, asset_pointer, width, height } = part as Record<
            string,
            unknown
        >;
        if (typeof asset_pointer === "string") {
            const kind = String(content_type).replace(/_asset_pointer$/, "");
            const size =
                typeof width === "number" && typeof height === "number"
                    ? ` ${width}x${height}`
                    : "";
            lines.push(`${kind}: ${asset_pointer}${size}`);
        }
    }
    for (const attachment of message.metadata?.attachments ?? []) {
        if (attachment.name) {
            const type = attachment.mime_type
                ? ` (${attachment.mime_type})`
                : "";
            lines.push(`attachment: ${attachment.name}${type}`);
        }
    }
    return lines;
}

function provenance(message: Message, source?: TextSource): string[] {
    const metadata = message.metadata ?? {};
    const created = timestamp(message.create_time);
    const lines = [`message: ${message.id}`];
    if (created !== null) {
        lines.push(`created: ${created}`);
    }
    if (message.author.role === "assistant") {
        const { model_slug, resolved_model_slug, thinking_effort } = metadata;
        if (model_slug) {
            lines.push(`model: ${model_slug}`);
        }
        if (resolved_model_slug && resolved_model_slug !== model_slug) {
            lines.push(`resolved_model: ${resolved_model_slug}`);
        }
        if (thinking_effort) {
            lines.push(`thinking_effort: ${thinking_effort}`);
        }
    }
    if (message.status && message.status !== "finished_successfully") {
        lines.push(`status: ${message.status}`);
    }
    if (source !== undefined) {
        lines.push(`text_source: ${source}`);
    }
    return [...lines, ...attachments(message)];
}

/**
 * Converts the captured pages of one ChatGPT conversation to a Markdown
 * transcript, with its provenance in YAML front matter and HTML comments,
 * and its web citations as numbered reference links.
 */
export function convert(
    inputs: readonly Input[],
    options: Options = {},
): string {
    const source = options.source ?? "parts";
    const other: TextSource = source === "parts" ? "fallback" : "parts";
    const warn = options.warn ?? (() => {});
    const generator = options.generator ?? GENERATOR;
    if (inputs.length === 0) {
        throw new Error("no captured response to convert");
    }
    const pages: Page[] = inputs.map(({ name, data }) =>
        parsePage(name, text(data)),
    );
    const messages = mergeMessages(pages);
    const citations = new Citations(messages);
    const groups = exchanges(messages);

    const latest = <K extends keyof Page>(key: K): Page[K] | undefined =>
        pages
            .filter((page) => page[key] != null)
            .sort((a, b) => (b.update_time ?? 0) - (a.update_time ?? 0))[0]?.[
            key
        ];
    const conversationId = latest("conversation_id");
    const created =
        latest("create_time") ??
        messages.find((m) => m.create_time)?.create_time;
    const updated =
        latest("update_time") ??
        Math.max(
            0,
            ...messages.map((m) => m.update_time ?? m.create_time ?? 0),
        );
    // A branch copies the messages of the conversation it branched from,
    // the last of them naming that conversation.
    const branchPoint = messages.findLast(
        (message) => message.metadata?.branching_from_conversation_id,
    );
    const branchedFrom = branchPoint?.metadata?.branching_from_conversation_id;
    const title =
        latest("title") ??
        (conversationId
            ? `ChatGPT conversation ${conversationId}`
            : "ChatGPT conversation");

    const body: RootContent[] = [heading(1, title)];
    const replies: Message[] = [];
    let preambles = 0;

    const convertReply = (message: Message): RootContent[] => {
        // A reply holds text in one source at least, or it is omitted.
        const used = sourceText(message, source) === null ? other : source;
        const raw = sourceText(message, used) ?? "";
        const scoped: Warn = (text) => warn(`${message.id}: ${text}`);
        const markdown =
            used === "parts"
                ? fromParts(raw, citations, scoped)
                : fromFallback(raw, citations, scoped);
        return [
            comment(provenance(message, used === source ? undefined : used)),
            ...adaptMessage(markdown),
        ];
    };

    const renderExchange = ({ number, user, assistant }: Exchange): void => {
        if (user !== null) {
            body.push(heading(2, `User ${number}`), comment(provenance(user)));
            const raw = sourceText(user, "parts");
            if (raw !== null) {
                body.push(...adaptMessage(raw));
            }
        }
        if (assistant.length === 0) {
            return;
        }
        body.push(heading(2, `Assistant ${number}`));
        for (const { kind, message } of assistant) {
            if (kind === "preamble") {
                preambles++;
                const raw = sourceText(message, "parts") ?? "";
                const [first = "", ...rest] = provenance(message);
                body.push(
                    comment([
                        first.replace(/^message:/, "preamble:"),
                        ...rest,
                        "",
                        ...commentText(raw),
                    ]),
                );
            } else {
                replies.push(message);
                body.push(...convertReply(message));
            }
        }
    };
    for (const group of groups) {
        renderExchange(group);
    }

    const references = citations.references;
    if (references.length > 0) {
        const list: List = {
            type: "list",
            ordered: true,
            start: 1,
            spread: false,
            children: references.map(({ number, source: cited }) => ({
                type: "listItem",
                spread: false,
                children: [
                    {
                        type: "paragraph",
                        children: [
                            {
                                type: "linkReference",
                                identifier: String(number),
                                label: String(number),
                                referenceType: "full",
                                children: [
                                    { type: "text", value: cited.title },
                                ],
                            },
                            { type: "text", value: `, ${cited.attribution}` },
                        ],
                    },
                ],
            })),
        };
        const definitions: Definition[] = references.map(
            ({ number, source: cited }) => ({
                type: "definition",
                identifier: String(number),
                label: String(number),
                url: cited.url,
                title: null,
            }),
        );
        body.push(heading(2, "References"), list, ...definitions);
    }
    for (const key of citations.unresolved) {
        warn(`citation ${key} matches no source and is dropped`);
    }

    const models = new Map<
        string,
        { slug: string; thinking_effort?: string; messages: number }
    >();
    for (const reply of replies) {
        const slug = reply.metadata?.model_slug ?? "unknown";
        const effort = reply.metadata?.thinking_effort ?? undefined;
        const key = `${slug}\u0000${effort ?? ""}`;
        const entry = models.get(key) ?? {
            slug,
            ...(effort ? { thinking_effort: effort } : {}),
            messages: 0,
        };
        entry.messages++;
        models.set(key, entry);
    }
    const rendered = messages.filter((message) => {
        const kind = kindOf(message);
        return kind === "user" || kind === "reply";
    }).length;
    const complete =
        pages.some((page) => page.page_info?.has_previous_page === false) &&
        pages.some((page) => page.page_info?.has_next_page === false);

    const frontMatter = compact({
        ctime: timestamp(created),
        mtime: timestamp(updated),
        title,
        tags: ["chatgpt", "transcript"],
        provenance: {
            provider: "openai",
            product: "chatgpt",
            conversation: compact({
                id: conversationId,
                url: conversationId
                    ? `https://chatgpt.com/c/${conversationId}`
                    : null,
                created: timestamp(created),
                updated: timestamp(updated),
                default_model: latest("default_model_slug"),
                branched_from:
                    branchPoint && branchedFrom
                        ? compact({
                              id: branchedFrom,
                              url: `https://chatgpt.com/c/${branchedFrom}`,
                              title: branchPoint.metadata
                                  ?.branching_from_conversation_title,
                              message: branchPoint.id,
                          })
                        : null,
            }),
            models: [...models.values()],
            capture: {
                complete,
                messages: messages.length,
                rendered,
                preambles,
                pages: inputs.map(({ name, data }, index) =>
                    compact({
                        file: name,
                        sha256: sha256(data),
                        start_cursor: pages[index]?.page_info?.start_cursor,
                        end_cursor: pages[index]?.page_info?.end_cursor,
                    }),
                ),
            },
            generator: {
                name: generator.name,
                version: generator.version,
                text_source: source,
            },
        },
    });

    const markdown = stringify({
        type: "root",
        children: [
            {
                type: "yaml",
                value: yaml(frontMatter, { lineWidth: 0 }).trimEnd(),
            },
            ...body,
        ],
    });
    return options.wrap === false ? markdown : wrapProse(markdown);
}
