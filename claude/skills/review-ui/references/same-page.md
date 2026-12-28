---
title: Compare a page instead of driving it
description: What each review-ui pass saves of the page it drove, when a byte comparison at a later head may stand in for a drive, and the verdict a compared pass posts
---

# Compare a page instead of driving it

Steps 4 and 6 of `review-ui` save the page a pass drove, and a later pass owed a re-drive compares it before Step 5. A push that leaves every file of the page identical then keeps its verdict without a second drive.

Only this pass compares. A worker's word that the page is unchanged never counts, and `canon pr lift` and `canon pr tick` keep their own rules. Every doubt below ends in a full drive.

## Record what the page loads

Run this in each session right after Step 4 opens it, then `reload`, so the first load is on the list. The recorder survives a navigation, which clears the browser CLI's own `requests` list.

```bash
canon browser -s=<project>-<number> --raw run-code "async page => { const c = page.context(); c.seen = []; const ws = p => p.on('websocket', w => c.seen.push('WS websocket ' + w.url())); c.on('request', r => c.seen.push([r.method(), r.resourceType(), r.url()].join(' '))); c.on('page', ws); ws(page) }"
```

Skip the recording, and so save nothing, where a comparison could never stand:

- The config declares `access`, since a plain fetch reads the locked page at both heads and finds them equal
- The drive-copy record's `targets` names more than one app
- The head declares `[prove]`
- The address is neither a hosted preview reading `fresh` nor one served by a drive-copy record carrying `checkout`, since any other local server can still show an older build

## Save the page

Save once Step 6's sweep ends, before it closes the browser and while the address still answers. Make `.canon/tmp/pr/review-ui/<number>/pages/<short-sha>-<pass>/files/` with a lone `mkdir -p`, and run the rest from the folder above `files/`.

1. Read each session's list into `seen.txt`, appending the second session's:

```bash
canon browser -s=<project>-<number> --raw run-code "async page => page.context().seen.join('\n')" | jq -r . >> seen.txt
```

2. Look for a request that saved something or asked a server for data, then count the cookies in each session. Any line printed, or any count but 0, ends the save here:

```bash
grep -vE '^GET (document|stylesheet|script|image|font|media|manifest|texttrack) ' seen.txt
canon browser -s=<project>-<number> --raw run-code "async page => (await page.context().cookies()).length"
```

3. Write the evidence record Step 2 read to `evidence.json`, and the paths to `paths.txt`, with `<origin>` the scheme, host, and port the pass drove:

```bash
awk '{print $3}' seen.txt | grep '^http' | sed -e 's/#.*//' -e 's|^<origin>/|/|' | sort -u > paths.txt
```

4. Fetch every path into `files/`, and list each with its status, its type, its security policy, any cookie it sets, and its hash:

```bash
n=0; while read -r path; do n=$((n+1)); case $path in /*) url="<origin>$path" ;; *) url=$path ;; esac; meta=$(curl -s -o "files/$n" -w '%{http_code} %{content_type} %header{content-security-policy} %header{set-cookie}' "$url"); echo "$path $meta $(shasum -a 256 < "files/$n")"; done < paths.txt > files.txt
```

A server can change under a page that did not, which the first half of step 2 rules out. The fetch in step 4 sends no cookie, so it would miss a page drawn from one, which the second half does.

A folder holding no `files.txt` is no saved copy, so write that file under no other name and never by hand.

## When a comparison may stand

Compare only when all of these hold, and drive the whole checklist otherwise.

- The newest UI verdict is `## UI review closed`, and its marker names an older head
- The newest folder under `pages/` for that marker's head holds `files.txt`
- No later folder exists for the head being compared
- None of the cases that skip the recording holds now, read once the new address is up

## Compare at the new head

Run Steps 1 to 3 as usual, so the address is known to serve the head. On the local rung run Step 4's drive-copy call too, and take its `url`, but open no browser yet.

1. Make the new head's folder as above, and copy the saved `paths.txt` into it.
2. Run the fetch loop there against the new `<origin>`, writing `compared.txt` in place of `files.txt`.
3. Run `cmp <saved folder>/files.txt compared.txt`, and read the second column of `compared.txt`.

The page is the same only when `cmp` prints nothing, `paths.txt` is not empty, and every status reads 200. One differing file, or one that could not be fetched, sends the pass to a full drive from Step 4.

## Drive what the page cannot answer

A page that held still says nothing about a checklist that moved. Compare the new evidence record with the saved `evidence.json` by box text, never by number, and drive these alone:

- A box the saved record lacks, or whose text changed
- A box the standing close left not driven
- A reel the saved record does not link, judged per `${CLAUDE_SKILL_DIR}/references/reel.md`

Open the browser with the recording above when any box is owed. Fold what it loads into this head's `paths.txt` and fetch again, ending the save on step 2's test as a first pass does.

When no box is owed, rename `compared.txt` to `files.txt` and write the new `evidence.json`, so the next push compares against this head.

## Post the verdict

Run Step 7's stop and worktree check, then write the full body from the standing close. Carry each box's verdict, reading, and frame link as they stand, and count the boxes again from the new checklist.

Say the comparison on its own line right under the count line, naming both commits:

```plaintext
Page compared, not driven again: all <N> files it loads at `<short-sha>` match the ones driven at `<driven-short-sha>`.
```

- `<driven-short-sha>` is the commit a browser last drove, so a second comparison in a row copies it off the standing line
- Add `Driven at this head: <box numbers>.` to that line when a box was owed
- Post through `${CLAUDE_SKILL_DIR}/references/close-out.md`, keeping its `Re-checked at` line, with the marker naming the new head
- A box or a reel that fails here opens the heading, and posts as its own review per `${CLAUDE_SKILL_DIR}/references/post.md`

Then run Steps 8 to 10 as after a drive, ticking every passed box at the new head.
