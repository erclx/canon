---
title: Section prototypes
description: Working on one section of a page at a time, covering when a page gets one prototype or several, how a section page is made and marked, options below a prototype, the shared stylesheet, and putting finished sections together
---

# Section prototypes

Read when the surface is a page with more than one section, before its second section is worked on. A section worked on inside the whole page drags every other section into each version, and its styles reach parts nobody was looking at.

## Contents

- [One prototype or several](#one-prototype-or-several)
- [Make a section page](#make-a-section-page)
- [Options below a prototype](#options-below-a-prototype)
- [What every section shares](#what-every-section-shares)
- [Put sections together](#put-sections-together)

## One prototype or several

Count what the operator will work on separately.

| The surface                                     | Prototypes                                  |
| ----------------------------------------------- | ------------------------------------------- |
| A page with one section, or one small component | One                                         |
| Anything bigger                                 | The main one, and one per section worked on |

Every page here sits in the product's own project, per `home.md` beside this file. The main prototype is on the page `prototype`. A section's is on `<section>-section`, with its folder at `<project>/assets/<section>-section/` and versions of its own. Make a section's page when work on it starts, never all of them ahead.

## Make a section page

A section page is the main page with the other sections hidden, so the section still sits under the real header, on the real values, at its real width.

1. Copy the newest file from the main prototype's `source/` to `<project>/assets/<section>-section/page.html`.
2. Set `data-only="<section>"` on its `body`, which tells the command it is a section.
3. Hide the other sections and the footer in a style of its own, outside the marks below, such as `main > *:not(#hero), body > footer { display: none !important }`.
4. Keep the section's markup, style, and script between marks, taking out any older copy before the new one goes in.
5. Add its frames, and publish it per `versions.md` beside this file.

### The marks

The marks let a section's three parts come out of one page and go into another whole. A section with no style of its own still carries an empty pair, since the command checks what sits between them.

```html
<style>
  /* section: hero */
  #hero .title {
    letter-spacing: -0.02em;
  }
  /* end: hero */
</style>

<!-- section: hero -->
<section id="hero">...</section>
<!-- end: hero -->

<script type="module">
  /* section: hero */
  document.querySelector('#hero .copy').addEventListener('click', copy)
  /* end: hero */
</script>
```

- Start every selector with the section's id, since a class or a bare tag restyles the other sections once they share a page. The command refuses the first one that does not.
- Name a keyframe, a view transition, and any other named at-rule `<section>-<name>`, since those names are shared by the whole page
- Write nothing for the section outside its marks, since only what is between them reaches the main page
- Look at the page at every width for a hidden section that came back, and run each control once to see that its script fires once

## Options below a prototype

A prototype and its options share one board page, the prototype on top, so the operator compares them without changing pages.

- Wrap the prototype's frames in a board section named `prototype` with the `current` tone, as `../sections.md` states for any group
- Start the first round of options below that section's box, spaced as `../sections.md` states, each option in a section named for its arm
- Draw an option as its section alone, with no header, since the header is not what is being picked
- Never mute the prototype's section while rounds pass below it, since each round is judged beside it

## What every section shares

A change to a part every section shows, such as the site header, has no section of its own.

- Write it in `<project>/assets/prototype-shared.css`, and nothing about one section
- Run `canon prototype build` on every section folder after an edit, which adds the file to each section page
- Expect the main prototype to go without it until the sections are put together
- Take a new look for a shared part through options first, as for any part
- Keep one file per project once a prototype is split by area, and make a change to a shared part in each

## Put sections together

Do it only when the operator says so. Finished sections wait in their own prototypes until then, and a finished section is never a reason to ask.

1. Take each section's newest file from its `source/`, and copy what sits between its marks.
2. Take the older copy of all three parts out of the main `page.html`, and put the new ones in its place.
3. Move the rules in `prototype-shared.css` into the main page's own styles, and delete the file.
4. Add each section's scenarios to the main `scenarios.js`.
5. Run the whole check on the main page, then publish it as `asked`, naming each section in `--what`.

Judge a scroll effect on the main page alone. A section page is often too short to scroll, and a frame that hugs its height never does, so an effect that looks still there may work.
