# Ready-made parts standards

## What starts from shadcn

- Start a button, input, tab row, menu, table, dialog, card, badge, tooltip, or message from the matching shadcn component, whether the part is drawn or built.
- Keep the layout, headlines, pictures, colors, and overall look the project's own, since a component settles how one part works and never how the page reads.
- Use the project's own part where its design record or component set has one, and fetch nothing for it.

## Reading the component

- Print the source with `bunx shadcn@latest view <name>`, which runs in any folder and changes nothing.
- Open the guide whose address `bunx shadcn@latest docs <name>` prints, then the primitive it links, since the source leaves the keys to that library.
- Look for `dropdown-menu` or `context-menu` as the menu, `alert-dialog` as the confirm, `sonner` as the passing message, and `alert` as the one that stays.

## Taking from it

- Take its states, its spacing, and its keyboard use, and set each color role it names, such as `primary`, to the project's own color.
- Install a component only in a React project whose `components.json` already exists, through `bunx shadcn@latest add <name>`.
- Copy the look and the behavior everywhere else, and install nothing. A drawn frame and a project with no React both take this.
- Hold the rest of this skill's references over the component, and fix what it misses in the copy.

## Naming what was taken

- Name each part, the component it started from, and what was taken in the handover, such as `view switch: states, spacing, and arrow keys from shadcn tabs`.
- Name a part that came from the project's own set as such, so nobody looks for a component behind it.
- Draw the part from the project's own rules when the registry cannot be read, and say in the handover that shadcn was not read.
