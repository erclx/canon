---
name: review-pr
description: What the independent pull request review is for, the gaps it closes, and why it posts until nothing is open
---

# Review PR requirement

## Gap

Without this skill, a pull request is reviewed only by the session that wrote it, which cannot see a sibling branch in flight. Findings land in chat and leave the thread with no record. A review that opens and never closes is worse than none, since a reader cannot tell an unanswered review from a confirmed one.

A finding also stops being true by argument rather than by a fix, and dropping it silently reads like one everyone forgot. A `## For the reviewer` request reaches no reader unless this side reads it. Scoping a later pass off GitHub's review stamp skips real work, since the stamp follows an author's push onto a commit the pass never saw.

## Must

- Passes post until the review closes, with the heading set from the finding count so the latest comment reports whether anything is open, and a risk label found too low is raised
- The pass is detected from the thread by heading equality, and a later pass covers only the commits since the prior one, or after a rebase only the commits git reports as new, changed, or gone
- The review applies the integration, contract, and consumer lenses, `review-craft`'s axes and evidence bar, and `test-craft`'s filter over the changed tests, and a claim it ran names what ran
- A withdrawal or regrade is stated on the thread with the fact that settled it, and a `## For the reviewer` bullet and each `**Review focus:**` item are answered
- The body file is keyed on the number, the head, and the response it answers, and the comment is scanned for banned characters and phase labels before posting

### On the threads and the callout

A finding and its fix read together only on their line, and a callout has to be true now.

- Each finding on a line in the diff opens as a thread there, any other stays in the review comment, and the two together hold every finding
- The reviewer resolves each of its own threads once it has read the fix, and closes only when none of them is open
- A thread a person or another bot opened is never resolved, and no thread is resolved on the worker's word alone
- Every body opens on a red, yellow, or green callout, and posting a close turns it blue on each earlier open review, with a link to the close, and changes nothing else there

### On a retried test

A test that fails and then passes on a retry leaves the check green, so only the job log shows it.

- Every pass names each test that passed only on a retry at the head it read, or says which job logs that could have shown one went unread

### On a cause

One cause fixed a symptom at a time reaches several pull requests, and a release can ship one of them.

- A finding on how the code behaves names its cause apart from what was seen, and one that repeats a fix merged lately on the same files is marked so

### On the first pass and the late ones

Code misread as correct is never doubted, so doubt alone never runs it. A late pass can hold a pull request over a case hardly anyone meets.

- A first pass over a high-risk change runs the one or two functions its safety rests on with random and broken input, and reports or explains each odd result
- From the third pass on, a case only an unusual run reaches is named in the close and holds nothing
- A fault met in normal use, a loss for good, a weakened test, and a broken project rule still hold on any pass

## Must not

- Merge, which stays the human's decision
- Review local uncommitted changes, or run without an open pull request
- Read the author's argument, being the Summary and Technical context
- Publish a claim it did not check, or fall through to a full pass when the head fetch fails or the head repeats with no response
- Invent a heading beyond the two it posts and the one `review-address` owns, or lecture on process, since the lenses land as findings

## Out of scope

- Fixing what it finds, which `review-address` owns
- What a review looks for and how much evidence a finding needs, which `review-craft` owns
- Which layer a test belongs at, which `test-craft` owns
