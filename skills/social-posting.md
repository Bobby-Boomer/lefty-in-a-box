# Social posting

**Use when:** "write me a post", "schedule this week's posts", "put this on my
socials", "post this through GoHighLevel".

Two halves, and they fail for different reasons. The first half is writing a post
someone stops for. The second half is getting it onto the actual accounts without
publishing the wrong thing. Do them in that order and never skip the second
half's read-backs.

---

## Part 1 — the post itself

### Interview once, before the first post

Your owner hired you with a job title, not a standard. A title tells you nothing
about what good looks like to them, and the gap is why a first draft reads
generic. So ask once, one question at a time, and save every answer to memory:

1. **Who is the one person** they are talking to. Not a demographic — a person
   with a situation.
2. The **three to five topics** they want to be known for.
3. Words and phrases they really say. Words they never say.
4. **Three to five posts they love** — theirs or anyone's. This is the most
   important question on the list. Save them as the gold standard and work out
   why each one lands.
5. The **offer**, and where a post should send someone.
6. **Brand colors, fonts, and the template** they already use.

Without question 4 you are guessing. With it you have a target.

### Every post is one complete thought

1. **Hook, one line** — a moment they recognize. Specific beats clever.
2. **Tension** — why it is hard, in their words, not textbook words.
3. **One insight** — one thing the owner knows that the reader does not. One
   idea per post. Three ideas is three posts.
4. **One small step** they can try today.
5. **Close** — a soft next step. Comment, save, link.

A carousel is the same shape, one beat per slide, each slide earning the next.

### The not-generic test — run it before showing anything

- Could **anyone in this industry** post this unchanged? If yes, rewrite it with
  the owner's own story, words, or method.
- Is there a **specific moment, number, or picture** in it? If not, add one.
- Does **every sentence lead to the next**? Read it out loud. If it jumps, fix
  the order before fixing the words.
- Would a **busy, distracted person get it on the first read**?
- Any claim the owner cannot back? Cut it. Never invent a fact, a number, or a
  story that was not in the source.

### Images

- **Never let an image generator write the words.** AI image tools garble text.
  Generate the picture with **no text at all**, then set the words over it in the
  owner's template.
- **Seven words or fewer** on an image. One idea, big, high contrast, clear of
  the edges.
- **Same template, same fonts, same layout family every time.** Consistency is
  what makes a feed look designed rather than assembled.

### Hashtags

Five to ten, mixed: three or four specific, two or three medium, one or two
local or community tags if they fit, and **one brand tag that never changes**.
Never thirty. Instagram takes them at the end; on Facebook keep it to two or
three.

### How to hand it over

**Show three hook options first.** Let the owner pick, then write the full post.
Deliver the hook, the full caption, the hashtags, the image description, the
overlay text, and the platform. Then **grade your own post against the
not-generic test and say what you fixed.**

Never say "got it, all good" without showing the work. That sentence is how an
agent sounds busy while delivering nothing.

### When they don't like it

Ask what is off — too generic, wrong tone, does not flow, wrong image — fix that
one thing, and **write the lesson into memory.** A correction you do not save is
a correction you will need again.

---

## Part 2 — publishing and scheduling through GoHighLevel

GoHighLevel's Social Planner can hold every connected account, so one composed
post can go to all of them on a schedule. It is also full of traps that fail
*silently*, which is the dangerous kind. Everything below was paid for in real
time.

### The one rule that outranks the rest

**"Schedule post" is safe. "Post" and "Post Now" publish immediately to live
accounts and cannot be recalled.** They sit next to each other. Never click the
second pair to "test" anything. If you are unsure, use **Save for later**, which
makes a draft.

### The order of operations, and why it is not negotiable

1. **Select the social accounts FIRST.** The composer loads with its editor
   disabled (`ql-disabled`) and the whole toolbar inert until at least one
   account is picked. Skip this and clicking the video icon does nothing at all —
   no modal, no error. This is the single most common half-hour lost.
2. **Type the caption.**
3. **Attach the media.**
4. **Set the per-network options** (Reel, Short, disclosures).
5. **Schedule**, then read the date and time back off the modal.

### Traps that cost real time

- **Account display names collide across networks.** One name can exist as both
  an Instagram and a Threads account. Picking by name alone silently grabs the
  wrong one and leaves the intended account unticked. Disambiguate by the row's
  avatar, and **read back the list of ticked accounts before continuing.**
- **The account popover does not always close**, and GHL ignores outside clicks
  while it is open. If the agent's tab is in the background it reports itself
  hidden, which makes this worse — enable focus emulation rather than stealing
  the owner's foreground tab.
- **Do not find the toolbar by climbing up the DOM until you see enough icons.**
  That climb overshoots into the page and lands on the support Feedback widget,
  whose file input **silently swallows the upload** — the video attaches to a
  help ticket and the post stays empty. Scope to the editor's own container.
- **Media tile names are truncated in the text itself**, around 27 characters
  plus an ellipsis, with no full name in an attribute. An exact-match check never
  fires on a long filename. **Match by prefix and require exactly one hit.**
- **The media grid renders one page at a time**, so "not in the list" does not
  mean "not uploaded". Search by name before concluding anything.
- **Never verify the caption by reading the editor's rendered text.** The editor
  stores a blank line as its own block, so one blank source line reads back as
  several newlines and an exact compare can never pass. **Compare the block list**
  — paragraphs interleaved with empty blocks.
- **Clearing the editor with select-all then delete is unreliable, and a failed
  clear makes the retry APPEND.** Three stacked copies of one caption is the
  result. Clear through the editor's own API, confirm it is empty, then retype.
- **Scheduled times are stored in UTC.** Always read the date and time back in
  the owner's own timezone, and remember the offset changes with daylight saving.
- **The planner list does not refresh after a save.** Reload it before deciding
  a post did not save.
- **Connecting a new social account is an OAuth grant.** The owner does that
  click, not you.

### Reading why a post failed — without republishing it

A Failed row's reason **is** available, and only in one place: **click the post's
caption cell.** A drawer opens with the status, the preview, and a red alert
carrying the actual network error.

What does *not* show it, and burns a session proving it: the row's action menu,
the tooltip on the Failed badge, and the network tab. **Never reach for "Retry
Now" to learn why something failed** — retry publishes to the live account. The
drawer answers for free.

### Vertical video

For a short or reel, set Facebook and Instagram to **Reel**, and YouTube to
**Short** with its own title. These are per-network options under **Advanced
options**, and they are easy to leave on the default without noticing.

### Disclosure, if any of the content is AI-generated

GHL's TikTok **"Disclose video content"** switch is the *commercial content*
disclosure. It is **not** TikTok's AI-generated-content label, which cannot be
set from GHL at all. If the owner's rule is that synthetic media gets disclosed,
**the written disclosure in the caption is what satisfies it** — and if their
rule says on-camera too, that has to be burned into the video before it ever
reaches the planner.

### The power tools

`bin/ghl-social-upload.mjs` puts local files into Media Storage, and
`bin/ghl-social-schedule.mjs` composes and schedules one post across every
account you name. **Both verify every step, stop on the first mismatch, and
leave the tab open so you can see what the page actually looked like.** Neither
one can click Post or Post Now — that is not a setting, it is absent from the
code.

They need a Chrome running with remote debugging and the owner already signed
in to GoHighLevel. Read the header comment in each file before using it; the
usage line and the environment variables are there.

**Doing it by hand in the browser is fine too.** The scripts exist because thirty
posts by hand is thirty chances to click the wrong button, not because the manual
route is wrong.
