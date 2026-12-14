#!/usr/bin/env bash
# Shows progress and cost of a build swarm run.
#   build-swarm/status.sh            # latest run
#   build-swarm/status.sh <run-id>
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
RUN_ID="${1:-$(ls -1 "$REPO/build-swarm/runs" | sort | tail -1)}"
RUN_DIR="$REPO/build-swarm/runs/$RUN_ID"
WORKTREES="$(dirname "$REPO")/$(basename "$REPO")-worktrees"

echo "Run $RUN_ID"
for log in "$RUN_DIR"/*.log.jsonl; do
  [ -e "$log" ] || continue
  team="$(basename "$log" .log.jsonl)"
  status="$(head -1 "$RUN_DIR/mailbox/$team/status.md" 2>/dev/null || echo "starting")"
  commits="$(git -C "$REPO" rev-list --count "main..build/$team" 2>/dev/null || echo 0)"
  # The final "result" event carries cost, turns and duration.
  result="$(grep '"type":"result"' "$log" | tail -1 || true)"
  if [ -n "$result" ]; then
    summary="$(node -e 'const r=JSON.parse(process.argv[1]);console.log(`finished: ${r.subtype}, ${Math.round(r.duration_ms/60000)} min, ${r.num_turns} turns, $${(r.total_cost_usd??0).toFixed(2)}`)' "$result")"
  else
    summary="running ($(wc -l < "$log" | tr -d ' ') events)"
  fi
  printf '  %-8s %-28s commits: %-3s %s\n' "$team" "$status" "$commits" "$summary"
done
[ -s "$RUN_DIR/mailbox/contract-requests.md" ] && echo && echo "Contract requests: $(grep -c '^## \[' "$RUN_DIR/mailbox/contract-requests.md" || true)"
echo "Worktrees: $WORKTREES"
