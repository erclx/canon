# The Frameboard board

Read before the first `frameboard` verb a `design-pick` run sends. It carries where the board sits, how the verbs are reached, how the server starts, which home folder a run's project files under, the references page a round draws beside, and how a selection resolves to an answer.

## Reaching the board

Take `<board>` as `.canon/board/` and name `<project>` per `${CLAUDE_SKILL_DIR}/references/project-name.md`.

- Stop before starting a board when `.canon/board/` is absent and `.canon/canvas/` exists
- Report `❌ The board is still at .canon/canvas/. Run canon migrate record-layout --write, then re-run.` on that stop
- A board started there drafts on an empty page set and leaves the migration a standing collision

Resolve `<board>` against the main worktree root, the way `session-worktree` resolves it, since a linked worktree holds no copy of the gitignored folder.

- Pass `--root <board> --project <project> --json` to every verb unless the step says otherwise, so no verb relies on the only-project default
- Hand frame refs over with the project in them, since a ref follows the project name and a derived name is not the one an earlier round used
- Where `frameboard` is not on PATH, run every verb as `bunx -y frameboard <verb>`. Say so once and keep that form for the run.
- The fallback takes the latest release unpinned, since the verbs and record shapes come from `frameboard docs --json` each run and a renamed verb surfaces as a refusal

Run `frameboard docs --json` before writing the first frame. Its `contentFormat` fixes what a frame may hold and link, and its `exitCodes` name every refusal a verb can return.

## Starting the board

Serve in the background unless the operator named an address that answers, since the server runs until its command ends:

```bash
frameboard serve --root <board> --no-open --tokens <stylesheet> --json
```

- Take `<stylesheet>` from the lead of `canon/DESIGN.md`, which names it in a hand-written record
- A lead naming a module, or no design document at all, means serving without `--tokens`. Say the frames render on the board's own tokens.
- Read `url` and `reused` off the record rather than composing an address
- `reused: true` means a server was already up, so this run did not start it and its close leaves it running
- Report a refusal's `error.code` and stop, since no file stands in for a board

## The edit link

The address `serve` and `show` return opens a tab that can only look, and a selection needs one that can edit. Get that link when the first handover goes out:

```bash
frameboard open --root <board> --no-open --ttl 60 --json
```

- Give `writeUrl` beside the page address, saying it works once and the time `expiresAt` names, in the operator's own time zone
- Say what each is for, since the page address goes to the frames and keeps working after the edit link is spent
- Get a new one when the operator asks, or when a selection reads `tabs: 0`, and leave it out of every other handover
- Run it against the server already up, another session's included, and restart nothing
- Keep the link in chat alone, never in a file, a pull request, or a message to another session, since whoever holds it can write to the board

On a refusal, hand over the page address, name the refusal's `error.code`, and take the answer in chat.

## Home folders

The board's home lists every project, and a home folder gathers the projects of one kind so the operator finds a past drive without scrolling past every round. Each kind takes one folder, never one per project.

| Kind               | Home folder                                                                    |
| ------------------ | ------------------------------------------------------------------------------ |
| `app-drive`        | The `board-folder` key of the `[drive]` table, `Drives` when absent            |
| A groundwork track | `Groundwork`, holding each drawing track's `groundwork-<nn>` project           |
| A standalone pick  | `Picks`, holding each `pick-<nn>-<topic>` project                              |
| A prototype        | `Prototypes`, holding one project per product surface, per `prototype/home.md` |
| An explanation     | `Teach`, holding each lesson, concept, or workflow diagram                     |

Why a thing was drawn decides between the last two. One drawn to try a product goes under `Prototypes`, and one drawn to be understood goes under `Teach`, even where both show the same screen.

A pick that found a drive's, a pass's, a track's, or a prototype's project files nothing, since it already sits in that run's folder. A pick that adds one files it where that run would. Any other run files its project once the project exists, made or found.

- File it with `frameboard project group <project> <folder> --root <board> --json`, which takes the project as its name rather than through `--project`, and makes the folder when no project holds it yet
- Run the call on a found project too, since a project made before the folder existed sits loose on home. Leave one already in another folder there, such as a `Landing` the operator named.
- Skip the call when the folder resolves empty, which a config sets to keep a project on home, and on a project an earlier round named for its surface
- Report a refused group's `error.code` and draw on, since a loose project costs the operator a scroll and never a frame

## Drawing on the board

Read `drawing.md` beside this file before the first frame, for the widths, pages, layout, names, and heights every frame takes, and how a pick is asked.

## The references page

A round draws on the `references` page in `<project>`, which the `design-gather` skill writes and owns. Start the board first, then read `frameboard list` for it.

- Reuse a `references` page that holds frames, since an earlier `design-gather` run left it
- Otherwise invoke `canon:design-gather` with the sites the ask names, or bare when it names none
- Draft on when that skill refuses or does not resolve, or the operator declines references, and say no reference backs the arms
- Never put `references` on the run's list of pages, so a selection on it reads as no answer. It stays on the board after the close, as every page does.
- Find a reference's images in `<project>/assets/references/`, since Frameboard serves nothing from a page folder's subfolders

## Reading the selection

Read `frameboard selection --root <board> --json` when the operator's answer points at the board, such as "the selected one". Resolve it against the record's `project` and `page` as well as its `frames`, since every question reuses the `arm-<id>-<px>` names. Read a frame of any width as a pick of its arm.

A rule round's `arm-<id>-<case>-<px>` case frame reads as a pick of its arm the same way, per `rule-rounds.md` beside this file. So does a state frame, `arm-<id>-<state>-<px>`, per `content-states.md`.

| Selection                                                        | Reading                                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------- |
| One frame in `frames`, in the current round's row in `<project>` | The pick                                                  |
| One frame in `frames`, in an earlier round's row or page         | A revert, so name the round back before acting            |
| An `element` inside a picked frame                               | A correction the loop carries by its `index` and `hash`   |
| Several entries in `frames`                                      | Ask which one rather than taking the first                |
| Empty `frames`, another project, or a page the run never used    | No answer, so ask again rather than guess                 |
| A `-caption-` frame, or the page note `page-note-640`            | No answer, since neither holds an option to pick          |
| A frame named `states-<k>-<px>` or `siblings-<n>`                | No answer, since a strip the whole round shares is no arm |
| `tabs: 0`, or a `server-not-running` refusal                     | No board is open, so hand both links over and ask again   |

Every round of a question shares its page, so tell the rows apart by the arm.

- Read an arm the current round did not draw as an earlier round's, whichever page of the question holds it
- Read the shipped state, arm `0` or a topic page's current set, as a pick to keep the surface as it is, never as a revert
- Count a joined page, being a drive's topic page or an intake item's, as one the run used, and read a frame's `<arm>` as the arm

Pass the element's `hash` to `frameboard edit --hash` with its `index`. A frame rewritten since the operator picked refuses with `stale-address` rather than landing on another element, so ask for the pick again on that refusal.
