#!/usr/bin/env bash
# Keep exactly one open issue per security topic.
#
#   track-security.sh <title> <exit-code> <report-file> <how-to-fix>
#
# Exit code 0 closes the issue (with a note) if one is open. Anything else opens
# it, or adds a comment with the latest report if it is already open, so the
# thread shows when a finding appeared and what it was.
set -euo pipefail

title="$1"
code="$2"
report="$3"
advice="$4"
label="security-tracking"

gh label create "$label" --color d73a4a --description "Automated: a known vulnerability needs attention" >/dev/null 2>&1 || true

number=$(gh issue list --label "$label" --state open --search "\"$title\" in:title" --json number,title \
  --jq "map(select(.title == \"$title\")) | .[0].number // empty")

if [ "$code" = "0" ]; then
  if [ -n "$number" ]; then
    gh issue close "$number" --comment "Clear as of $(date -u +%Y-%m-%d). Closing."
  fi
  exit 0
fi

body=$(printf '%s\n\n```\n%s\n```\n\n%s\n\nThis issue is kept by `.github/workflows/security.yml` and closes itself when the finding is gone.\n' \
  "Found on $(date -u +%Y-%m-%d)." "$(head -c 20000 "$report")" "$advice")

if [ -n "$number" ]; then
  gh issue comment "$number" --body "$body"
else
  gh issue create --title "$title" --label "$label" --body "$body"
fi
