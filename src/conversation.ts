// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/conversation.ts
//
//

import type { Message, Page } from "./payload.ts";
import { sourceText } from "./sources.ts";

/** What a message is to the transcript. */
export type Kind = "user" | "reply" | "preamble" | "omitted";

/**
 * Classifies a message as the ChatGPT interface shows it: the user's
 * prompts, the assistant's final replies, and the short preambles the
 * assistant posts before it replies. Tool calls and their output, thoughts,
 * reasoning summaries, hidden system context and replies without text are
 * omitted.
 */
export function kindOf(message: Message): Kind {
    const metadata = message.metadata ?? {};
    if (
        metadata.is_visually_hidden_from_conversation === true ||
        metadata.is_user_system_message === true
    ) {
        return "omitted";
    }
    const type = message.content.content_type;
    if (message.author.role === "user") {
        return type === "text" || type === "multimodal_text"
            ? "user"
            : "omitted";
    }
    if (
        message.author.role !== "assistant" ||
        type !== "text" ||
        (message.recipient ?? "all") !== "all"
    ) {
        return "omitted";
    }
    // The interface shows nothing for a reply without text, such as the
    // placeholder of a turn still in progress when a later reply took over.
    if (
        sourceText(message, "parts") === null &&
        sourceText(message, "fallback") === null
    ) {
        return "omitted";
    }
    if (
        metadata.is_thinking_preamble_message === true ||
        message.channel === "commentary"
    ) {
        return "preamble";
    }
    return message.channel == null || message.channel === "final"
        ? "reply"
        : "omitted";
}

/**
 * The messages of every page, each once, in the order they were created.
 * Where pages overlap, the copy updated last wins; a message without a
 * creation time keeps its place after the one before it.
 */
export function mergeMessages(pages: readonly Page[]): Message[] {
    const byId = new Map<string, { message: Message; order: number }>();
    let order = 0;
    for (const page of pages) {
        for (const message of page.messages) {
            const seen = byId.get(message.id);
            if (seen === undefined) {
                byId.set(message.id, { message, order: order++ });
            } else if (
                (message.update_time ?? 0) >= (seen.message.update_time ?? 0)
            ) {
                seen.message = message;
            }
        }
    }
    const entries = [...byId.values()].sort((a, b) => a.order - b.order);
    let last = Number.NEGATIVE_INFINITY;
    const keyed = entries.map(({ message, order }) => {
        last = message.create_time ?? last;
        return { message, order, time: last };
    });
    return keyed
        .sort((a, b) => a.time - b.time || a.order - b.order)
        .map(({ message }) => message);
}

/** A user's message and what the assistant posted in answer to it. */
export interface Exchange {
    number: number;
    user: Message | null;
    assistant: { kind: "reply" | "preamble"; message: Message }[];
}

/** Groups the shown messages into numbered exchanges. */
export function exchanges(messages: readonly Message[]): Exchange[] {
    const result: Exchange[] = [];
    let current: Exchange | undefined;
    for (const message of messages) {
        const kind = kindOf(message);
        if (kind === "omitted") {
            continue;
        }
        if (kind === "user") {
            current = {
                number: result.length + 1,
                user: message,
                assistant: [],
            };
            result.push(current);
            continue;
        }
        if (current === undefined) {
            current = { number: result.length + 1, user: null, assistant: [] };
            result.push(current);
        }
        current.assistant.push({ kind, message });
    }
    return result;
}

/** Formats seconds since the epoch as an RFC 3339 UTC date-time. */
export function timestamp(seconds: number | null | undefined): string | null {
    if (typeof seconds !== "number" || !Number.isFinite(seconds)) {
        return null;
    }
    return new Date(Math.floor(seconds) * 1000)
        .toISOString()
        .replace(".000Z", "Z");
}
