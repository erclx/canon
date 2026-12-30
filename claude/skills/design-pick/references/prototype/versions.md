---
title: Prototype versions
description: Changing and publishing a prototype, covering picking up from its last version, the look test each publish answers, the publish command and what the page owes the version bar, the checks to run while working, scenarios, and where the rule for a shipped app sits
---

# Prototype versions

Read before the first publish of a prototype, and again before any later change to one. A change made deep in a session is where a picked look gets swapped or an operator's favorite version gets lost.

## Contents

- [Pick up from the last version](#pick-up-from-the-last-version)
- [The look test](#the-look-test)
- [Publish](#publish)
- [Checks while working](#checks-while-working)
- [Scenarios](#scenarios)
- [Once the app ships](#once-the-app-ships)

## Pick up from the last version

A session that did not build the prototype starts from what the last one left, never from a new page. Find it first, per `home.md` beside this file.

1. Read `versions.md` in the prototype's folder for what changed, who asked, and where each look came from.
2. Compare `page.html` with the newest file in `source/`. A difference is work nobody published, so name it to the operator before building on it.
3. Run the whole check on the newest version, and report any failure before changing anything.
4. Edit `page.html` in place, and add no second board page for the same prototype.

A prototype outside its product's own project, or one built before `canon prototype`, is moved as `home.md` states before its first change. Reading one moves nothing.

## The look test

Ask before each change whether it gives a part a new look. The answer is the publish's `--look`, and the command refuses without one.

| The change                                                       | `--look`         |
| ---------------------------------------------------------------- | ---------------- |
| A new part, or a new look for a part                             | `<page>/<frame>` |
| New behavior on a picked part, a fix, or a copy change           | `same`           |
| The operator's own direct ask about a picked part, such as width | `asked`          |

A new look never goes straight onto the prototype, whoever suggested it.

- Draw it as options below the prototype on the same board page, take the pick as Step 4 of `SKILL.md` does, and publish the picked one alone with its frame as `--look`
- Give the frame as `<project>/<page>/<frame>` when the options sit in another project, such as a drive's or a live track's
- Keep the picked look when adding behavior to it. Where the behavior cannot fit the look, draw options for the part.
- Never answer `asked` for a judge's suggestion or this session's own idea, since the operator has not seen it
- Name in the handover every change to a look since the last one, however small and whatever `--look` said

## Publish

`page.html` is the only page edited by hand. The command saves it, writes the line in `versions.md`, and puts it on every `prototype-<px>` frame under the version bar.

```bash
canon prototype publish <board>/<project>/assets/<page> --what "<what changed>" --who "<who asked>" --look <answer> --json
```

- Write `--what` as the sentence the operator reads in the version list, naming the change and never the file
- Branch on `reason` when it refuses, and fix what it names. A refused publish saved nothing.
- Read `published: false` as a page unchanged since the last version, whose board was written again. Publish once more after an error left the board behind.
- Report each number in `unlisted`, a saved page with no line. Add the line to `versions.md`, or delete the page when it was never finished.
- Go back to an older version by copying its file from `source/` over `page.html` and publishing it as `asked`. It takes a new number, and nothing after it is deleted.

### What the page owes the bar

The bar covers the top 44px and sets `--prototype-bar` to that height on the page. It pushes the page down by itself, but a part placed against the window has to add the height.

- Start a fixed or sticky header at `top: var(--prototype-bar, 0px)`
- Add the same variable to a `scroll-padding-top` the page sets
- Subtract it from a full-height layout, as `height: calc(100dvh - var(--prototype-bar, 0px))`
- Never copy the bar or the variable into the real app, since both are tools for the prototype alone

### Put a new bar on

Run `canon prototype build <folder...>` after a canon upgrade, and after an edit to `scenarios.js` or the shared stylesheet. It shows the newest version again and raises no number, and an unpublished edit to `page.html` stays off the board.

## Checks while working

The whole check takes minutes, so running it after every small edit gets it skipped.

- Run the checks of the changed part alone while working
- Run the whole set once, before a version goes out, and publish only on a pass
- Leave a change to a style or a script several parts share for the whole set, since no one part covers it

## Scenarios

A scenario opens the prototype in a case that is rare or takes many clicks. `../content-states.md` says when one is worth adding. List them in `scenarios.js` beside `page.html`, and leave the file out when there are none, which hides the button.

```js
window.SCENARIOS = [
  {
    name: 'Copying fails',
    where: 'First screen',
    when: () => innerWidth <= 900,
    run: () => {
      document.querySelector('#copy').click()
    },
  },
]
```

- Give each a `name` of its own that says what the operator will see, and a `where` that names its part. The bar lists scenarios under their part, and one with no `where` sits above them all.
- Spell a part the same way each time, since two spellings make two headings
- Add a `when` to hide a scenario where it cannot happen
- Write `run` for a page that was just opened, since the bar loads the page again first
- Drive each scenario once in the whole check, and assert the case it promises

### Many scenarios, one prototype

Many scenarios never split a prototype. Keep one main prototype however many it holds, since the list groups them by part and stays readable.

- List only a part's own scenarios on that part's page, and all of them on the main one
- Split for the number of pages alone, as `## Offer a split` in `home.md` states

## Once the app ships

The prototype outlives the first release, and new features are tried on it before they are built. `## After the app ships` in `home.md` says which parts to bring up to date first, and what the handover says about the rest.
