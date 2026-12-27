---
title: Compare frame
description: When new wording is drawn as old beside new, what a row of the frame holds, how the shipped file is copied and filled, and where the frame goes inside a round, on a board, and in a project with none
---

# Compare frame

Read when wording that already exists is about to change and the operator has to say yes, in a design round or in a plain rewrite. New words are hard to spot on the page itself, most of all behind a tab or in a menu.

## When to draw one

Draw it for changed headlines, quotes, captions, button labels, error messages, or document sections such as a README's. Leave it out in these cases.

- One short line changed, so ask in chat with both versions in the sentence
- A brand new text, which has no old wording and is shown as the page
- An edit nobody is asked about, such as a docs sync at ship
- A round about color or layout whose words all match arm `0`, which is compared as real pictures

## Fill the file

Copy `${CLAUDE_SKILL_DIR}/../design-pick/assets/compare.html` and replace the JSON in its `words` block. Its own script compares the words, so write no mark or label by hand.

```json
{
  "title": "README.md: new wording",
  "rows": [
    {
      "where": "Install",
      "heading": false,
      "lines": [
        {
          "old": "Three commands set it up.",
          "new": "Two commands set it up."
        },
        { "old": "example add source", "command": true },
        { "new": "example install --global", "command": true }
      ]
    }
  ]
}
```

- `title` names the part that changes, and the frame takes no subtitle
- `where` says where the text sits, such as `Testing tab`, or its section in a document
- `old` and `new` hold one line each, and a line only one side has leaves the other key out
- `command` sets a whole line in the code font, and backticks do the same for code inside a sentence
- `heading` set to `false` keeps the first of several lines at normal size, for a row that opens on no heading or quote

Write `<` as `\u003c` in a line that holds a script tag, since the browser would end the block there. Every other character goes in as it reads.

## What a row holds

Take both sides from the text as read, never from memory, since a hand copy can differ from the page. In a round that is the comparison with arm `0` in `before-handoff.md` beside this file, and in a rewrite it is the file.

- Keep text read together in one row, such as a quote and the line under it
- Pair each old line with the one that replaces it, since a wrong pair reads as a rewrite
- Hold only the lines that changed
- Keep an unchanged line only where the text counts it, such as one of "three commands"

## What the frame shows

Look at the frame before handing it over, and check it against this table.

| Line                                    | Reads as                               |
| --------------------------------------- | -------------------------------------- |
| At least half of its words stay         | The changed words marked on both sides |
| Fewer than half stay                    | `Rewritten`, with no marks             |
| Only one side has it                    | `Added` or `Removed`, and marked whole |
| Unchanged, kept because the text counts | No mark and no label                   |

A label every line of a row shares sits once under the row's name. A heading saying the words did not load means the JSON does not parse.

## Where it goes

The frame is for reading and never ships, so skip it in the value and text style measures.

### In a round

Draw one frame per arm whose wording changed, and name it in the message under `Also changed`.

- Name it `arm-<id>-compare-1280`, at 1280 wide with no device, and fit it per `drawing.md` beside this file
- Place it at the arm's x, 80px below the lowest bottom edge of the arm's group, and wrap it in the arm's section
- Read a selection on it as a pick of its arm

### Outside a round

Show the frame before editing the real text, and wait for the yes.

- With a board at `.canon/board/`, reach it per `board.md` beside this file, and draw the frame as `<slug>-compare-1280` in a standalone pick's project named per `project-name.md`
- Hand over the page address, or on a first handover both links, per `board.md`
- With no board, start none. Save the file to the session's scratch as `<slug>-compare.html` and give its full path, since it opens on its own in a browser.
