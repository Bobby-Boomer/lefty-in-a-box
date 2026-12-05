# Lefty boots as a stranger, or says your files are "locked"

## The symptom

One or more of these, usually together:

- Lefty has **no name and no rules**. Ask who it is and you get a generic assistant.
- Claude Code says your `CLAUDE.md` is **missing** — but you can see the file sitting right there.
- Browser control fails with **`Unknown system error -11`**.
- Memory files read as **empty**, or a script exits `0` and writes nothing.
- **Lefty knows exactly who it is, and still cannot open the project you just asked about.** It may
  tell you those files are **locked**. They are not locked.

Nothing is deleted. Nothing is corrupted. Your files are fine.

> **That last one is the version that hides.** The agent boots perfectly, so nothing looks broken,
> and the only signal is the agent saying it cannot read something. On the machine this was found
> on, an agent reported it twice across three days, was right both times, and nothing happened for
> eighteen days. If your agent tells you a file will not open, **believe it and check the flag**.

## What is actually happening

If your install lives in **iCloud Drive** and macOS has **Optimize Mac Storage** turned on, iCloud
takes the bytes off your disk when space gets tight and leaves a stub in place. The file still shows
in Finder with its real size. It just is not there.

Trying to read a stub while iCloud is slow or unreachable fails with `EDEADLK`,
*"Resource deadlock avoided"* — which bubbles up as **error -11**.

Check it yourself:

```bash
find ~/lefty -type f -flags +dataless | wc -l     # how many are offloaded
ls -lO ~/lefty/CLAUDE.md | awk '{print $5}'       # "compressed,dataless" = offloaded
```

## The fix, in two parts

**1. Pin the small stuff.** In Finder, right-click your Lefty folder and your memory folder and choose
**Keep Downloaded**. The files that matter are tiny — identity, scripts, notes — so this costs almost
no disk. Do **not** pin a folder full of `node_modules`, media or renders: that fills the drive, which
is what triggered the offloading in the first place.

Leaving iCloud Drive entirely also works, but you lose your offsite copy of Lefty's memory. Pinning
keeps it.

**2. Run the guard, in both scopes.** Keep Downloaded is manual and per-item, so it drifts.
`bin/icloud-guard.sh` pulls back anything offloaded, **verifies it landed**, and logs what it had
to rescue. It runs in two scopes, and **you want both**:

| Scope | Covers | Speed | Where it runs |
|---|---|---|---|
| `fast` (default) | identity, tools, memory | well under a second | `SessionStart` hook |
| `full` | **adds every agent work folder** | ~25s | daily launchd job |

**Do not skip `full`.** The fast set is what keeps your agent *itself* intact, and it will report
`clean` forever while the work your agent produced is quietly unopenable — that is exactly what
happened on the machine this came from. Protecting who the agent is but not what it made is half a
fence. Schedule it with `bin/com.lefty.icloudguard.plist.template`.

`full` sweeps every folder next to your install that has a `CLAUDE.md` or `agent.md` in it, so a new
agent is covered the day you create it. It only pins files **under 5 MiB** and skips
`node_modules`, `.git`, `.venv`, caches, build output, `chrome-profile*` and `*-videos` /
`*-renders` — so your dependencies and video files stay offloadable, which is the point.

Wire the fast scope into `~/.claude/settings.json`:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          { "type": "command", "command": "bash /path/to/lefty/bin/icloud-guard.sh", "timeout": 120 }
        ]
      }
    ]
  }
}
```

Run it by hand any time:

```bash
bash bin/icloud-guard.sh        # prints what it restored; writes logs/icloud-guard.log
```

Exit `0` means everything in the critical set is on disk. Exit `1` means something could not be
restored — usually iCloud signed out or offline. Check **System Settings → Apple Account → iCloud**.

## Three traps if you do this by hand

1. **`brctl download <folder>` does nothing for the files inside it.** It only takes single files:
   ```bash
   find <dir> -type f -flags +dataless -print0 | xargs -0 -n1 brctl download
   ```
2. **The `dataless` flag can linger after `brctl download` returns.** Force a real read
   (`head -c 1 <file>`) and then check the flag again. The fact that `brctl` ran is not proof the
   file came back.
3. **iCloud downloads asynchronously, so trap 2 needs patience, not just a re-check.** Checking
   immediately after `brctl` reports almost everything as still missing, because the download has
   been *queued*, not finished. On the original machine an immediate check said 1,154 files were
   permanently lost, and minutes later every single one of them read fine. **Nothing had been lost
   at any point.** Re-check in rounds with a wait between them before you conclude anything.

> **Do not use "zero allocated blocks" as your test.** `stat -f %b` reporting `0` on a non-empty
> file looks like a perfect offload detector and over-reports badly: APFS-compressed files look
> identical by that measure and read perfectly. **`find -flags +dataless` is the real test.**

## It is not a backup, and neither is the cloud

Worth being blunt, because three different things here feel like backups and none of them are:

- **This guard is a restore path, not a copy.** It pulls files back from iCloud, which only works
  while iCloud still has them.
- **A sync is not a backup.** iCloud with Optimize Mac Storage is actively *removing* your local
  copies to save space. That is the opposite of a backup.
- **A mirror is not a backup.** On the original machine a Google Drive mirror of the same folders
  had been unrooted days earlier and had silently discarded its queue of un-uploaded files.

Run `bin/agent-backup.sh` as well — an independent, checksum-verified copy to an rclone remote.
Schedule it with `bin/com.lefty.agentbackup.plist.template`. Then check the result, because a
backup that quietly failed is worse than no backup:

```bash
grep RESULT: logs/agent-backup-REPORT.txt    # want: ALL JOBS VERIFIED BY CHECKSUM
```

## If you schedule either job on macOS, read this

Two things will make a scheduled job lie to you:

1. **launchd cannot WRITE to `~/Documents`, `~/Desktop` or `~/Downloads`** — macOS privacy
   protection — **but it can still READ them.** A job pointed at a log file in one of those folders
   does all its work and records none of it, which looks exactly like a job that never ran. Keep
   `LEFTY_LOG_DIR` out of those folders.
2. **Grant the job Full Disk Access** if the folders you are sweeping live under `~/Documents`, or
   `find` returns nothing and the guard cheerfully reports `clean`. **A blind guard is worse than
   no guard.** System Settings → Privacy & Security → Full Disk Access.

## Why it runs every session

On the machine this was found on, six agent boot files, 32 scripts and 315 notes were offloaded at
once. They were restored by hand — and **four of the boot files were offloaded again the same day**.
A one-time repair does not hold. A check that runs before every boot does.
