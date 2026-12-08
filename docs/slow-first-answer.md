# "It takes forever before it says anything"

**The symptom.** You ask your agent something simple. It sits there thinking for
a long time before the first word comes out. It gets worse the longer you have
been using it, and it is worst on short questions, which feels backwards.

**It is not the model and it is not your machine.** It is reading your memory.

## What is actually happening

Your agent is told to read `memory/` before it answers anything, and that rule
is correct. It is the difference between a colleague who remembers and a chat
box. But those notes grow every single day, and nothing was ever trimming the
amount it read up front.

This was measured on a real install, not guessed at. By the time it was caught,
the startup read had reached about **29,500 words** across the memory files and
the last two daily notes. The agent was reading all of that before saying a
word, and on most questions it used almost none of it.

So the delay was not the agent being slow. It was the agent being thorough about
the wrong things.

## The fix: `memory/Now.md`

One short file, read first, that holds only what is live:

- what is on your plate and nobody else's
- what has a deadline, with the date in the line
- what is designed and stopped on a decision only you can give
- the one thread that matters most this week

The agent reads that, answers, and then opens the long notes **only for the one
thing it is actually working on.** Same memory, a fraction of the reading.

On the install it came from, that took the startup read from about 29,500 words
to about 360.

## Three rules, or it rots

**1. Hard cap, 400 words.** Over the cap, something comes off. A long `Now.md`
is a broken `Now.md`, because the entire point is that it is cheap to read.

**2. It is a pointer, never a source.** It tells the agent *that* something is
live. It does not carry enough to act on. The agent must open the real note
before doing anything. Skip that and you get confident action on a stale line,
which is worse than being slow.

**3. It updates in the same breath as the detail.** When the agent changes a
note, it fixes the `Now.md` line in the same pass. **A hot sheet that drifts is
worse than no hot sheet**, because it still looks current.

Done things leave. `Now.md` is not a log. `memory/daily/` is the log.

## If it is still slow

Then it is not this. Check in order:

1. **Is `Now.md` actually short?** `wc -w memory/Now.md`. If it has crept past
   400, the fix has quietly undone itself.
2. **Is the agent still reading everything anyway?** Ask it what it read before
   it answered. If it lists every memory file on a simple question, the boot
   file did not take — check `agent.md` at the repo root, which is **your** copy
   and does not change when you `git pull`.
3. **Are the daily notes enormous?** They are append-only by design. If one day
   has run to thousands of words, that is a sign the agent is writing the same
   finding into several files at once. One detail note plus a `Now` line is the
   target; the daily note gets written once, at the end.
