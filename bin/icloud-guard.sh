#!/bin/bash
# icloud-guard.sh — put iCloud-offloaded files back on disk before the agent boots. macOS only.
#
# THE SYMPTOM YOU WOULD NOTICE (found 2026-11-17):
# Lefty boots with no name, no rules and no memory of your system — a blank assistant. Claude Code
# reports CLAUDE.md as MISSING. Browser control dies with "Unknown system error -11". Memory files
# read as empty. Nothing was deleted and nothing is corrupted: if your install lives in iCloud Drive
# and macOS has "Optimize Mac Storage" on, iCloud pulled the bytes off your disk when space got tight
# and left a stub behind. Reading a stub with iCloud unreachable fails with EDEADLK,
# "Resource deadlock avoided", which surfaces as error -11.
#
# It came back the SAME DAY it was first repaired by hand, which is why this runs every session
# instead of once.
#
# THE SECOND SYMPTOM, found 2026-12-05 — WHY THIS NOW COVERS YOUR WORK, NOT JUST YOUR AGENT:
# Your agent boots fine, knows exactly who it is, and then cannot open the project you asked it
# about. It may tell you the files are "locked". An agent reported this twice over three days, was
# right both times, and nothing happened — because this guard protected identity, tooling and
# memory, and the agent's actual WORK PRODUCT sat outside the fence. The memory survived perfectly
# and a brand spec did not. Protecting who an agent is but not what it made is half a fence.
# Now: every agent work folder is swept too, bounded by size so renders stay offloadable.
#
# THREE TRAPS, all learned the hard way:
#   1. `brctl download <folder>` does NOT download the files inside it. Per file only.
#   2. The `dataless` flag can linger after `brctl download` returns. Force a real read, then check
#      the flag a SECOND time. Proving brctl ran is not proving the file is on disk.
#   3. iCloud materialises files ASYNCHRONOUSLY, so trap 2 needs PATIENCE, not just a re-check.
#      On 2026-12-05 an immediate re-check reported 1,154 files as permanently lost. Minutes later
#      every one of them read fine. Nothing had been lost at any point. This script now re-checks
#      in rounds with a wait between them, and only the scheduled full run may declare a loss.
#      A guard that cries data loss wrongly is worse than no guard: it burns the trust that makes
#      anyone act when it is finally right.
#
# WIRE IT UP as a SessionStart hook in ~/.claude/settings.json:
#   "hooks": { "SessionStart": [ { "hooks": [
#       { "type": "command", "command": "bash /path/to/bin/icloud-guard.sh", "timeout": 120 } ] } ] }
# ...and schedule the deeper sweep daily with bin/com.lefty.icloudguard.plist.template.

set -uo pipefail

# -flags is BSD find. Nothing to do anywhere else.
[ "$(uname -s)" = "Darwin" ] || exit 0
command -v brctl >/dev/null 2>&1 || exit 0

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"

LOG="${LEFTY_LOG_DIR:-$ROOT/logs}/icloud-guard.log"
mkdir -p "$(dirname "$LOG")" 2>/dev/null

# SCOPE. 'fast' is identity + tools + memory (well under a second). 'full' also sweeps every
# agent work folder. 'auto' — the default — is fast, but promotes itself to full once per day.
#
# WHY 'auto' EXISTS INSTEAD OF A SCHEDULED JOB — measured 2026-12-05, and this is the whole design:
# A launchd job CANNOT ENUMERATE ~/Documents. macOS privacy protection lets it stat a path it is
# handed explicitly, but a glob of ~/Documents/*/ comes back as the LITERAL UNEXPANDED PATTERN and
# `find` inside those folders returns ZERO files. So the scheduled deep sweep found nothing at all
# and logged "clean" — a guard that is blind and cheerful, which is strictly worse than no guard.
# The SessionStart hook runs inside Claude Code, which DOES have Documents access. So the deep
# sweep belongs there, paid once a day rather than every session, and needs no permission grants.
SCOPE="${LEFTY_GUARD_SCOPE:-auto}"

STAMP_DIR="$(dirname "$LOG")"
FULL_STAMP="$STAMP_DIR/.icloud-guard-last-full"
if [ "$SCOPE" = "auto" ]; then
  if [ "$(cat "$FULL_STAMP" 2>/dev/null)" = "$(date '+%Y-%m-%d')" ]; then
    SCOPE="fast"
  else
    SCOPE="full"
    date '+%Y-%m-%d' >"$FULL_STAMP" 2>/dev/null
  fi
fi

# Where your agents keep their work. One folder per agent, each with its own CLAUDE.md.
# Defaults to the parent of this install, which is where a second agent normally lands.
AGENTS_ROOT="${LEFTY_AGENTS_ROOT:-$(cd "$ROOT/.." && pwd)}"

# Anything bigger than this stays offloadable. Specs, copy, notes and web assets are all far
# under it; video renders, disc images and model weights are all far over.
MAX_PIN_BYTES="${LEFTY_GUARD_MAX_PIN_BYTES:-5242880}"   # 5 MiB

# The critical set: identity, tooling, memory. Single files first.
# NOTE: macOS ships bash 3.2, where "${ARR[@]}" on an empty array trips set -u.
# ${ARR[@]+"${ARR[@]}"} is the form that survives it.
files=()
[ -f "$HOME/CLAUDE.md" ] && files+=("$HOME/CLAUDE.md")
[ -f "$ROOT/CLAUDE.md" ] && files+=("$ROOT/CLAUDE.md")
[ -f "$ROOT/agent.md" ] && files+=("$ROOT/agent.md")

# KEEP THIS LIST NARROW. Point it at identity, tools and memory — never a whole working folder.
# On the machine this was written for, the working folder held ~126,000 files that are SUPPOSED to
# stay offloadable (node_modules, media, renders). Pinning those would fill the disk, which is the
# very thing that caused the offloading.
dirs=()
[ -d "${LEFTY_MEMORY_DIR:-$ROOT/memory}" ] && dirs+=("${LEFTY_MEMORY_DIR:-$ROOT/memory}")
for sub in bin skills install voice-line/prompts; do
  [ -d "$ROOT/$sub" ] && dirs+=("$ROOT/$sub")
done

# In 'full' scope, add every agent work folder. An agent folder is one with a CLAUDE.md in it,
# which is already how this kit decides an agent exists — so a new agent is covered the day it is
# created and nobody has to remember to edit this file.
work_dirs=()
if [ "$SCOPE" = "full" ] && [ -d "$AGENTS_ROOT" ]; then
  for d in "$AGENTS_ROOT"/*/; do
    [ -d "$d" ] || continue      # unexpanded glob = enumeration denied; see the canary below
    [ -f "${d}CLAUDE.md" ] || [ -f "${d}agent.md" ] || continue
    work_dirs+=("${d%/}")
  done

  # BLINDNESS CANARY. In full scope, finding no agent folders at all almost always means we are
  # being denied directory enumeration, not that the machine is empty. Reporting "clean" from
  # here is the single worst thing this script could do, so it refuses to and exits non-zero.
  if [ "${#work_dirs[@]}" -eq 0 ]; then
    echo "$(date '+%Y-%m-%d %H:%M:%S')  [full] CANNOT SEE $AGENTS_ROOT — no agent folders found." >>"$LOG"
    echo "icloud-guard: BLIND — could not enumerate $AGENTS_ROOT, so this sweep proves nothing." >&2
    echo "  Running from launchd? launchd cannot list ~/Documents. Use the SessionStart hook" >&2
    echo "  (LEFTY_GUARD_SCOPE=auto), or grant the job Full Disk Access." >&2
    echo "  Agent folders somewhere else? Set LEFTY_AGENTS_ROOT." >&2
    exit 1
  fi
fi

# Paths inside a work folder that stay offloadable. Dependencies, caches and build output are all
# re-derivable; pinning them fills the disk, which is the very thing that causes the offloading.
prune_names=(node_modules .git .venv venv __pycache__ dist build Caches .next .cache)
prune_globs=('chrome-profile*' '*-videos' '*-renders')

offloaded=()
deduped=()
for f in ${files[@]+"${files[@]}"}; do
  if [ -n "$(find "$f" -maxdepth 0 -flags +dataless 2>/dev/null)" ]; then
    offloaded+=("$f")
  fi
done
for d in ${dirs[@]+"${dirs[@]}"}; do
  while IFS= read -r -d '' f; do
    offloaded+=("$f")
  done < <(find "$d" -type f -flags +dataless -print0 2>/dev/null)
done

if [ "${#work_dirs[@]}" -gt 0 ]; then
  prune_expr=()
  for n in "${prune_names[@]}"; do prune_expr+=(-name "$n" -o); done
  for g in "${prune_globs[@]}"; do prune_expr+=(-name "$g" -o); done
  unset 'prune_expr[${#prune_expr[@]}-1]'   # drop the trailing -o
  for d in ${work_dirs[@]+"${work_dirs[@]}"}; do
    while IFS= read -r -d '' f; do
      offloaded+=("$f")
    done < <(find "$d" \( -type d \( "${prune_expr[@]}" \) -prune \) -o \
                        -type f -flags +dataless -size -"${MAX_PIN_BYTES}"c -print0 2>/dev/null)
  done
fi

# The critical set and the work folders can overlap, so de-dupe before acting.
if [ "${#offloaded[@]}" -gt 0 ]; then
  while IFS= read -r -d '' f; do deduped+=("$f"); done < <(printf '%s\0' "${offloaded[@]}" | sort -zu)
  offloaded=("${deduped[@]}")
fi

count=${#offloaded[@]}
stamp="$(date '+%Y-%m-%d %H:%M:%S')"

if [ "$count" -eq 0 ]; then
  echo "$stamp  [$SCOPE] clean — nothing offloaded in the critical set" >>"$LOG"
  exit 0
fi

# Request each file, then force a real read. brctl alone can leave the flag set.
for f in ${offloaded[@]+"${offloaded[@]}"}; do
  brctl download "$f" >/dev/null 2>&1
done
for f in ${offloaded[@]+"${offloaded[@]}"}; do
  head -c 1 "$f" >/dev/null 2>&1
done

# Verify, WITH PATIENCE — see trap 3 at the top. A second dataless check is the only thing that
# proves it came back, but iCloud downloads asynchronously, so one immediate check proves nothing.
# The session hook has an agent waiting on it, so 'fast' checks briefly; the daily 'full' run is
# the one with the time to be patient and the standing to call a file lost.
if [ "$SCOPE" = "full" ]; then
  VERIFY_ROUNDS="${LEFTY_GUARD_VERIFY_ROUNDS:-6}"
  VERIFY_WAIT="${LEFTY_GUARD_VERIFY_WAIT:-10}"
else
  VERIFY_ROUNDS="${LEFTY_GUARD_VERIFY_ROUNDS:-2}"
  VERIFY_WAIT="${LEFTY_GUARD_VERIFY_WAIT:-5}"
fi

pending=(${offloaded[@]+"${offloaded[@]}"})
round=0
while [ "${#pending[@]}" -gt 0 ] && [ "$round" -lt "$VERIFY_ROUNDS" ]; do
  round=$((round + 1))
  sleep "$VERIFY_WAIT"
  remaining=()
  for f in ${pending[@]+"${pending[@]}"}; do
    head -c 1 "$f" >/dev/null 2>&1    # keeps the download prioritised while we wait
    if [ -n "$(find "$f" -maxdepth 0 -flags +dataless 2>/dev/null)" ]; then
      remaining+=("$f")
    fi
  done
  pending=(${remaining[@]+"${remaining[@]}"})
  echo "$stamp  [$SCOPE] verify round $round: ${#pending[@]} still waiting" >>"$LOG"
done

still=${#pending[@]}
for f in ${pending[@]+"${pending[@]}"}; do
  echo "$stamp  STILL OFFLOADED: $f" >>"$LOG"
done

restored=$((count - still))
echo "$stamp  [$SCOPE] found $count offloaded, restored $restored, failed $still" >>"$LOG"
# Name them. Without this the log gives you a count and nothing you can act on.
for f in ${offloaded[@]+"${offloaded[@]}"}; do
  echo "$stamp    + $f" >>"$LOG"
done

if [ "$still" -gt 0 ]; then
  echo "iCloud guard: restored $restored files, $still STILL OFFLOADED — see $LOG" >&2
  echo "iCloud may be signed out or offline. Check System Settings > Apple Account > iCloud." >&2
  # Tell someone. A file that will not come back is data loss, not a log line — and a log nobody
  # reads is how an agent's two correct reports went unanswered for three days.
  # Only the patient 'full' run may raise this, and only once a day, so a permanent loss cannot
  # spam the inbox on every session start.
  BUS="$ROOT/bin/bus.sh"
  STAMP_FILE="$(dirname "$LOG")/.icloud-guard-last-escalation"
  today="$(date '+%Y-%m-%d')"
  if [ "$SCOPE" = "full" ] && [ -x "$BUS" ] \
     && { [ ! -f "$STAMP_FILE" ] || [ "$(cat "$STAMP_FILE" 2>/dev/null)" != "$today" ]; }; then
    # LEFTY_OWNER_INBOX is your own inbox name in agent-bus/agents.md — the human's row.
    BUS_AGENT="${BUS_AGENT:-lefty}" "$BUS" send "${LEFTY_OWNER_INBOX:-owner}" \
      "iCloud guard: $still file(s) offloaded and not coming back" \
      "$still file(s) are still offloaded after $VERIFY_ROUNDS patient retries.
iCloud is most likely signed out or offline: System Settings > Apple Account > iCloud.
Do NOT let anything blind-write over these files — that would clobber a later recovery.

$(grep 'STILL OFFLOADED' "$LOG" | tail -40)" >/dev/null 2>&1
    echo "$today" >"$STAMP_FILE" 2>/dev/null
  fi
  exit 1
fi

echo "iCloud guard: restored $restored offloaded files ($SCOPE scope)." >&2
exit 0
