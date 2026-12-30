---
name: prompt-start-session
description: Why starting a planner, a reviewer, a builder, or a review fixer from a plain session is a saved prompt, and the prompt-only bound it keeps
---

# Prompt start session requirement

## Gap

Only an orchestrator starts other sessions, so in a project without one the user writes each launch by hand. They have to work out the role, the model, and the id the new session reports to, and a wrong or missing id leaves its questions and results with nobody.

The launch pages also expect a task board. A session following them in a project that has none looks for a board that is not there.

## Must

- One prompt starts a planner, a reviewer, a builder, or a review fixer for one or more pull requests, opening on the role
- The session it is typed in has the user's go to start the other one and is its controller, unless an orchestrator is running, which gets the ask instead
- The user can ask for a session they talk with, or for the prompt to paste and the model to pick
- A missing role, pull request, or plan comes back to the user before anything starts, and a project with no board goes on without a task
- The user hears the session's name and model, then only the questions that are theirs, findings nobody is there to fix, and the result

## Must not

- Carry steps, guards, or command lines in the body, since the launch pages it names hold them
- Merge, or let anything but the user typing its name start it

## Out of scope

- Work split over several sessions, or sharing files between them, which `role-orchestrator` owns
- One task taken from an idea to a reviewed draft, which `prompt-one-off` owns
- Settling work this session already built, which `prompt-ship-with-reviewer` owns
