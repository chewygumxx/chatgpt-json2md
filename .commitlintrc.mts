// vim:set expandtab shiftwidth=4 filetype=typescript:
// SPDX-License-Identifier: (0BSD OR CC0-1.0)

//
//
// ~chewygumxx/chatgpt-json2md.git
// ::: :/.commitlintrc.mts
//
//

import { defineConfig } from "@chewygumxx/commitlint-config";

// The types, the limits and the commit prompt are shared; only the scopes
// are this repository's own.
const config = defineConfig({
    scopes: [
        {
            name: "agents",
            fullName: "Agents",
            description: "Agent instructions and skills",
        },
    ],
});

export default config;
