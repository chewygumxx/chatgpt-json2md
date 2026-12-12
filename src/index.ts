// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: GPL-3.0-only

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
