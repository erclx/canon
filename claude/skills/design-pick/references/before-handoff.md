---
title: Before the handoff
description: The checks a design-pick round takes once its capture is back and before the operator sees it, being the design-taste preflight, a read of every arm against that skill's catalog of tells, the spacing, overlap, stray-value, and text-style measures, and a test of a behavior round's arms against the requirements record's non-goals
---

# Before the handoff

Read at Step 3 on every round, once the capture is back and before the link goes out. A round the operator rejects as generic usually shows a look the taste skill already catalogs, and the session that drew it is the cheapest place to catch it.

Run it on a later round as on the first, since a correction can land a round in a look the first one never had.

## The preflight

The preflight is the taste skill's own last filter, run here against the round as drawn.

- Run `${CLAUDE_SKILL_DIR}/../design-taste/references/preflight.md` against the round
- Tick a box on what the composite shows, never on what an arm was meant to show
- Treat a box a drafted arm cannot tick as unfinished work. Fix the arm and capture again before handing over.

## The tells

A tell is a look a model reaches for by default, and one arm showing it spends an option the operator needed.

- Read each arm's composite against `${CLAUDE_SKILL_DIR}/../design-taste/references/tells.md`, the whole catalog and not the ten the taste skill's body lists
- Name the tell and the arm in one line where an arm shows one, then redraw that arm and capture again

## The measures

A capture shows uneven spacing to an eye already looking for it. These commands read it off every frame of the round, and none holds the round.

### Spacing and overlap

Point `canon drive` at each frame's own address, `<url>/frames/<project>/<page>/<frame>.html`, with the run's `width` and `heights` set to the size the frame was drawn at. A taller window shows a control the drawn screen cuts.

```bash
canon drive <frame-address> <run.json> --json
```

```json
{
  "viewport": { "width": 390, "heights": [844] },
  "probes": ["layout"],
  "steps": [{ "name": "on arrival", "kind": "wait", "ms": 250 }]
}
```

- Answer every finding with a fix or a reason. Uneven space is sometimes meant, so the reason can be one clause.
- Capture again after a fix, since the operator reads the composite
- Skip a finding on the arm's own label, which never ships

### Values off the record

Run the three value subjects over the same frame addresses, and read `scale.offRecord` from each record. A file opens without the sheets the board gives a frame, so its colors come back wrong.

```bash
canon inventory run font-size --json --frames <frame-address...>
canon inventory run radius --json --frames <frame-address...>
canon inventory run color --json --frames <frame-address...>
```

Read `undefined` first. A name there means the browser filled a value in, so fix the frame and run again before trusting the total.

- Drop each value the accepted list already holds, then swap a stray one for the nearest recorded value
- Name each new value the arm keeps in the round's question, with its arm and what it is for, so the pick accepts it knowingly
- Read a `scale.kind` of `stylesheet` the same way, since it holds what the page computed for the properties the record names
- Where `scale.kind` reads `no-values`, compare `treatments` with the stylesheet the record's lead names, by reading that file
- Where the project keeps no record or stylesheet, list the values the arms do not share and call none of them stray

### Text styles

Run the text subject over the same addresses, and read `notes` from the record. It lists each size, weight, and underline by the role of its text.

```bash
canon inventory run text-style --json --frames <frame-address...>
```

- Answer each note with a fix or a reason, since a scale can hold two near sizes on purpose
- Skip a note whose samples all sit in the arm's own label
- Read `location` on the note for the frame to fix, since each frame is compared with itself alone

### Accepted values

The operator accepts a value by picking an arm whose question named it. Keep each one so no later round raises it again.

- Append it to `accepted-values.md` in the folder each composite's `path` sits in, which belongs to this project alone, as one line carrying the subject, the value, and the page
- Hand the list to `canon:design-record` with the winning frames when the pick lands, and clear the lines it wrote into the record or the stylesheet

### A measure that did not run

Name a refusal from any of these commands beside the link with its reason, since a frame nobody measured is not a clean one.

## The page copy

Run this on a page a stranger reads to decide, such as a landing or pricing page, and skip it on an app's own screen, whose reader knows the product.

- Run the cold read and the claim check in `${CLAUDE_SKILL_DIR}/../ui-craft/references/page-copy.md` on the copy as drawn, reading `copy.md` beside it for labels and punctuation
- Fix each flagged line in the arm and capture again
- Hand the claim list over with the link, each claim beside what proves it, to the operator and to a judge on the run

## The non-goals

A round whose arms show what the product does, such as a storyboard or a demo flow, can draw a feature the project ruled out. One storyboard arm showed such a feature through two judged rounds and an operator approval before anyone caught it.

- Read each arm of such a round against the non-goals and constraints of the requirements record, at `canon/REQUIREMENTS.md` where the toolkit installed it
- Name the arm and the line ruling its feature out where one shows it, then redraw the arm without the feature and capture again
- Skip the test on a round of looks, such as a palette or a type scale, and where the project keeps no requirements record

## The shipping state

Arm `0` shows what ships, so none of these checks redraws it.

- Leave arm `0` as it is where it fails a box, shows a tell, draws a finding, or shows a ruled-out feature, since the baseline is what the operator compares against
- Name that box, tell, finding, or feature beside the link, so the operator reads the fault as the shipping state's

## What the handoff says

Say in one line beside the link that the preflight ran and the catalog was read, on a behavior round that each arm was read against the non-goals, and on a page for strangers that both copy checks ran. Whatever arm `0` failed follows it, since a box nobody mentions reads as a pass.

List each finding the measures left standing under that line with its reason, and each new value with its arm. Say the measures found nothing when they did.
