---
ctime: 2026-11-29
mtime: 2027-01-01
spdx: GPL-3.0-only
title: "chatgpt-json2md"
description: "Transpilation of ChatGPT response payload to markdown"
tags:
  - chatgpt
  - chatgpt-markdown
  - chatgpt-export
  - markdown
  - md
  - notes
  - archive
  - export
---

<!--
   -
   - ~chewygumxx/chatgpt-json2md.git
   - ::: :/README.md
   -
   -->

# chatgpt-json2md

Transpilation of ChatGPT response payload to markdown

## Usage

The ChatGPT web app loads a conversation from
`GET /backend-api/conversations/{id}?num_turns=10&include_has_versions=true`,
and its earlier messages, a page at a time, from
`GET /backend-api/conversations/{id}/messages?before={start_cursor}&…`. Save
each response from the browser's network monitor, then convert them:

```sh
bunx @chewygumxx/chatgpt-json2md page_0.chatgpt.json page_1.chatgpt.json > conversation.md
npx @chewygumxx/chatgpt-json2md -o conversation.md page_*.chatgpt.json
jq . page.chatgpt.json | bunx @chewygumxx/chatgpt-json2md > conversation.md
```

The pages may be given in any order, and may overlap: each message is kept
once, its most recently updated copy. With no file, or `-`, standard input is
read. Nothing is downloaded.

| Option                  | Effect                                                 |
| ----------------------- | ------------------------------------------------------ |
| `-o`, `--output <file>` | Writes the transcript to `<file>`                      |
| `-s`, `--source <name>` | Reads replies from `parts`, the default, or `fallback` |
| `--no-wrap`             | Leaves prose unwrapped                                 |
| `-q`, `--quiet`         | Leaves out the warnings on standard error              |

The package also exports `convert(inputs, options)`, which returns the
transcript as a string.

## Transcripts

A transcript is GitHub Flavored Markdown in the house style of
`@chewygumxx/remark-preset` and `@chewygumxx/markdownlint-cli2-config`,
holding its provenance and its citations itself:

- YAML front matter records the conversation's title, times and identifier,
  the conversation a branch was branched from and the last message they
  share, the models and reasoning effort that replied, every captured page
  with its SHA-256 digest and cursors, and the generator. It holds no time
  of conversion, so converting the same pages again gives the same file.
- `## User 1`, `## Assistant 1` and so on number each exchange. An HTML
  comment under each heading records the message's identifier, its creation
  time in RFC 3339 UTC, a reply's model and reasoning effort, and its status
  if it had not finished when captured; another holds each preamble the
  assistant posted before replying. A reply without text, such as the
  placeholder a turn leaves when a later reply takes over, is left out.
- The response annotations the interface adds to a prompt, the passages of
  its replies the user highlighted, as a `<response-annotations>` block of
  JSON, become an `Annotation 1` heading and so on: a comment naming the
  annotation, the message it quotes and the passage's offsets in it, the
  passage as a block quote, then the user's note on it.
- Web citations become numbered reference links, such as
  `([github.com][1])`, listed under `## References` at the end. File and
  memory citations are dropped. Tool calls, their output, thoughts and
  reasoning summaries are left out.

Only how the Markdown is written changes, never what it says. Prose is wrapped
at 80 columns; a message's headings move below its `##` heading, without
skipping a level or ending in punctuation; a paragraph of plain bold text
alone becomes a heading; code without a language is marked `text`; tabs in
prose become spaces; and adjacent block quotes are separated by an empty
comment. Words are kept verbatim, so a cited title's em dash or a message's
unbreakable long word may still fail the house lint; this repository's own
transcripts are linted without those two rules. Numbers are kept too: a list
that a message numbers from other than 1, such as a quoted `5.`, fails
markdownlint's MD029.

### Text sources

A reply's text is held twice, and `--source` chooses which is read:

- `parts`, the default, reads `content.parts`: the Markdown the model wrote,
  with the interface's components as JSX-like tags, such as
  `<Cite ref="turn0search1"/>`, `<CodeBlock language="mermaid">`,
  `<WritingBlock>` and the `<escape>` around a code block. Later replies mark
  a citation instead as a `genui` marker in the Unicode private use area,
  holding JSON such as `{"citation":{"ref":"turn145462251view1"}}`.
- `fallback` reads `metadata.model_dil_v2.fallbackMarkdown`, the Markdown the
  interface derives from it, with citations and links as markers in the
  Unicode private use area, documents as `:::writing` directives, and
  punctuation escaped.

Converted from the samples in [`transcripts/`](transcripts), both give the
same messages, links and citations, as the tests check. `fallback` loses
two things `parts` keeps: the alignment of table columns, and every code block
wrapped in `<escape>`, which it escapes into a paragraph of literal backticks
that flattens the block's indentation. `parts` is the default for that;
`fallback` remains as a contingency, and a reply with no text in the chosen
source is read from the other, its comment naming the source used. Captures
from late December 2026 hold no `fallbackMarkdown` at all, leaving `parts`
the only source.

## CI

`.github/workflows/ci.yaml` calls the shared
[standard workflow](https://github.com/chewygumxx/.github#standard-workflow):
commitlint, the header sync, generic lint and format checks for workflows,
shell scripts, TOML and `.editorconfig`, and the metadata sync once the
`METADATA_APP_CLIENT_ID` variable is set. This repository's own
`bun run check`, which is `mise run check --all`, follows against the commit
the header sync pushed.

A repository created with `--no-metadata` has the sync switched off in
`ci.yaml`. To turn it on, set the `METADATA_APP_CLIENT_ID` variable and the
`METADATA_APP_PRIVATE_KEY` secret, then set `metadata-sync` back to
`${{ vars.METADATA_APP_CLIENT_ID != '' }}`.

## Development

`mise install` installs the tools, the packages, and hk's git hooks: the
pre-commit hook runs `mise run check --staged`, and the commit-msg hook
runs commitlint.

- `mise run commit` composes a commit interactively.
- `mise run test` runs `src/**/*.test.ts` with `bun test`. Bun runs
  TypeScript itself, so `tsc` only checks the types.
- `mise run build` compiles `src/` to `dist/` with its declarations.
- `mise run check` runs what CI runs: `lint` and `test`. `mise run lint` runs
  the steps of `@chewygumxx/hk-config` through hk, by `.config/hk.pkl`: the
  typecheck, Biome, Markdown lint (remark and markdownlint), the YAML checks
  (prettier and yamllint), tombi on TOML, ShellCheck and shfmt,
  editorconfig-checker, actionlint, knip, CSpell, secretlint, the header check
  and a check that rejects em dashes, and the package check, which builds first,
  then runs publint and attw on the packed package. Each tool runs by its shared
  `@chewygumxx` configuration; a word of this repository's own goes in the
  `words` of `.config/cspell.json`.
- `mise run format` applies the formatters.
- `mise run skills` relinks the agent skills the devDependencies provide,
  which every install also does. A Dependabot bump of a skill package
  fails CI until `mise run skills` has updated `skills-lock.json` on its
  branch.
- With no flag a task selects the changed files; `--staged` the staged
  files; `--all` every file. `mise tasks` lists every task.

## Publishing

`mise run build` compiles `src/` to `dist/` with its declarations, and
`prepack` runs the same compile, so a tarball always holds a fresh build.

To release, bump `version` in `package.json`, commit, and push a matching
`v*` tag. `.github/workflows/publish.yaml` runs the check, compares the tag
with `version`, then publishes it with `npm publish`, run with Node fetched
for that step, as Bun cannot publish by trusted publishing. npm attests the
provenance of each version it publishes so.

The package's trusted publisher, which `npm trust` sets with an account that
has 2FA, names this repository and the `publish.yaml` workflow with the
publish permission. No `NPM_TOKEN` secret exists or is needed.

```sh
npm trust github @chewygumxx/chatgpt-json2md \
    --repo chewygumxx/chatgpt-json2md --file publish.yaml --allow-publish
npm trust list @chewygumxx/chatgpt-json2md
```

<!-- vim:set expandtab shiftwidth=2 filetype=markdown foldlevel=3: -->
