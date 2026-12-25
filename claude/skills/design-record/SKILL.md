---
name: design-record
description: Keeps the design record, being `canon/DESIGN.md` and the frames under `canon/design/`, landing a pick, keeping the index, and redrawing or retiring a reference. Use when asked to "land this pick", "add a design reference", or "update DESIGN.md". Do NOT use to take a pick, which is `design-pick`.
metadata:
  family: ship
---

# Design record

Keep the record of what the project's design is. The record has two halves, each with its own standard to read before writing it.

| Half             | Path              | Standard                                   |
| ---------------- | ----------------- | ------------------------------------------ |
| Design document  | `canon/DESIGN.md` | `${CLAUDE_SKILL_DIR}/references/design.md` |
| Reference folder | `canon/design/`   | `${CLAUDE_SKILL_DIR}/references/folder.md` |

The document holds the rules and each role's intent, and the folder holds the pictures of the designs landed there.

A new pick lands no picture. It stays on the board as a locked frame, which a plan cites and a build matches.

- Skip Steps 2 to 5 in a project whose `canon/design/` holds no group folder, a seeded stub index included, and go from Step 1 to Step 6
- Run Step 4 in a project that has one only for a pick whose plan cites a folder there, and leave every other pick on the board
- Run Step 6 for every pick, whichever way it is kept

## Guards

- Write no reference file by hand, whether a copy, an edit, or a delete. The project's design sync writes the frames, so a hand-written file drifts from the frame it claims to show.
- Never land a candidate the operator has not picked. The folder holds accepted designs, and a draft lives on the board.

## Step 1: read the record

Read `canon/design/index.md` from the project root, then the group files it links and the group folders beside them.

- A missing index beside a group folder is written at Step 3, once Step 2 has found the sync
- An index carrying one hand-kept table of groups, a file list, or a canvas mapping is an older shape, so say the index predates the standard
- Add nothing to an older index in its own shape. Step 4 moves it before writing a group file, and Step 5 drops a retired row from it.

## Step 2: find the project's design sync

Find the sync before writing anything, since every folder step runs through it. Read the project's scripts, such as the `scripts` block of `package.json`, for the command that writes frames into `canon/design/`. Run its `--help` when it offers one, for its mapping file and its check.

When no sync resolves, skip Steps 3 to 5 and capture no frame in the sync's place. Report `⚠ No design sync found, so the pick did not land in canon/design/. Add one or name the command, then re-run.` and go on to Step 6, which needs no sync.

## Step 3: write a missing index

Skip this step when `canon/design/index.md` exists, even as a stub, since a stub the project's stack seeded is the setup.

1. Write `canon/design/index.md` from the template in `folder.md`, as frontmatter alone.
2. Leave the group folders to the sync, since git tracks no empty folder and the sync creates each one as it writes. Step 4 writes each group's file beside its folder.

## Step 4: land a pick

When the pick lands relative to the build is the design-reference rule's call, so follow it rather than choosing here.

1. Move an older index first, per `### An index in the older shape` in `folder.md`, writing one group file per row, dropping `auto: false`, and running `canon indexes regen canon/design`.
2. Name the group the surface belongs to, by where a user meets it in the app, per `folder.md`.
3. Create or update the group's file beside its folder before running the sync, naming the code paths the surface governs and the states its frames show.
   - Run `canon indexes regen canon/design` after creating a group file, so the top-level list carries the group.
   - In a split group, edit the H3 of the section the surface sits in.
   - When the States list grows with each frame, follow `### Sizing the state list` in `folder.md`, which splits the group into sections before it names broader kinds.
4. Add the surface to the sync's mapping file, in the form the sync's own help gives.
5. Run the sync, then its check, and report a missing or stray file the check names.
6. Open each written PNG, light and dark, before reporting it landed, since a frame captured blank or in one theme passes the sync.

## Step 5: redraw or retire a reference

A redraw follows an intentional design change and nothing else. Keep the group file, change the sync's mapping only where the frame moved on the canvas, and run the sync so it rewrites the files.

- Who redraws a board frame a build makes untrue, the worker or a sketch round, is the call `${CLAUDE_SKILL_DIR}/../role-worker/references/build-to-design.md` makes
- A worker it clears runs this step after drawing the frame

Retire a reference in the change that removes its surface from the app.

- Drop the surface from the sync's mapping and run the sync, so the sync removes its files
- Remove the section's H3 from the group file once its folder holds nothing else, and the group file once the group folder holds nothing
- Run `canon indexes regen canon/design` after removing a group file, so the top-level list drops its line
- On an older index, remove the retired group's row from its table instead, since the generator skips an index marked `auto: false`
- When the sync leaves the files and its check reports them stray, name each path and ask the operator, since no session deletes a reference by hand

## Step 6: carry a pick into the design document

A pick that settles color, type, spacing, radius, or an interaction changes the design document. Skip this step when the pick changed layout or structure alone, since the picked frame carries that, and write only the operator's window where the pick hands one over.

- Carry each value into the stylesheet the document's lead names, and its intent into the document's sections under `design.md`
- A project with no stylesheet yet writes one of its own for the values, and the lead names its path
- A values record names in its lead the module it renders from and the command that renders it. Edit that module and run that command, never the document.
- A pick settling an interaction, such as a drag range or what a tap opens, writes one row to `## Behavior`, naming the surface as `design.md` states
- A pick taken on the live prototype writes its row too, since no frame carries the interaction

### The operator's window

`design-pick` asks for the window once per app and hands it over with the pick, a layout pick included. Write it as the `operator window` tail on the `Draw widths:` line in `## Layout`, under `design.md`.

- Add the line where the record has none, naming the fallbacks first, as `Draw widths: 390, 768, 1280, operator window <w>x<h>`
- Add `## Layout` for it where the record has no such section
- Keep each other app's size already on the line

### Board paths

Never cite a board frame path from the document or the index. The board folder is gitignored, so the citation resolves on one machine alone.

## Output

```plaintext
✅ Design record: <landed, redrawn, retired, set up, or carried>
Group:  <group>, <name>
Files:  <each file the sync wrote or removed>
Index:  <the group file created, changed, or removed, or unchanged>
Design: <the stylesheet and design document the values went to, each Behavior row written, or unchanged>
```

Emit every path from the project root. Omit the files line when nothing was written.
