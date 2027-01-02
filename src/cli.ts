#!/usr/bin/env node
// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/cli.ts
//
//

import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { convert, GENERATOR, type Input } from "./convert.ts";
import { TEXT_SOURCES, type TextSource } from "./sources.ts";

const USAGE = `Usage: chatgpt-json2md [options] [file ...]

Converts the captured JSON responses of one ChatGPT conversation, from
/backend-api/conversations/{id} and its /messages?before={cursor} pages, to
a Markdown transcript. Give the pages in any order; with no file, or -,
standard input is read.

Options:
  -o, --output <file>    Write the transcript to <file>, not standard output
  -s, --source <source>  Read replies from parts (default) or fallback
      --no-wrap          Leave prose unwrapped, not wrapped at 80 columns
  -q, --quiet            Leave out the warnings
  -h, --help             Print this help
  -V, --version          Print the version
`;

function fail(message: string): never {
    process.stderr.write(`chatgpt-json2md: ${message}\n`);
    process.exit(2);
}

function parse(argv: string[]) {
    try {
        return parseArgs({
            args: argv,
            allowPositionals: true,
            allowNegative: true,
            options: {
                output: { type: "string", short: "o" },
                source: { type: "string", short: "s", default: "parts" },
                wrap: { type: "boolean", default: true },
                quiet: { type: "boolean", short: "q", default: false },
                help: { type: "boolean", short: "h", default: false },
                version: { type: "boolean", short: "V", default: false },
            },
        });
    } catch (error) {
        return fail(`${(error as Error).message}\n\n${USAGE}`);
    }
}

function main(argv: string[]): void {
    const { values, positionals } = parse(argv);
    if (values.help) {
        process.stdout.write(USAGE);
        return;
    }
    if (values.version) {
        process.stdout.write(`${GENERATOR.version}\n`);
        return;
    }
    if (!TEXT_SOURCES.includes(values.source as TextSource)) {
        fail(`--source must be one of ${TEXT_SOURCES.join(", ")}`);
    }
    const files = positionals.length === 0 ? ["-"] : positionals;
    const inputs: Input[] = files.map((file) => {
        try {
            return file === "-"
                ? { name: "-", data: readFileSync(0) }
                : { name: basename(file), data: readFileSync(file) };
        } catch (error) {
            return fail(`${file}: ${(error as Error).message}`);
        }
    });
    let markdown: string;
    try {
        markdown = convert(inputs, {
            source: values.source as TextSource,
            wrap: values.wrap,
            warn: values.quiet
                ? undefined
                : (message) =>
                      process.stderr.write(`chatgpt-json2md: ${message}\n`),
        });
    } catch (error) {
        fail((error as Error).message);
    }
    if (values.output === undefined) {
        process.stdout.write(markdown);
    } else {
        writeFileSync(values.output, markdown);
    }
}

main(process.argv.slice(2));
