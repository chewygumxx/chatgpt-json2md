// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/src/index.ts
//
//

export { convert, GENERATOR, type Input, type Options } from "./convert.ts";
export type {
    Author,
    Content,
    Message,
    MessageMetadata,
    Page,
    PageInfo,
} from "./payload.ts";
export { TEXT_SOURCES, type TextSource, type Warn } from "./sources.ts";
