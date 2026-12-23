#!/usr/bin/env bash
# Launches the build swarm: one headless Claude Code team lead per team, each in
# its own git worktree and branch, in parallel. See docs/build-swarm.md.
#
#   build-swarm/run.sh                 # all teams
#   build-swarm/run.sh users tasks     # some teams
#
# Requirements: clean git tree on main, the test DB running
#   docker compose -f apps/task-manager/docker-compose.yml --profile test up -d --wait mysql-test
set -euo pipefail

# Model and effort for team leads (subagents set theirs in .claude/agents/).
SWARM_MODEL="${SWARM_MODEL:-claude-opus-5-6}"
SWARM_EFFORT="${SWARM_EFFORT:-medium}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
WORKTREES="$(dirname "$REPO")/$(basename "$REPO")-worktrees"
RUN_ID="$(date +%Y%m%d-%H%M%S)"
RUN_DIR="$REPO/build-swarm/runs/$RUN_ID"
MAILBOX="$RUN_DIR/mailbox"
TEAMS=("$@")
[ ${#TEAMS[@]} -eq 0 ] && TEAMS=(users tasks notify gateway web)

scope_of() {
  case "$1" in
    web) echo "apps/task-manager/web" ;;
    *) echo "apps/task-manager/services/$1" ;;
  esac
}

cd "$REPO"
if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash your changes first: worktrees branch from HEAD." >&2
  exit 1
fi
if ! (exec 3<>/dev/tcp/127.0.0.1/3307) 2>/dev/null; then
  echo "Test DB not reachable on 127.0.0.1:3307. Start it:" >&2
  echo "  docker compose -f apps/task-manager/docker-compose.yml --profile test up -d --wait mysql-test" >&2
  exit 1
fi

mkdir -p "$MAILBOX" "$WORKTREES"
printf '# Contract and platform requests\n\nAppend requests below as `## [team] title`.\n' > "$MAILBOX/contract-requests.md"
echo "Run $RUN_ID: teams ${TEAMS[*]}"

launch_team() {
  local team="$1" scope workspace wt settings prompt extra final
  scope="$(scope_of "$team")"
  workspace="@task-manager/$team"
  wt="$WORKTREES/$team"
  mkdir -p "$MAILBOX/$team"

  # Fresh worktree on a fresh branch from the current HEAD.
  git worktree remove --force "$wt" 2>/dev/null || true
  git branch -D "build/$team" 2>/dev/null || true
  git worktree add -q -b "build/$team" "$wt" HEAD
  (cd "$wt" && npm ci --silent --no-audit --no-fund && npm run --silent prisma:generate >/dev/null)

  # Permissions are the real boundary: edits only in the team's folder and the
  # mailbox; no installs, pushes, merges or Docker. Anything not allowed is
  # denied automatically (permission mode dontAsk).
  settings="$RUN_DIR/$team.settings.json"
  cat > "$settings" <<JSON
{
  "attribution": { "commit": "", "pr": "" },
  "includeCoAuthoredBy": false,
  "permissions": {
    "allow": [
      "Read", "Glob", "Grep", "Agent", "Skill", "TodoWrite",
      "Edit(/$wt/$scope/**)", "Write(/$wt/$scope/**)",
      "Edit(/$MAILBOX/**)", "Write(/$MAILBOX/**)",
      "Bash(npm test*)", "Bash(npm run *)", "Bash(npx vitest*)", "Bash(npx tsc*)",
      "Bash(npx eslint*)", "Bash(npx prettier*)", "Bash(npx prisma *)", "Bash(npx next *)",
      "Bash(git status*)", "Bash(git diff*)", "Bash(git log*)", "Bash(git show*)",
      "Bash(git add *)", "Bash(git commit *)",
      "Bash(ls*)", "Bash(pwd)", "Bash(cd *)", "Bash(cat *)", "Bash(head *)", "Bash(tail *)",
      "Bash(wc *)", "Bash(grep *)", "Bash(find *)", "Bash(mkdir *)"
    ],
    "deny": [
      "Bash(git push*)", "Bash(git merge*)", "Bash(git rebase*)", "Bash(git reset*)",
      "Bash(git checkout*)", "Bash(git switch*)", "Bash(git worktree*)", "Bash(git branch*)",
      "Bash(npm install*)", "Bash(npm i *)", "Bash(npm uninstall*)", "Bash(npm ci*)",
      "Bash(npx prisma migrate reset*)", "Bash(docker*)", "Bash(rm -rf*)",
      "WebFetch", "WebSearch"
    ]
  }
}
JSON

  extra=""; final=""
  if [ "$team" = "web" ]; then
    extra="- \`ux-reviewer\`: reviews design, motion, copy and accessibility. Run it after the senior engineer in every slice that changes UI, and treat CHANGES REQUIRED like the senior's."
    final=", then \`ux-reviewer\` on the whole app"
  fi
  prompt="$(sed -e "s|{{TEAM}}|$team|g" -e "s|{{WORKTREE}}|$wt|g" -e "s|{{MAILBOX}}|$MAILBOX|g" \
    -e "s|{{SCOPE}}|$scope|g" -e "s|{{WORKSPACE}}|$workspace|g" -e "s|{{FINAL_REVIEWERS}}|$final|g" \
    "$REPO/build-swarm/lead-prompt.md" | awk -v extra="$extra" '{ if ($0 == "{{EXTRA_REVIEWERS}}") { if (extra != "") print extra } else print }')"

  echo "  launching $team lead in $wt"
  (
    cd "$wt"
    start=$(date +%s)
    claude -p "$prompt" \
      --settings "$settings" \
      --permission-mode dontAsk \
      --model "$SWARM_MODEL" --effort "$SWARM_EFFORT" \
      --add-dir "$MAILBOX" \
      --output-format stream-json --verbose \
      > "$RUN_DIR/$team.log.jsonl" 2> "$RUN_DIR/$team.stderr" || echo "exit $?" >> "$RUN_DIR/$team.stderr"
    echo "$team finished in $(( $(date +%s) - start ))s" >> "$RUN_DIR/finished.txt"
  ) &
}

for team in "${TEAMS[@]}"; do launch_team "$team"; done
echo "All leads launched. Watch progress with: build-swarm/status.sh $RUN_ID"
wait
echo "All leads finished."
"$REPO/build-swarm/status.sh" "$RUN_ID"
