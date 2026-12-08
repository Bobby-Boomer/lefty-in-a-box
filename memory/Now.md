# Now

**The hot sheet. Your agent reads this first, every conversation, before anything else.**

Everything else in `memory/` is the full picture and stays the source of truth. This file is the
thirty-second version: what is on your plate right now, what has a deadline, what is waiting on a
decision only you can make.

> **Why this file exists.** Without it, an agent reads every memory file front to back before it says
> a word to you. That is correct and it is also slow, and it gets slower every week as the notes grow.
> On the install this came from, the startup read had reached about **29,500 words** before the agent
> answered anything. This file replaced it with about **360**. The long notes still get read, just
> only when they are actually needed.

## The rules that keep it working

**1. Hard cap: 400 words.** Over the cap, something comes off. A long Now is a broken Now, because the
whole point is that it is cheap to read.

**2. It is a pointer, never a source.** Never act on a line in here without opening the real note
behind it first. This file tells you *that* something is live. It does not tell you enough to do it.

**3. It updates in the same breath as the detail.** When your agent changes a note, it fixes the Now
line in the same pass. A hot sheet that drifts is worse than no hot sheet, because it looks current.

**4. Done things leave.** This is not a log. The daily notes in `memory/daily/` are the log.

---

## On my plate only

*Things nobody else can do for you. Signing in somewhere, a decision, a payment, a call to make.*

- (nothing yet)

## Live, with a clock

*Work in motion that has a date attached. Put the date in the line.*

- (nothing yet)

## Waiting on a decision

*Work that is designed and ready but stopped on an answer only you can give. Say what the answer is.*

- (nothing yet)

## The hot thread

*The one thing that matters most this week. Usually just one or two lines.*

- (nothing yet)
