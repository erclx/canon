---
title: Prototype
description: Publishing a board prototype as numbered versions, the folder each prototype keeps, what a publish asks for and refuses, the version bar and its scenarios, and building without a new number
kind: reference
---

# Prototype

`canon prototype` keeps the versions of a clickable prototype on a Frameboard board. It saves each one, lists what changed, and puts a bar across the top of the page that opens any of them. The `canon:design-pick` skill decides when a change is ready to publish.

```bash
canon prototype publish .canon/board/<project>/assets/prototype --what "The header stays fixed" --who "the operator" --look same
canon prototype build .canon/board/<project>/assets/prototype
```

Every publish says what changed, who asked, and where the look came from. `--look` takes `same`, `asked` for a direct ask about a part already picked, or the board frame of the option picked, as `<page>/<frame>`. The command cannot see whether a look changed, so it records the answer in `versions.md`, where a wrong one can be read later.

**The folder.**

A prototype's folder sits in its project's `assets/` and takes the name of the board page that shows it. That page needs at least one `prototype-<px>` frame, which Frameboard adds and the command only writes into.

| Path                | Written by  | Holds                                                    |
| ------------------- | ----------- | -------------------------------------------------------- |
| `page.html`         | You         | The page, with links written from the frame's own folder |
| `scenarios.js`      | You         | Optional shortcuts the bar offers                        |
| `versions.md`       | The command | One line per version, newest last                        |
| `versions.json`     | The command | The list an open page reads to learn of a newer version  |
| `source/v<nn>.html` | The command | Each version as you wrote it                             |
| `v<nn>.html`        | The command | Each version as the bar opens it                         |

One more file sits beside the folders. `assets/prototype-shared.css` holds styles that every section prototype of the project shows.

**Publish and build.**

`publish` takes the number after the highest one in use, in the list or among the files. `build` writes the newest published version to the frames again with the current bar and no new number.

- To go back, copy a file from `source/` over `page.html` and publish it, which gives it a new number
- Run `build` after an upgrade, or after an edit to `scenarios.js` or `prototype-shared.css`
- An edit to `page.html` stays off the board until it is published

**The bar.**

The bar shows the version, a step to the one before and after, the list of all of them, the scenarios, and Start over. It turns yellow on an older version, and when a newer one was published while the page was open.

Versions from more than one day are listed under their day. The newest day is open, along with the day of the version on screen, and each other day is one line that opens on a click. Versions from a single day stay a plain list.

- It sets `--prototype-bar` on the page to its own height, so a fixed header starts at `top: var(--prototype-bar, 0px)`
- Its styles stay in a shadow root, so `canon inventory` counts the page's own values and none of the bar's
- A page opened from a file works, and never says that a newer version is out

`scenarios.js` sets `window.SCENARIOS` to a list of objects. Each has a `name` and a `run` function, and may have a `where` that names its part and a `when` test that hides it. The bar loads the page again before it calls `run`.

Scenarios with the same `where` sit together under that name, in the order the parts first appear. Those with none come first, and a list that names no parts stays plain.

**Sections.**

A page whose `body` carries `data-only="<id>"` is a section of a larger page. Its markup sits between `<!-- section: <id> -->` and `<!-- end: <id> -->`, and its style and script between `/* section: <id> */` and `/* end: <id> */`. Every selector between the style marks has to sit under `#<id>`.

## Output

`--json` prints one record. A publish carries `published`, `version`, `look`, the `source` and `shown` files, and the `frames` it wrote. A build carries `built`, one entry per folder.

- `published: false` means the page is unchanged since `version`, so no version was saved. The board is built again from that version, and the exit is still `0`
- `unlisted` names each saved page with no line, which a publish that stopped halfway leaves behind

Both exit `0` when done and `1` when refused. `build` checks every folder before it writes any.

## Refusals

A refusal saves nothing. Branch on `reason` in the `--json` record, not the exit code.

| Reason                  | Meaning                                                           |
| ----------------------- | ----------------------------------------------------------------- |
| `not-in-assets`         | The folder is not directly in a project's `assets/`               |
| `no-prototype-frame`    | The board page holds no `prototype-<px>` frame                    |
| `no-page`               | The folder holds no `page.html`                                   |
| `what-missing`          | No `--what`                                                       |
| `who-missing`           | No `--who`                                                        |
| `look-missing`          | No `--look`                                                       |
| `look-unknown`          | `--look` is no word it knows and no frame name                    |
| `look-frame-missing`    | The board holds no frame of that name                             |
| `section-unmarked`      | A section's markup or style sits between no marks                 |
| `section-repeated`      | A section's part is on the page twice                             |
| `section-style-outside` | A style reaches past the section, and the message names the first |
| `no-version`            | `build` ran on a prototype that was never published               |

## See also

- [Output shape](output-shape.md): the frame and the JSON mode every command shares
- [Design authoring](../workflow/design-authoring.md): how a round and its prototype run
