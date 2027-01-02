// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/payload.ts
//
//

/**
 * The parts of a ChatGPT `/backend-api/conversations/{id}` response, and of
 * its `/messages?before={cursor}` pages, that the converter reads. The
 * endpoints are undocumented, so every property is optional but `messages`,
 * and the rest of each object passes through unread.
 */

export interface PageInfo {
    start_cursor?: string | null;
    end_cursor?: string | null;
    has_previous_page?: boolean;
    has_next_page?: boolean;
}

export interface Author {
    role: string;
    name?: string | null;
}

export interface Content {
    content_type: string;
    parts?: unknown[];
    text?: string;
}

export interface MessageMetadata {
    [key: string]: unknown;
    model_slug?: string | null;
    resolved_model_slug?: string | null;
    thinking_effort?: string | null;
    is_visually_hidden_from_conversation?: boolean | null;
    is_user_system_message?: boolean | null;
    is_thinking_preamble_message?: boolean | null;
    model_dil_v2?: { fallbackMarkdown?: string | null } | null;
    attachments?: { name?: string; mime_type?: string }[] | null;
    branching_from_conversation_id?: string | null;
    branching_from_conversation_title?: string | null;
}

export interface Message {
    id: string;
    author: Author;
    create_time?: number | null;
    update_time?: number | null;
    content: Content;
    metadata?: MessageMetadata | null;
    recipient?: string | null;
    channel?: string | null;
    status?: string | null;
}

/** One captured response: a conversation, or a page of its messages. */
export interface Page {
    messages: Message[];
    page_info?: PageInfo | null;
    title?: string | null;
    conversation_id?: string | null;
    create_time?: number | null;
    update_time?: number | null;
    default_model_slug?: string | null;
}

/** Parses one captured response, failing with `name` on what it lacks. */
export function parsePage(name: string, text: string): Page {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch (error) {
        throw new Error(`${name}: not JSON: ${(error as Error).message}`);
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error(`${name}: not a JSON object`);
    }
    const page = value as Partial<Page> & { mapping?: unknown };
    if (!Array.isArray(page.messages)) {
        throw new Error(
            page.mapping === undefined
                ? `${name}: no "messages" array`
                : `${name}: a "mapping" tree, which only the older singular ` +
                      `/backend-api/conversation/{id} endpoint returns, is ` +
                      `not supported`,
        );
    }
    for (const [index, message] of page.messages.entries()) {
        if (
            typeof message?.id !== "string" ||
            typeof message.author?.role !== "string" ||
            typeof message.content?.content_type !== "string"
        ) {
            throw new Error(`${name}: messages[${index}] is malformed`);
        }
    }
    return page as Page;
}
