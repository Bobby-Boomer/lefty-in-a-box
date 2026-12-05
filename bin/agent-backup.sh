#!/bin/bash
# agent-backup.sh — a real, verified, off-machine backup of your agent's memory and work. macOS/Linux.
#
# THE SYMPTOM YOU WOULD NOTICE (found 2026-12-05):
# A file your agent wrote is gone, or will not open, and when you go looking for a copy there is
# nowhere to look. Not a crash, not a corruption — just no second copy of something that mattered.
#
# WHY THAT HAPPENS EVEN WHEN YOU THOUGHT YOU HAD A BACKUP:
#   A SYNC IS NOT A BACKUP. A MIRROR IS NOT A BACKUP. A RESTORE-ON-DEMAND GUARD IS NOT A BACKUP.
# On the machine this was written for, all three were in play and not one held a copy:
#   * iCloud with "Optimize Mac Storage" was OFFLOADING files to free space, not protecting them.
#   * A Google Drive MIRROR of the same folders had been unrooted days earlier and had quietly
#     discarded its queue of not-yet-uploaded files.
#   * bin/icloud-guard.sh pulls offloaded files back — which only works while the cloud still
#     has them. It is a restore path, not a copy.
# There was no Time Machine destination and no filesystem snapshots. Three safety nets, zero copies.
#
# This script makes an INDEPENDENT copy somewhere else and then PROVES it is there by checksum.
# It never deletes anything, locally or remotely.
#
# REQUIRES rclone with a configured remote:  https://rclone.org  ->  rclone config
#
# USAGE
#   bash bin/agent-backup.sh                      # uses LEFTY_BACKUP_REMOTE
#   LEFTY_BACKUP_REMOTE=gdrive:MyAgentBackup bash bin/agent-backup.sh
#   Schedule it daily with bin/com.lefty.agentbackup.plist.template

set -uo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"

# Where your agents keep their work — one folder per agent, each with its own CLAUDE.md/agent.md.
AGENTS_ROOT="${LEFTY_AGENTS_ROOT:-$(cd "$ROOT/.." && pwd)}"
MEMORY="${LEFTY_MEMORY_DIR:-$ROOT/memory}"
REMOTE="${LEFTY_BACKUP_REMOTE:-}"

# LOGS MUST NOT LIVE SOMEWHERE A SCHEDULED JOB CANNOT WRITE. On macOS, launchd is blocked from
# WRITING to ~/Documents, ~/Desktop and ~/Downloads by privacy protection (TCC) — while READING
# them still works. The first scheduled run of this script therefore copied every file correctly
# and then failed to record a single line, which looks exactly like a job that never started.
# Keep logs under ~/Library or inside the install, never under a protected folder.
LOGDIR="${LEFTY_LOG_DIR:-$ROOT/logs}"
LOG="$LOGDIR/agent-backup.log"
REPORT="$LOGDIR/agent-backup-REPORT.txt"
mkdir -p "$LOGDIR" 2>/dev/null

say() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$REPORT"; }

if ! command -v rclone >/dev/null 2>&1; then
  echo "agent-backup: rclone is not installed. See https://rclone.org — nothing was backed up." >&2
  exit 2
fi
if [ -z "$REMOTE" ]; then
  echo "agent-backup: set LEFTY_BACKUP_REMOTE to an rclone destination, e.g." >&2
  echo "  LEFTY_BACKUP_REMOTE=gdrive:MyAgentBackup" >&2
  echo "Run 'rclone listremotes' to see what you have configured. Nothing was backed up." >&2
  exit 2
fi

: >"$REPORT"
say "=== agent backup starting ==="
say "remote: $REMOTE"

# Re-derivable junk. Keep this list in step with the prune list in bin/icloud-guard.sh.
EXCLUDES=(
  --exclude "**/node_modules/**"
  --exclude "**/.git/**"
  --exclude "**/.venv/**"
  --exclude "**/venv/**"
  --exclude "**/__pycache__/**"
  --exclude "**/dist/**"
  --exclude "**/build/**"
  --exclude "**/.next/**"
  --exclude "**/.cache/**"
  --exclude "**/Caches/**"
  --exclude "**/chrome-profile*/**"
  --exclude "**/*-videos/**"
  --exclude "**/*-renders/**"
  --exclude ".DS_Store"
  # Anything this big is a render or a disc image, not work product.
  --max-size "${LEFTY_BACKUP_MAX_SIZE:-25M}"
)

# The job list: memory, the bus, tooling, identity, then every agent work folder.
jobs=()
[ -d "$MEMORY" ]            && jobs+=("$MEMORY|memory")
[ -d "$ROOT/agent-bus" ]    && jobs+=("$ROOT/agent-bus|agent-bus")
[ -d "$ROOT/bin" ]          && jobs+=("$ROOT/bin|bin")
[ -d "$ROOT/skills" ]       && jobs+=("$ROOT/skills|skills")
[ -f "$ROOT/agent.md" ]     && jobs+=("$ROOT/agent.md|agent-md")
[ -f "$ROOT/CLAUDE.md" ]    && jobs+=("$ROOT/CLAUDE.md|claude-md")
[ -f "$HOME/CLAUDE.md" ]    && jobs+=("$HOME/CLAUDE.md|home-claude-md")

# AGENT FOLDERS. Enumeration first, explicit list as the fallback.
#
# WHY THERE IS A FALLBACK — measured 2026-12-05:
# A launchd job CANNOT ENUMERATE ~/Documents. macOS privacy protection lets it stat a path handed
# to it explicitly, but a glob of ~/Documents/*/ comes back as the literal unexpanded pattern and
# `find` inside returns zero files. The first scheduled run therefore queued 4 jobs instead of 12
# and reported success. A backup that silently covers a third of what you think it does is the
# most dangerous kind of backup. So if enumeration fails, fall back to LEFTY_AGENT_DIRS
# (colon-separated, set in the plist) — and if that is missing too, SAY SO loudly.
enumerated=0
if [ -d "$AGENTS_ROOT" ]; then
  for d in "$AGENTS_ROOT"/*/; do
    [ -d "$d" ] || continue                              # unexpanded glob = enumeration denied
    [ -f "${d}CLAUDE.md" ] || [ -f "${d}agent.md" ] || continue
    enumerated=$((enumerated + 1))
    [ "$(cd "${d%/}" && pwd)" = "$ROOT" ] && continue     # this install is already queued above
    jobs+=("${d%/}|agents/$(basename "${d%/}")")
  done
fi

fails=0
if [ "$enumerated" -eq 0 ]; then
  say "NOTE: could not enumerate $AGENTS_ROOT (on macOS, launchd cannot list ~/Documents)."
  if [ -n "${LEFTY_AGENT_DIRS:-}" ]; then
    say "      using the explicit LEFTY_AGENT_DIRS list instead."
    OLDIFS="$IFS"; IFS=':'
    for d in $LEFTY_AGENT_DIRS; do
      IFS="$OLDIFS"
      [ -n "$d" ] || continue
      [ -d "$d" ] || { say "      MISSING, skipped: $d"; continue; }
      [ "$(cd "$d" && pwd)" = "$ROOT" ] || jobs+=("$d|agents/$(basename "$d")")
      IFS=':'
    done
    IFS="$OLDIFS"
    # NOTE: a STALE list is invisible here. Add a new agent to LEFTY_AGENT_DIRS the day you
    # create it, or it is simply not backed up and nothing will tell you.
  else
    say "      *** AND LEFTY_AGENT_DIRS IS NOT SET — NO agent work folders are in this backup."
    say "      *** Set LEFTY_AGENT_DIRS in the plist, or this backup covers memory only."
    fails=$((fails + 1))
  fi
fi

if [ "${#jobs[@]}" -eq 0 ]; then
  say "nothing to back up — no memory, bus, tooling or agent folders found."
  exit 0
fi
say "jobs: ${#jobs[@]}"

# COVERAGE BASELINE — the safeguard against the worst failure mode this script has.
#
# THE TRAP, measured 2026-12-05, and checksum verification does NOT catch it:
# Under launchd, rclone could see only 11 of a 413-file source, because macOS privacy protection
# blocks DIRECTORY ENUMERATION of ~/Documents. It copied those 11, and then
# `rclone check --one-way` compared those same 11 against the remote and PASSED. The run would
# have printed "ALL JOBS VERIFIED BY CHECKSUM" while backing up 3% of the data.
# Checksums cannot save you here: they faithfully verify the files you were able to see. The only
# defence is to notice that you are seeing fewer files than last time.
#
# A genuine mass deletion trips this too, which is correct — a sudden 80% drop in a backup source
# deserves a human look either way.
STATE="$LOGDIR/agent-backup-coverage.tsv"
touch "$STATE" 2>/dev/null
NEW_STATE="$(mktemp -t agentbackup 2>/dev/null)" || NEW_STATE="$LOGDIR/.coverage.new"
: >"$NEW_STATE"

for job in "${jobs[@]}"; do
  SRC="${job%%|*}"
  DST="${job##*|}"
  say "--- $DST  <-  $SRC"

  if [ -d "$SRC" ]; then
    seen=$(find "$SRC" -type f 2>/dev/null | wc -l | tr -d ' ')
    prev=$(awk -F'\t' -v k="$DST" '$1==k {print $2}' "$STATE" 2>/dev/null | tail -1)
    printf '%s\t%s\n' "$DST" "$seen" >>"$NEW_STATE"
    say "    sees $seen files${prev:+ (last run: $prev)}"

    if [ "$seen" -eq 0 ]; then
      say "    *** BLIND — the directory exists but enumerates to ZERO files. This is not a backup."
      say "    *** On macOS that means no Full Disk Access for this job. Skipped, NOT verified."
      fails=$((fails + 1))
      continue
    fi
    if [ -n "$prev" ] && [ "$prev" -gt 20 ] && [ "$((seen * 5))" -lt "$((prev * 4))" ]; then
      say "    *** COVERAGE COLLAPSE — $seen files now vs $prev last run (>20% drop)."
      say "    *** Visibility restricted, or a lot was deleted. Skipped, NOT verified."
      fails=$((fails + 1))
      continue
    fi
  fi

  if [ -f "$SRC" ]; then
    rclone copy "$SRC" "$REMOTE/$DST" --checksum --retries 5 \
      --log-file "$LOG" --log-level INFO >/dev/null 2>&1
    cp_rc=$?
    rclone check "$SRC" "$REMOTE/$DST" --checksum >/dev/null 2>&1
    ck_rc=$?
  else
    rclone copy "$SRC" "$REMOTE/$DST" --checksum --transfers 4 --retries 5 \
      --low-level-retries 20 "${EXCLUDES[@]}" \
      --log-file "$LOG" --log-level INFO >/dev/null 2>&1
    cp_rc=$?
    # --one-way: we assert everything local is up there. Extra files on the remote are older
    # backups of things since deleted and must NOT count as a failure.
    rclone check "$SRC" "$REMOTE/$DST" --checksum --one-way "${EXCLUDES[@]}" >/dev/null 2>&1
    ck_rc=$?
  fi

  # VERIFY AT THE BYTES, NOT AT THE EXIT CODE. rclone can exit 0 having skipped files, and
  # "it finished" is not "it is all there".
  if [ "$cp_rc" -eq 0 ] && [ "$ck_rc" -eq 0 ]; then
    say "    VERIFIED (copy rc=0, checksum check rc=0)"
  else
    say "    *** NOT VERIFIED — copy rc=$cp_rc check rc=$ck_rc"
    fails=$((fails + 1))
  fi
done

# Only promote the new counts to the baseline when nothing was skipped, so a blind run cannot
# quietly lower the bar it will be judged against next time.
if [ "$fails" -eq 0 ]; then
  mv -f "$NEW_STATE" "$STATE" 2>/dev/null && say "coverage baseline updated."
else
  rm -f "$NEW_STATE" 2>/dev/null
  say "coverage baseline NOT updated — a blind run must not become the new normal."
fi

say "remote now holds: $(rclone size "$REMOTE" 2>/dev/null | grep -v NOTICE | tr '\n' ' ')"

if [ "$fails" -eq 0 ]; then
  say "RESULT: ALL ${#jobs[@]} JOBS VERIFIED BY CHECKSUM."
  exit 0
fi

# A backup that quietly failed is worse than no backup: it buys false confidence.
say "RESULT: $fails of ${#jobs[@]} jobs NOT VERIFIED. Escalating."
BUS="$ROOT/bin/bus.sh"
if [ -x "$BUS" ]; then
  # LEFTY_OWNER_INBOX is your own inbox name in agent-bus/agents.md — the human's row.
  BUS_AGENT="${BUS_AGENT:-lefty}" "$BUS" send "${LEFTY_OWNER_INBOX:-owner}" \
    "Agent backup: $fails job(s) NOT VERIFIED — the off-machine copy is incomplete" \
    "$(cat "$REPORT")" >/dev/null 2>&1
fi
exit 1
