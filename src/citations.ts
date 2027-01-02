// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/citations.ts
//
//

import type { Message } from "./payload.ts";

/** A web page the assistant cited. */
export interface Source {
    url: string;
    title: string;
    attribution: string;
}

/** A cited source and the number its references share. */
export interface Reference {
    number: number;
    source: Source;
}

/**
 * The scheme of the placeholder links a text source writes for a citation,
 * which the Markdown pass turns into numbered reference links.
 */
export const CITE_SCHEME = "json2md-cite:";

interface RefId {
    turn_index: number;
    ref_type: string;
    ref_index: number;
}

function isRefId(value: unknown): value is RefId {
    const ref = value as Partial<RefId> | null;
    return (
        typeof ref === "object" &&
        ref !== null &&
        typeof ref.turn_index === "number" &&
        typeof ref.ref_type === "string" &&
        typeof ref.ref_index === "number"
    );
}

function hostname(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return url;
    }
}

function escapeLabel(text: string): string {
    return text.replace(/[\\[\]]/g, "\\$&");
}

/**
 * The web sources of a conversation, keyed as the assistant's citation
 * markers name them, such as `turn209800search0`, and numbered in the order
 * the transcript first cites them.
 */
export class Citations {
    readonly #sources = new Map<string, Source>();
    readonly #numbers = new Map<string, Reference>();
    readonly #unresolved = new Set<string>();

    constructor(messages: readonly Message[]) {
        const visit = (value: unknown): void => {
            if (Array.isArray(value)) {
                for (const item of value) {
                    visit(item);
                }
                return;
            }
            if (typeof value !== "object" || value === null) {
                return;
            }
            const record = value as Record<string, unknown>;
            if (isRefId(record.ref_id) && typeof record.url === "string") {
                const { turn_index, ref_type, ref_index } = record.ref_id;
                const key = `turn${turn_index}${ref_type}${ref_index}`;
                if (!this.#sources.has(key)) {
                    const title =
                        typeof record.title === "string" && record.title
                            ? record.title
                            : record.url;
                    const attribution =
                        typeof record.attribution === "string" &&
                        record.attribution
                            ? record.attribution
                            : hostname(record.url);
                    this.#sources.set(key, {
                        url: record.url,
                        title: title.replace(/\s+/g, " ").trim(),
                        attribution,
                    });
                }
            }
            for (const child of Object.values(record)) {
                visit(child);
            }
        };
        for (const message of messages) {
            visit(message.metadata);
        }
    }

    /**
     * Returns the placeholder links for a citation of `keys`, wrapped in
     * parentheses, or nothing when none of them resolves.
     */
    cite(keys: readonly string[]): string {
        const links: string[] = [];
        const seen = new Set<number>();
        for (const key of keys) {
            const source = this.#sources.get(key);
            if (source === undefined) {
                this.#unresolved.add(key);
                continue;
            }
            let reference = this.#numbers.get(source.url);
            if (reference === undefined) {
                reference = { number: this.#numbers.size + 1, source };
                this.#numbers.set(source.url, reference);
            }
            if (!seen.has(reference.number)) {
                seen.add(reference.number);
                links.push(
                    `[${escapeLabel(source.attribution)}](${CITE_SCHEME}${reference.number})`,
                );
            }
        }
        return links.length === 0 ? "" : `(${links.join(", ")})`;
    }

    /** The cited sources, in the order of their numbers. */
    get references(): Reference[] {
        return [...this.#numbers.values()];
    }

    /** The citation keys no source in the conversation matched. */
    get unresolved(): string[] {
        return [...this.#unresolved];
    }
}

/**
 * Appends `citation` to `text`, before the punctuation that ends it, so that
 * `object. ` and a citation read `object (…).`.
 */
export function appendCitation(text: string, citation: string): string {
    if (citation === "") {
        return text;
    }
    // The punctuation may be escaped, as fallbackMarkdown escapes it.
    const match = /(?<=[^\s\\])(\\?[.,;:!?])?\s*$/.exec(text);
    if (match === null) {
        return `${text}${citation}`;
    }
    const head = text.slice(0, match.index);
    return `${head} ${citation}${match[1] ?? ""}`;
}
