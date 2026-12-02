#!/usr/bin/env bash
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

# Assigns reviewers to a PR, based on the risk level, and tells them in Slack.
#
# A `low` or `medium` PR gets 1 reviewer. A `high` PR gets 2 reviewers.
# The candidates are the suggested reviewers of GitHub and the list below.
# The script picks the candidates that have the fewest open review requests.
# On a tie, a suggested reviewer goes first.
#
# Usage: assign-reviewers.sh <low|medium|high>
# Env:   GH_TOKEN, GH_REPO, PR_NUMBER, SLACK_BOT_TOKEN, SLACK_CHANNEL
set -euo pipefail

RISK="${1:?usage: assign-reviewers.sh <low|medium|high>}"
: "${GH_REPO:?}" "${PR_NUMBER:?}"

CANDIDATES=(rikukissa cibelius jamil314 makelicious naftis Nil20 tahmidrahman-dsi pankaj-pant zangetsu101)
# Only for PRs that change infrastructure
INFRA_REVIEWER=adskyiproger
INFRA_PATHS='^(charts/|infrastructure/|\.github/|Dockerfile|.*/Dockerfile|docker-compose.*\.yml)'

case "$RISK" in
  high) COUNT=2 ;;
  *) COUNT=1 ;;
esac

AUTHOR="$(gh api "repos/$GH_REPO/pulls/$PR_NUMBER" --jq '.user.login')"

# Do not change reviewers that a person has already chosen or that have already reviewed.
EXISTING="$(gh api "repos/$GH_REPO/pulls/$PR_NUMBER" --jq '[.requested_reviewers[].login] | length')"
REVIEWED="$(gh api --paginate "repos/$GH_REPO/pulls/$PR_NUMBER/reviews" --jq '.[] | select(.user.type != "Bot") | .user.login' | wc -l | tr -d ' ')"
if [ "$EXISTING" != "0" ] || [ "$REVIEWED" != "0" ]; then
  echo "The PR already has reviewers. Skipping."
  exit 0
fi

POOL=("${CANDIDATES[@]}")
if gh api --paginate "repos/$GH_REPO/pulls/$PR_NUMBER/files" --jq '.[].filename' | grep -Eq "$INFRA_PATHS"; then
  POOL+=("$INFRA_REVIEWER")
fi

# The suggested reviewers are best effort. The query can return an empty list.
OWNER="${GH_REPO%%/*}"
NAME="${GH_REPO##*/}"
SUGGESTED="$(gh api graphql \
  -f query='query($o:String!,$n:String!,$p:Int!){repository(owner:$o,name:$n){pullRequest(number:$p){suggestedReviewers{reviewer{login}}}}}' \
  -f o="$OWNER" -f n="$NAME" -F p="$PR_NUMBER" \
  --jq '.data.repository.pullRequest.suggestedReviewers[].reviewer.login' 2>/dev/null || true)"

# Rank: open review requests (fewest first), then suggested before not suggested.
RANKED=""
for login in "${POOL[@]}"; do
  [ "${login,,}" = "${AUTHOR,,}" ] && continue
  load="$(gh api -X GET search/issues \
    -f q="repo:$GH_REPO is:pr is:open review-requested:$login" \
    --jq '.total_count' 2>/dev/null || echo 999)"
  suggested=1
  if grep -qixF "$login" <<< "$SUGGESTED"; then suggested=0; fi
  # The random last field breaks the remaining ties, so the same person is not always first.
  RANKED+="$load $suggested $RANDOM $login"$'\n'
done

mapfile -t PICKED < <(sort -n -k1,1 -k2,2 -k3,3 <<< "$RANKED" | awk -v n="$COUNT" 'NF && ++i <= n {print $4}')

if [ "${#PICKED[@]}" -eq 0 ]; then
  echo "::warning::No reviewer was found"
  exit 0
fi

ARGS=()
for login in "${PICKED[@]}"; do ARGS+=(-f "reviewers[]=$login"); done
gh api --method POST "repos/$GH_REPO/pulls/$PR_NUMBER/requested_reviewers" "${ARGS[@]}" > /dev/null
echo "Requested review from: ${PICKED[*]}"
echo "**Reviewers:** ${PICKED[*]}" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

# Slack: best effort. A Slack error must not fail the review.
if [ -z "${SLACK_BOT_TOKEN:-}" ] || [ -z "${SLACK_CHANNEL:-}" ]; then
  echo "::warning::SLACK_BOT_TOKEN or SLACK_CHANNEL is not set. No Slack message sent."
  exit 0
fi

mention() {
  local login="$1" email id=""
  email="$(gh api "users/$login" --jq '.email // empty' 2>/dev/null || true)"
  if [ -n "$email" ]; then
    id="$(curl -sS -G https://slack.com/api/users.lookupByEmail \
      -H "Authorization: Bearer $SLACK_BOT_TOKEN" \
      --data-urlencode "email=$email" | jq -r 'select(.ok) | .user.id // empty')"
  fi
  if [ -n "$id" ]; then echo "<@$id>"; else echo "@$login"; fi
}

MENTIONS=()
for login in "${PICKED[@]}"; do MENTIONS+=("$(mention "$login")"); done
LIST="${MENTIONS[*]}"
LIST="${LIST// /, }"

PR_JSON="$(gh api "repos/$GH_REPO/pulls/$PR_NUMBER" --jq '{title, url: .html_url}')"
TITLE="$(jq -r .title <<< "$PR_JSON")"
URL="$(jq -r .url <<< "$PR_JSON")"
TEXT=":eyes: $LIST, please review <$URL|#$PR_NUMBER $TITLE> by $AUTHOR. Risk: *$RISK*."

RESPONSE="$(jq -n --arg channel "$SLACK_CHANNEL" --arg text "$TEXT" \
    '{channel: $channel, text: $text, unfurl_links: false}' |
  curl -sS -X POST https://slack.com/api/chat.postMessage \
    -H "Authorization: Bearer $SLACK_BOT_TOKEN" \
    -H 'Content-type: application/json; charset=utf-8' \
    --data @-)"
jq -e '.ok' <<< "$RESPONSE" > /dev/null || echo "::warning::Slack error: $RESPONSE"
