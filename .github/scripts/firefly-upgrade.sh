#!/usr/bin/env bash
# Bring each open Dependabot "new Firefly III image" pull request up to date.
#
# Run by .github/workflows/firefly-upgrade.yml from the DEFAULT branch, with
# dependencies already installed from the default branch's lockfile. For each
# pull request it:
#
#   - refuses anything that changes more than the two compose files, so the
#     scripts it then runs are the default branch's own;
#   - refreshes the vendored spec and regenerates the client;
#   - runs typecheck, lint and the unit tests on the result;
#   - commits what changed to the pull request's branch, asks for the pull
#     request's checks to run again, and comments with the outcome.
#
# It never merges. Exit status is non-zero if any pull request's checks fail, so
# the run is red when somebody needs to look.
set -uo pipefail

: "${GH_TOKEN:?GH_TOKEN is required}"
default_branch=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')
default_branch=${default_branch:-main}
failed=0

pick() { sed -n 's#.*image: fireflyiii/core:version-\([0-9][0-9.]*\).*#\1#p' | head -1; }

prs=$(gh pr list --state open --json number,headRefName,author \
  --jq '.[] | select(.author.login == "app/dependabot" or .author.login == "dependabot[bot]") | select(.headRefName | startswith("dependabot/docker_compose/")) | "\(.number) \(.headRefName)"')

if [ -z "$prs" ]; then
  echo "No open Firefly upgrade pull requests."
  exit 0
fi

while read -r number branch; do
  echo "::group::#$number $branch"
  git fetch --quiet --no-tags origin "$branch" "$default_branch"
  git checkout --quiet -B upgrade "origin/$branch"

  bad=0
  while read -r file; do
    case "$file" in
      docker-compose.yml | deploy/truenas/docker-compose.example.yml) ;;
      *) echo "::warning::#$number changes $file; leaving it alone."; bad=1 ;;
    esac
  done < <(git diff --name-only "origin/$default_branch"...HEAD)
  if [ "$bad" = 1 ]; then echo "::endgroup::"; continue; fi

  if [ "$(git log -1 --format=%an)" = "github-actions[bot]" ]; then
    echo "Already upgraded."
    echo "::endgroup::"
    continue
  fi

  new=$(pick < docker-compose.yml)
  old=$(git show "origin/$default_branch:docker-compose.yml" | pick)
  major=false
  [ "${old%%.*}" != "${new%%.*}" ] && major=true

  pnpm spec:update > "$RUNNER_TEMP/spec.log" 2>&1
  spec_code=$?
  # 0 up to date or additive, 2 operations removed or renamed, 1 could not fetch.
  if [ "$spec_code" = 0 ] || [ "$spec_code" = 2 ]; then pnpm spec:codegen > /dev/null 2>&1; fi

  pnpm typecheck > "$RUNNER_TEMP/typecheck.log" 2>&1; tc=$?
  pnpm lint > "$RUNNER_TEMP/lint.log" 2>&1; li=$?
  pnpm test > "$RUNNER_TEMP/test.log" 2>&1; te=$?

  pushed=false
  git add -A spec
  if ! git diff --cached --quiet; then
    git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
      commit --quiet -m "chore(firefly): refresh the API spec and client for $new"
    if git push --quiet origin "HEAD:$branch"; then
      pushed=true
      # A push made with the workflow token does not start the pull request's
      # checks. Dispatch is exempt from that rule.
      gh workflow run release.yml --ref "$branch" || true
    fi
  fi

  ok() { [ "$1" = "0" ] && echo "passed" || echo "FAILED"; }
  {
    echo "### Firefly III $old → $new"
    echo
    if [ "$major" = true ]; then
      echo "> **Major version.** Expect API changes. Read Firefly III's release notes before merging."
      echo
    fi
    case "$spec_code" in
      0) if [ "$pushed" = true ]; then echo "**API spec:** refreshed and committed here."; else echo "**API spec:** already current; there is no newer one published yet (the spec trails Firefly releases by some time). Only the image changes."; fi ;;
      2) echo "**API spec:** refreshed, and operations were **removed or renamed**. That is breaking: see the list below and fix the callers." ;;
      *) echo "**API spec:** could not be refreshed this time; it will be tried again." ;;
    esac
    echo
    echo "| Check | Result |"
    echo "| --- | --- |"
    echo "| Typecheck | $(ok "$tc") |"
    echo "| Lint | $(ok "$li") |"
    echo "| Unit tests | $(ok "$te") |"
    echo
    echo "<details><summary>Spec output</summary>"
    echo
    echo '```'
    tail -n 40 "$RUNNER_TEMP/spec.log"
    echo '```'
    echo "</details>"
    echo
    echo "The pull request's own checks include the end-to-end run against the new image."
    echo
    echo "**Still for a person:** read the Firefly III release notes, try the managed-instance"
    echo "sign-up and the webhook signature if either is in use (\`docs/FIREFLY_UPGRADES.md\`),"
    echo "then merge. This workflow never merges."
  } > "$RUNNER_TEMP/comment.md"
  gh pr comment "$number" --edit-last --create-if-none --body-file "$RUNNER_TEMP/comment.md" || true

  if [ "$tc" != 0 ] || [ "$li" != 0 ] || [ "$te" != 0 ]; then
    echo "::error::#$number does not typecheck, lint or pass its tests."
    failed=1
  fi
  echo "::endgroup::"
done <<< "$prs"

exit "$failed"
