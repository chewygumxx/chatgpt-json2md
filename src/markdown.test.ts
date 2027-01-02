// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/markdown.test.ts
//
//

import { describe, expect, test } from "bun:test";
import { adaptMessage, comment, stringify } from "./markdown.ts";
import { wrap } from "./wrap.ts";

function adapt(markdown: string): string {
    return stringify({ type: "root", children: adaptMessage(markdown) });
}

describe("adaptMessage", () => {
    test("moves headings to level 3 and below without skipping a level", () => {
        expect(adapt("# One\n\n### Two\n\n## Three\n\n###### Four")).toBe(
            "### One\n\n#### Two\n\n#### Three\n\n##### Four\n",
        );
    });

    test("drops the punctuation that ends a heading", () => {
        expect(adapt("### Note:\n\n### *Done!*\n\n### Why?")).toBe(
            "### Note\n\n### *Done*\n\n### Why?\n",
        );
    });

    test("makes a heading of a paragraph of bold text alone", () => {
        expect(adapt("### Part\n\n**Section one**\n\n**Not one.**")).toBe(
            "### Part\n\n#### Section one\n\n**Not one.**\n",
        );
    });

    test("leaves bold text with a link or code a paragraph", () => {
        const text = "**[a.mjs](sandbox:/mnt/data/a.mjs)**\n\n**Run `a`**\n";
        expect(adapt(text)).toBe(text);
    });

    test("expands response annotations into quotes and notes", () => {
        const json = JSON.stringify([
            {
                id: "n1",
                text: "2. First passage\nits next line",
                source: { messageId: "m1", startOffset: 4, endOffset: 30 },
            },
            { id: "n2", text: "Second", annotation: "> Mine\n\nA `note`" },
        ]);
        const text =
            "# Response annotations:\n\n<response-annotations>\n" +
            `${json}\n</response-annotations>\n\n## My request:\nWhy?`;
        expect(adapt(text)).toBe(
            "### Response annotations\n\n#### Annotation 1\n\n" +
                "<!--\nannotation: n1\nmessage: m1\noffsets: 4-30\n-->\n\n" +
                "> 2\\. First passage\n>\n> its next line\n\n" +
                "#### Annotation 2\n\n<!--\nannotation: n2\n-->\n\n" +
                "> Second\n\n<!-- -->\n\n> Mine\n\nA `note`\n\n" +
                "#### My request\n\nWhy?\n",
        );
    });

    test("leaves response annotations that are not JSON as they are", () => {
        const text =
            "<response-annotations>\nnot JSON\n</response-annotations>\n";
        expect(adapt(text)).toBe(text);
    });

    test("inlines the message's own reference links", () => {
        expect(adapt("See [this][1].\n\n[1]: https://example.com")).toBe(
            "See [this](https://example.com).\n",
        );
    });

    test("turns citation placeholders into reference links", () => {
        expect(adapt("Cited ([example.com](json2md-cite:3)).")).toBe(
            "Cited ([example.com][3]).\n",
        );
    });

    test("marks code without a language as text", () => {
        expect(adapt("```\ncode\n```")).toBe("```text\ncode\n```\n");
    });

    test("replaces tabs in prose", () => {
        expect(adapt("a\tb")).toBe("a    b\n");
    });

    test("separates adjacent block quotes", () => {
        expect(adapt("> a\n\n> b")).toBe("> a\n\n<!-- -->\n\n> b\n");
    });
});

describe("comment", () => {
    test("cannot be closed early", () => {
        expect(comment(["a --> b"])).toEqual({
            type: "html",
            value: "<!--\na -- > b\n-->",
        });
    });
});

describe("wrap", () => {
    test("wraps prose at 80 columns", () => {
        const words = Array.from({ length: 30 }, (_, i) => `word${i}`);
        const wrapped = wrap(`${words.join(" ")}\n`);
        expect(wrapped.split("\n").every((line) => line.length <= 80)).toBe(
            true,
        );
        expect(wrapped.replaceAll("\n", " ").trim()).toBe(words.join(" "));
    });

    test("indents a list item's continuation", () => {
        const text = `- ${"lorem ipsum ".repeat(10).trim()}\n`;
        expect(wrap(text)).toBe(
            `- ${"lorem ipsum ".repeat(6).trim()} lorem\n  ${"ipsum lorem ".repeat(3).trim()} ipsum\n`,
        );
    });

    test("continues a block quote", () => {
        const text = `> ${"lorem ipsum ".repeat(10).trim()}\n`;
        expect(wrap(text).split("\n")[1]?.startsWith("> ")).toBe(true);
    });

    test("never starts a line with what would open a block", () => {
        const text = `${"x".repeat(76)} - item # heading > quote 1. one\n`;
        for (const line of wrap(text).split("\n").slice(1)) {
            expect(line).not.toMatch(/^(?:[-#>]|1\.) /);
        }
    });

    test("never breaks at a run of spaces", () => {
        const text = `${"x".repeat(70)} from  orchestration to stewardship\n`;
        for (const line of wrap(text).split("\n")) {
            expect(line).not.toMatch(/^ | $/);
        }
    });

    test("leaves headings, tables, code and long words alone", () => {
        const long = "y".repeat(90);
        const text = `# ${"a ".repeat(50)}\n\n| ${"b ".repeat(50)} |\n| - |\n\n\`\`\`\n${"c ".repeat(50)}\n\`\`\`\n\n${long}\n`;
        expect(wrap(text)).toBe(text);
    });
});
