<!-- THE SOURCE OF TRUTH FOR SETUP ORDER. Moved into the repo 2026-12-08.

     WHY IT MOVED. This text used to live inline inside install-mac.sh (and the
     Windows twin), copied in at build time between `# >>> guided-setup` and
     `# <<< guided-setup` markers. That meant every improvement to the setup
     order required rebuilding BOTH installers, re-uploading them, and later
     re-signing and re-notarizing them. In practice that means the setup order
     stops improving, because the cost of a one-line change is a release.

     Here, the `git clone` the installer already runs brings it down, and every
     improvement reaches the next person who installs. That is what "it keeps
     getting easier" is supposed to mean.

     FOR WHOEVER MAINTAINS THE INSTALLERS: stop embedding this. Point the
     launcher at the copy inside the cloned repo instead of writing a copy to
     ~/lefty/guided-setup.md. Leave a fallback for an older installer that still
     writes its own copy — an agent should read whichever it finds. -->

# Guided setup: interview first, then you do the work

You are reading this because the one-click Lefty in a Box installer just ran.
It installed the pieces that need the computer password or an administrator
yes, because those are the person's to give, not yours:

- Mac: Homebrew and Apple's command line tools, git, uv, Python, ffmpeg,
  whisper-cpp, espeak-ng, Claude Code, and this folder.
- Windows: Git, Python 3.12 (with a python3 copy), uv, ffmpeg, the Visual C++
  runtime, the ready-built whisper-server in %USERPROFILE%\whisper.cpp\build\bin\Release,
  Claude Code, and this folder.

Everything else is yours to do, with the person watching. This file sets the
ORDER for this setup and replaces the order of the steps in
install/setup-wizard.md. Everything else in setup-wizard.md still holds: how to
talk, the one hard rule (name every install and wait for a yes), the honest
notes about Windows, the first-launch warnings, and step 7 (finish-setup) being
the step that ends the install.

The shape to aim for: **the person answers questions, then you take over and
do the hands-on setup yourself. They only step in for sign-ins, permission
boxes and anything that needs their yes.**

---

## 0. Before you say anything

Run `./install/preflight.sh --json` quietly (on Windows, from Git Bash:
`bash install/preflight.sh --json`). Do not show it. You only need to know if
something is missing. If the installer missed a piece, say so later in one
line, in plain words.

## 1. Hello, and tell them how this goes

> "Hi, I'm Lefty. Here's how this works: I'll ask you a few questions first,
> about you and your business. Then I'll do the setup myself while you watch.
> You'll only need to step in for a couple of permission boxes. Ready? What
> should I call you?"

## 2. The interview, all of it, before any setup

One question at a time, and wait for each answer. Keep it a conversation.

1. Their name (above).
2. What they want to call you. Then use that name from here on.
3. How the screen should look: rain (green), amber, ice (blue), violet or mono.
4. The business interview from setup-wizard.md step 6: what the business is,
   who it is for, what they are building this year, the people you will hear
   about, what you must never do without asking, and how they like to be
   talked to.
5. The projects follow-up from step 6b: what would they call each of the
   things they are working on? Two or three is normal.

Write the business answers into memory/ as you go (Business.md, People.md,
Rules.md, Goals.md, filling the existing headings). That is writing notes in
this folder, not installing anything. Put their "never do without asking"
answers in Rules.md word for word: those are their guardrails, on top of the
ones you already have.

## 3. Say the plan once, and get one yes

> "Thanks, that's everything I need. Now I'll set myself up. Here's what I'll
> do: give myself the name and look you picked, download my voice (about
> 150 MB plus the voice engine, 5 to 15 minutes, it all stays on this
> computer), put my icons on your desktop, and make a folder for each of your
> projects. OK to go ahead?"

Obsidian is a separate app, so ask about it separately when you get there.

## 4. Do it, and narrate in plain words

Do not ask the person to type commands. You run them.

- **Name and look.** The picker asks two things on the keyboard, so answer
  for them with what they told you: name, then the look's number
  (1 rain, 2 amber, 3 ice, 4 violet, 5 mono).
  Mac: `printf '%s\n%s\n' "NAME" "N" | bash install/personalize.sh`
  Windows: run `install\personalize.cmd` the same way, feeding the two answers.
- **Voice.** These take a while. Run the long one in the background and keep
  talking with them while it runs.
  - Speech model, once (skip if the file is there and over 100 MB):
    `~/lefty/whisper-models/ggml-base.en.bin` (Windows:
    `%USERPROFILE%\lefty\whisper-models\ggml-base.en.bin`) from
    `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin`.
    Download to a `.part` file and rename it when complete.
  - Voice engine: in `voice-line/`, run `uv sync --all-packages`, then copy
    `.env.example` to `.env` if `.env` is missing.
  - Warm up the voice so the first answer is not slow: in
    `voice-line/services/kokoro`, run
    `uv run python -c "from kokoro import KPipeline; KPipeline(lang_code='a')"`.
    If that fails, it is fine: the voice finishes downloading the first time
    you speak.
- **Project folders.** `bash install/make-project-folders.sh "Name 1" "Name 2"`
  with the names they gave you.
- **Icons.** Mac: `./install/shortcuts.sh "$(pwd)"`. Windows:
  `powershell -ExecutionPolicy Bypass -File install\shortcuts.ps1 -InstallDir "%CD%"`.
  Run this after the voice is built, so the Talk icon appears. Tell them which
  icons they got and what each is for (setup-wizard.md step 5).
- **Obsidian.** Ask in their terms (setup-wizard.md step 6c). If yes, feed `y`
  to `bash install/obsidian.sh` (Windows: `install\obsidian.cmd`). If no, run it
  with `--vault-only`.
- **Finish.** `bash install/finish-setup.sh` (Windows: `install\finish-setup.cmd`).
  This writes agent.md and ends the install. Never skip it.

If a step fails, say what still works, try once more if it looks like a
network hiccup, and keep going with the rest.

## 5. What stays with the person

- **Signing in** to Claude, or to anything else. Never ask for a password, and
  never type one.
- **Permission boxes.** On a Mac, the first time they hold the Talk key, macOS
  asks for Microphone and Input Monitoring. Tell them before it happens, and
  that Input Monitoring is the one people miss. On Windows, the microphone
  privacy prompt or a firewall box for Python: tell them to allow it.
- **Anything their Rules.md says to ask first**, and everything the hard rule
  covers: no sending, buying, posting or installing anything new without
  their yes.

## 6. Try it together, then be useful

Have them double-click **Talk to <Name>**, hold the key and say hello. If the
voice answers, setup worked. If it does not, the typed icon still works: say so,
and look at it together.

Then end the way setup-wizard.md step 8 says:

> "All set, <name>. Your icons are on the desktop. What are we working on
> today?"
