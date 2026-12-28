#!/usr/bin/env bash
# Writes the step summary saying whether the captured landing page frames match
# the committed baseline. A moved capture is expected when the page or a
# catalog it reads changed, so it reports and never fails.
set -e

# Lists new frames in the diff, and leaves dropped ones unstaged so it lists them too
git add --intent-to-add --ignore-removal -- assets/evidence/home
if git diff --quiet -- assets/evidence/home; then
  echo "The captured frames match the committed baseline." >>"$GITHUB_STEP_SUMMARY"
  exit 0
fi
{
  echo "### The landing page capture moved"
  echo
  echo "These frames differ from the committed baseline. That is expected"
  echo "when this pull request changes the page, or when a catalog the page"
  echo "reads has moved, and it is not a failure."
  echo
  echo '```'
  git diff --stat -- assets/evidence/home
  echo '```'
  echo
  echo "If this pull request changed the page, download the"
  echo "\`landing-page-capture\` artifact, replace \`assets/evidence/home/\`"
  echo "with it, and commit the frames before the reviews start. If it did"
  echo "not, leave them out, since the refresh job on \`main\` covers them."
} >>"$GITHUB_STEP_SUMMARY"
