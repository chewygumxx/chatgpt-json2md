// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/cli.test.ts
//
//

import { expect, test } from "bun:test";
import { join } from "node:path";

const CLI = join(import.meta.dir, "cli.ts");

function run(args: string[], stdin?: string) {
    const result = Bun.spawnSync(["bun", CLI, ...args], {
        stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
    });
    return {
        status: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
    };
}

const PAGE = JSON.stringify({
    title: "Greeting",
    conversation_id: "c",
    create_time: 0,
    update_time: 60,
    page_info: { has_previous_page: false, has_next_page: false },
    messages: [
        {
            id: "u",
            author: { role: "user" },
            create_time: 1,
            content: { content_type: "text", parts: ["Hello?"] },
            recipient: "all",
        },
        {
            id: "a",
            author: { role: "assistant" },
            create_time: 2,
            content: { content_type: "text", parts: ["Hello!"] },
            metadata: { model_slug: "gpt-x" },
            recipient: "all",
            channel: "final",
        },
    ],
});

test("converts standard input", () => {
    const { status, stdout } = run([], PAGE);
    expect(status).toBe(0);
    expect(stdout).toContain("# Greeting\n\n## User 1\n");
    expect(stdout).toContain("model: gpt-x\n-->\n\nHello!\n");
    expect(stdout).toContain('      - file: "-"\n');
});

test("prints its usage", () => {
    const { status, stdout } = run(["--help"]);
    expect(status).toBe(0);
    expect(stdout).toStartWith("Usage: chatgpt-json2md");
});

test("rejects an unknown source", () => {
    const { status, stderr } = run(["--source", "html"], PAGE);
    expect(status).toBe(2);
    expect(stderr).toContain("--source must be one of parts, fallback");
});

test("reports input that is not a conversation", () => {
    const { status, stderr } = run([], "[]");
    expect(status).toBe(2);
    expect(stderr).toContain("-: not a JSON object");
});
