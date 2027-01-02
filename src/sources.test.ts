// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/sources.test.ts
//
//

import { describe, expect, test } from "bun:test";
import { appendCitation, Citations } from "./citations.ts";
import type { Message } from "./payload.ts";
import { fromFallback, fromParts, sourceText } from "./sources.ts";

function message(metadata: Record<string, unknown> = {}): Message {
    return {
        id: "m",
        author: { role: "assistant" },
        content: { content_type: "text", parts: [] },
        metadata,
    };
}

const SEARCH = {
    search_result_groups: [
        {
            entries: [
                {
                    url: "https://example.com/a",
                    title: "Page A",
                    attribution: "example.com",
                    ref_id: { turn_index: 1, ref_type: "search", ref_index: 0 },
                },
                {
                    url: "https://other.org/b",
                    title: "Page B",
                    ref_id: { turn_index: 1, ref_type: "view", ref_index: 2 },
                },
            ],
        },
    ],
};

function citations(): Citations {
    return new Citations([message(SEARCH)]);
}

const ignore = () => {};

describe("appendCitation", () => {
    test("goes before the punctuation that ends the text", () => {
        expect(appendCitation("an object. ", "(c)")).toBe("an object (c).");
    });

    test("goes before escaped punctuation", () => {
        expect(appendCitation("`mapping`\\.", "(c)")).toBe("`mapping` (c)\\.");
    });

    test("follows text without punctuation", () => {
        expect(appendCitation("an object", "(c)")).toBe("an object (c)");
    });

    test("stands alone at the start of a line", () => {
        expect(appendCitation("", "(c)")).toBe("(c)");
    });

    test("leaves text without a citation as it is", () => {
        expect(appendCitation("an object. ", "")).toBe("an object. ");
    });
});

describe("Citations", () => {
    test("numbers sources in the order they are first cited", () => {
        const cited = citations();
        expect(cited.cite(["turn1view2"])).toBe(
            "([other.org](json2md-cite:1))",
        );
        expect(cited.cite(["turn1search0", "turn1view2"])).toBe(
            "([example.com](json2md-cite:2), [other.org](json2md-cite:1))",
        );
        expect(cited.references.map(({ source }) => source.title)).toEqual([
            "Page B",
            "Page A",
        ]);
    });

    test("records the keys no source matches", () => {
        const cited = citations();
        expect(cited.cite(["turn9search9"])).toBe("");
        expect(cited.unresolved).toEqual(["turn9search9"]);
    });
});

describe("fromParts", () => {
    test("turns <Cite> into citations and drops the other citations", () => {
        const text =
            'It is documented. <Cite ref="turn1search0"/> <MemoryCite />\n' +
            'Both agree. <Cite refs={["turn1search0","turn1view2"]}/> ' +
            '<FileCite ref_id="turn0file0" line_range_start={1}/>';
        expect(fromParts(text, citations(), ignore)).toBe(
            "It is documented ([example.com](json2md-cite:1)). \n" +
                "Both agree ([example.com](json2md-cite:1), " +
                "[other.org](json2md-cite:2)). ",
        );
    });

    test("turns genui citation markers into citations", () => {
        const text =
            'It is documented. \u{E200}genui\u{E202}{"citation":{"ref":' +
            '"turn1search0"}}\u{E201}\nBoth agree \u{E200}genui\u{E202}' +
            '{"citation":{"refs":["turn1search0","turn1view2"]}}\u{E201}';
        expect(fromParts(text, citations(), ignore)).toBe(
            "It is documented ([example.com](json2md-cite:1)).\n" +
                "Both agree ([example.com](json2md-cite:1), " +
                "[other.org](json2md-cite:2))",
        );
    });

    test("warns of a genui marker that is no citation and drops it", () => {
        const warnings: string[] = [];
        const text = 'A \u{E200}genui\u{E202}{"widget":{}}\u{E201}here';
        expect(fromParts(text, citations(), (w) => warnings.push(w))).toBe(
            "A here",
        );
        expect(warnings).toEqual([
            'unknown genui marker {"widget":{}} dropped',
        ]);
    });

    test("leaves markers and tags in fenced code alone", () => {
        const text =
            '```\n\u{E200}genui\u{E202}{"citation":{"ref":"turn1search0"}}' +
            "\u{E201}\n```";
        expect(fromParts(text, citations(), ignore)).toBe(text);
    });

    test("leaves tags in code alone", () => {
        const text =
            '`<Cite ref="turn1search0"/>`\n```\n<Cite ref="turn1search0"/>\n```';
        expect(fromParts(text, citations(), ignore)).toBe(text);
    });

    test("turns <CodeBlock> into a fenced code block", () => {
        const text =
            'Before\n\n<CodeBlock language="mermaid">flowchart TD\n' +
            "    A --> B\n</CodeBlock>\n\nAfter";
        expect(fromParts(text, citations(), ignore)).toBe(
            "Before\n\n\n```mermaid\nflowchart TD\n    A --> B\n```\n\n\n\nAfter",
        );
    });

    test("drops the <escape> around a code block", () => {
        const text = "<escape>```text\n~/a\n```</escape>";
        expect(fromParts(text, citations(), ignore)).toBe("```text\n~/a\n```");
    });

    test("keeps a <WritingBlock> document's content", () => {
        const text =
            '<WritingBlock id="1" variant="document">### Title\n\nBody\n</WritingBlock>';
        expect(fromParts(text, citations(), ignore)).toBe(
            "### Title\n\nBody\n",
        );
    });

    test("warns of an unknown component and keeps it", () => {
        const warnings: string[] = [];
        const text = "A <Widget id={1}/> here";
        expect(fromParts(text, citations(), (w) => warnings.push(w))).toBe(
            text,
        );
        expect(warnings).toEqual(["unknown component <Widget> kept as is"]);
    });
});

describe("fromFallback", () => {
    test("turns markers into citations and links", () => {
        const text =
            "See \u{E200}url\u{E202}`a.toml`\u{E202}https://example.com/a" +
            "\u{E201}. \u{E200}cite\u{E202}turn1search0\u{E201}" +
            "\u{E200}filecite\u{E202}turn0file0\u{E202}L1-L2\u{E201}";
        expect(fromFallback(text, citations(), ignore)).toBe(
            "See [`a.toml`](https://example.com/a) " +
                "([example.com](json2md-cite:1)).",
        );
    });

    test("keeps a :::writing document's content", () => {
        const text = ':::writing{variant="document" id="1"}\n# Title\n:::';
        expect(fromFallback(text, citations(), ignore)).toBe("\n# Title\n");
    });
});

describe("sourceText", () => {
    test("reads the string parts or fallbackMarkdown", () => {
        const reply: Message = {
            ...message({ model_dil_v2: { fallbackMarkdown: "fallback" } }),
            content: { content_type: "text", parts: ["one", { x: 1 }, "two"] },
        };
        expect(sourceText(reply, "parts")).toBe("one\n\ntwo");
        expect(sourceText(reply, "fallback")).toBe("fallback");
    });

    test("reports a source without text", () => {
        expect(sourceText(message(), "parts")).toBeNull();
        expect(sourceText(message(), "fallback")).toBeNull();
    });
});
