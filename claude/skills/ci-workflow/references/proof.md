---
title: Proving a workflow change
description: The order that proves a workflow change without a test pull request, from a unit test to a private scratch repository, and the throwaway branch that proves a hand-started workflow before its file reaches the default branch
---

# Proving a workflow change

Never open a pull request in the project's own repository only to test something. Its author cannot delete one, so it stays in the history with its red checks. GitHub Support [won't remove non-sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) either.

## The order

Take the first step that can show the change, and move to the next only when it cannot.

1. Write a unit test on the script that decides, which covers every kind of change without a run.
2. Read the run on the pull request the plan ships, since it runs the changed workflow on a real event.
3. Push a throwaway branch, per the section below, for a job that pull request does not start.
4. Make a private scratch repository for what needs a pull request event the plan's own cannot give, such as a red check or a second kind of change.

Report what stays unproved when the last step is refused, rather than opening the pull request in the project.

### The scratch repository

A test pull request belongs here alone, since deleting the repository takes it away.

- Ask the operator once, before making it, for a yes to both creating and deleting it
- Name the cost in that question, since runs are free in a public repository and a private one draws on the account's included minutes
- Name the login scope too. `gh repo delete` needs `delete_repo`, which a default login lacks and only the operator can grant, with `gh auth refresh -s delete_repo`.
- Make it a copy of the real one. Clone the project, run `gh repo create <name> --private`, then push the default branch and the branch under test to it, as that code stands.
- Copy the run's result into the plan's pull request before deleting the repository, since a link to the run dies with it

### What the copy lacks

The push carries code and history alone. Secrets, branch rules, and other GitHub settings stay behind in the project.

- Set up by hand each one the proof needs before opening the pull request, such as the branch rule that requires a check
- Report the proof as not made when one cannot be set up, since a run missing its secret or its rule shows nothing about the project

## The throwaway branch

GitHub offers a hand-started run only once the file is on the default branch, so a pull request adding one merges unproved. A push runs the workflow file its own branch carries, so a throwaway branch runs the jobs first. Open no pull request from it.

1. Branch one commit past the pull request's head, such as `proof/compare`.
2. In that commit, add `push: branches: [proof/compare]` to the triggers and write a literal ref in place of each `inputs` value, which a push leaves empty.
3. Push the branch, find the run with `gh run list --branch proof/compare`, and read it to the end.
4. Delete the branch from the remote and locally, and link the run from the pull request.

### What the proof covers

The run proves the jobs and their steps, and never the input form.

- Keep the trigger off the pull request's own branch, so no reviewer has to check that a later commit took it back out
- Fix what the run shows on the pull request's branch, then repeat the proof from the new head
- Start one run by hand after the merge, since the inputs are the one part the push replaced
