// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/convert.test.ts
//
//

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exchanges, kindOf, mergeMessages, timestamp } from "./conversation.ts";
import { convert, GENERATOR, type Input } from "./convert.ts";
import { parse } from "./markdown.ts";
import type { Message } from "./payload.ts";

const TRANSCRIPTS = join(import.meta.dir, "..", "transcripts");

/** The committed sample conversations, each its pages and transcript. */
const SAMPLES = readdirSync(TRANSCRIPTS)
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
        const stem = file.slice(0, -".md".length);
        const pages: Input[] = readdirSync(TRANSCRIPTS)
            .filter((page) => page.startsWith(`${stem}_`))
            .filter((page) => page.endsWith(".chatgpt.json"))
            .sort()
            .map((page) => ({
                name: page,
                data: readFileSync(join(TRANSCRIPTS, page)),
            }));
        return {
            stem,
            pages,
            transcript: readFileSync(join(TRANSCRIPTS, file), "utf8"),
        };
    });

function generator(transcript: string) {
    const version = /^ {4}version: (.+)$/m.exec(transcript)?.[1] ?? "";
    return { ...GENERATOR, version };
}

/** The transcript without its front matter. */
function body(markdown: string): string {
    return markdown.slice(markdown.indexOf("\n---\n") + 5);
}

/** The tree of `markdown`, positions dropped and whitespace collapsed. */
function semantics(markdown: string): unknown {
    return JSON.parse(
        JSON.stringify(parse(markdown), (key, value) => {
            if (key === "position") {
                return undefined;
            }
            return typeof value === "string"
                ? value.replace(/\s+/g, " ")
                : value;
        }),
    );
}

function message(
    id: string,
    role: string,
    extra: Partial<Message> = {},
): Message {
    return {
        id,
        author: { role },
        content: { content_type: "text", parts: [id] },
        recipient: "all",
        ...extra,
    };
}

describe("kindOf", () => {
    test("keeps prompts, replies and preambles", () => {
        expect(kindOf(message("u", "user"))).toBe("user");
        expect(kindOf(message("a", "assistant", { channel: "final" }))).toBe(
            "reply",
        );
        expect(
            kindOf(message("p", "assistant", { channel: "commentary" })),
        ).toBe("preamble");
    });

    test("omits tool calls, tool output, thoughts and hidden messages", () => {
        expect(
            kindOf(message("c", "assistant", { recipient: "web.run" })),
        ).toBe("omitted");
        expect(kindOf(message("t", "tool"))).toBe("omitted");
        expect(
            kindOf(
                message("r", "assistant", {
                    content: { content_type: "thoughts" },
                }),
            ),
        ).toBe("omitted");
        expect(
            kindOf(
                message("h", "user", {
                    metadata: { is_visually_hidden_from_conversation: true },
                }),
            ),
        ).toBe("omitted");
    });

    test("omits a reply without text, as a turn's placeholder", () => {
        expect(
            kindOf(
                message("e", "assistant", {
                    channel: "final",
                    status: "in_progress",
                    content: { content_type: "text", parts: [""] },
                }),
            ),
        ).toBe("omitted");
    });
});

describe("mergeMessages", () => {
    test("orders by creation, keeping the latest copy of each message", () => {
        const older = message("b", "assistant", {
            create_time: 2,
            update_time: 2,
        });
        const newer = { ...older, update_time: 3, channel: "final" };
        const merged = mergeMessages([
            { messages: [older] },
            { messages: [message("a", "user", { create_time: 1 }), newer] },
        ]);
        expect(merged.map(({ id }) => id)).toEqual(["a", "b"]);
        expect(merged[1]).toBe(newer);
    });
});

describe("exchanges", () => {
    test("numbers each prompt with what answers it", () => {
        const groups = exchanges([
            message("u1", "user"),
            message("p1", "assistant", { channel: "commentary" }),
            message("a1", "assistant"),
            message("u2", "user"),
            message("a2", "assistant"),
        ]);
        expect(
            groups.map(({ number, user, assistant }) => [
                number,
                user?.id,
                assistant.map(({ kind, message }) => `${kind}:${message.id}`),
            ]),
        ).toEqual([
            [1, "u1", ["preamble:p1", "reply:a1"]],
            [2, "u2", ["reply:a2"]],
        ]);
    });
});

describe("timestamp", () => {
    test("is an RFC 3339 UTC date-time to the second", () => {
        expect(timestamp(1795826569.626746)).toBe("2026-11-28T00:42:49Z");
        expect(timestamp(null)).toBeNull();
    });
});

describe("convert", () => {
    test("fails without a messages array", () => {
        expect(() => convert([{ name: "x.json", data: "{}" }])).toThrow(
            'x.json: no "messages" array',
        );
    });

    for (const { stem, pages, transcript } of SAMPLES) {
        describe(stem, () => {
            test("reproduces the committed transcript", () => {
                expect(
                    convert(pages, { generator: generator(transcript) }),
                ).toBe(transcript);
            });

            test("is the same whatever the order of the pages", () => {
                const reversed = convert([...pages].reverse());
                expect(body(reversed)).toBe(body(transcript));
            });

            test("wraps without changing what the Markdown means", () => {
                const unwrapped = convert(pages, {
                    wrap: false,
                    generator: generator(transcript),
                });
                expect(semantics(transcript)).toEqual(semantics(unwrapped));
            });

            test("converts fallbackMarkdown to the same links and sources", () => {
                const links = (markdown: string) =>
                    [
                        ...body(markdown).matchAll(
                            /\]\((https?:[^)\s]+)\)|^\[\d+\]: (.+)$/gm,
                        ),
                    ]
                        .map(([, url, definition]) => url ?? definition)
                        .sort();
                const fallback = convert(pages, { source: "fallback" });
                expect(links(fallback)).toEqual(links(transcript));
                // Only a user's message may quote the markers verbatim.
                const markers = (markdown: string) =>
                    markdown.match(/[\u{E200}-\u{E202}]|^:::/gmu)?.length;
                expect(markers(fallback)).toBe(markers(transcript));
            });

            test("leaves none of the interface's components", () => {
                expect(transcript).not.toMatch(
                    /<\/?(?:Cite|FileCite|MemoryCite|CodeBlock|WritingBlock|escape)\b/,
                );
            });
        });
    }

    test("records a message that had not finished when captured", () => {
        const page = {
            messages: [
                message("u", "user"),
                message("a", "assistant", { status: "in_progress" }),
            ],
        };
        const markdown = convert([
            { name: "p.json", data: JSON.stringify(page) },
        ]);
        expect(markdown).toContain("message: a\nstatus: in_progress\n-->");
        expect(markdown).not.toContain("message: u\nstatus:");
    });

    test("records the conversation a branch branched from", () => {
        const page = {
            conversation_id: "b",
            messages: [
                message("u", "user"),
                message("a", "assistant", {
                    metadata: {
                        branching_from_conversation_id: "c",
                        branching_from_conversation_title: "Origin",
                    },
                }),
                message("v", "user"),
            ],
        };
        const markdown = convert([
            { name: "p.json", data: JSON.stringify(page) },
        ]);
        expect(markdown).toContain(
            "    branched_from:\n" +
                "      id: c\n" +
                "      url: https://chatgpt.com/c/c\n" +
                "      title: Origin\n" +
                "      message: a\n",
        );
    });

    test("pages that overlap make one conversation", () => {
        const name = (page: string) => join(TRANSCRIPTS, page);
        const read = (page: string): Input => ({
            name: page,
            data: readFileSync(name(page)),
        });
        // The first page is the start of the second, which is complete.
        const first = read("2026-12-12_herdr-to-tmux-pre-spec_0.chatgpt.json");
        const second = read("2026-12-12_herdr-to-tmux-pre-spec_1.chatgpt.json");
        expect(body(convert([first, second]))).toBe(body(convert([second])));
    });
});
