#!/usr/bin/env bash
# Resumes team leads of an earlier run (e.g. after a usage limit), keeping each
# lead's own session, worktree, branch and uncommitted work.
#
#   build-swarm/resume.sh                          # all unfinished teams of the latest run
#   build-swarm/resume.sh <run-id> users tasks     # some teams of a given run
#   MAX_PARALLEL=2 build-swarm/resume.sh           # at most 2 leads at a time (saves usage)
set -euo pipefail

# Model and effort for team leads (subagents set theirs in .claude/agents/).
SWARM_MODEL="${SWARM_MODEL:-claude-opus-5-6}"
SWARM_EFFORT="${SWARM_EFFORT:-medium}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
WORKTREES="$(dirname "$REPO")/$(basename "$REPO")-worktrees"
if [ $# -gt 0 ] && [ -d "$REPO/build-swarm/runs/$1" ]; then RUN_ID="$1"; shift; else
  RUN_ID="$(ls -1 "$REPO/build-swarm/runs" | sort | tail -1)"; fi
RUN_DIR="$REPO/build-swarm/runs/$RUN_ID"
MAILBOX="$RUN_DIR/mailbox"
MAX_PARALLEL="${MAX_PARALLEL:-5}"

TEAMS=("$@")
if [ ${#TEAMS[@]} -eq 0 ]; then
  for log in "$RUN_DIR"/*.log.jsonl; do
    team="$(basename "$log" .log.jsonl)"
    grep -q '^STATUS: DONE' "$MAILBOX/$team/status.md" 2>/dev/null || TEAMS+=("$team")
  done
fi
[ ${#TEAMS[@]} -eq 0 ] && { echo "Every team is done."; exit 0; }
echo "Resuming run $RUN_ID: ${TEAMS[*]} (max $MAX_PARALLEL at a time)"

resume_team() {
  local team="$1" log sid
  log="$RUN_DIR/$team.log.jsonl"
  sid="$(head -1 "$log" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).session_id))')"
  echo "  resuming $team (session $sid)"
  (
    cd "$WORKTREES/$team"
    start=$(date +%s)
    claude -p "You were stopped by a usage limit. Run \`git status\` and \`git log --oneline -5\`, re-read $MAILBOX/$team/status.md, then continue the loop exactly where you stopped. Uncommitted work in the worktree is your team's in-progress slice. Finish every slice, the security review and the report." \
      --resume "$sid" \
      --settings "$RUN_DIR/$team.settings.json" \
      --permission-mode dontAsk \
      --model "$SWARM_MODEL" --effort "$SWARM_EFFORT" \
      --add-dir "$MAILBOX" \
      --output-format stream-json --verbose \
      >> "$log" 2>> "$RUN_DIR/$team.stderr" || echo "exit $?" >> "$RUN_DIR/$team.stderr"
    echo "$team resumed run finished in $(( $(date +%s) - start ))s" >> "$RUN_DIR/finished.txt"
  ) &
}

for team in "${TEAMS[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$MAX_PARALLEL" ]; do sleep 10; done
  resume_team "$team"
done
wait
echo "Resumed leads finished."
"$REPO/build-swarm/status.sh" "$RUN_ID"
