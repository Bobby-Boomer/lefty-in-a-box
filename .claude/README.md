# Why this folder exists

`settings.json` stops Claude Code asking **"Do you want to proceed?"** roughly a
dozen times in the middle of setup.

## The symptom it fixes

You run the installer, your agent opens, and then it starts asking permission
before every single step: renaming itself, downloading the voice, making the
desktop icons, creating your folders, finishing up. To somebody who has never
seen Claude Code, a wall of permission boxes does not read as "being careful."
It reads as **something is going wrong**, right at the moment you are deciding
whether to trust this thing.

It also breaks the promise the install guide makes, which is that you only step
in for sign-ins.

## What is actually allowed

**Only the setup scripts, by name, and nothing else.** Read, Glob and Grep, plus
each setup script spelled out one at a time. Not `Bash`. Not a wildcard.

That matters, and it is deliberate. A blanket "allow Bash" would silence the
prompts by handing the agent the whole machine, which is the opposite of the
promise this kit makes. **Anything outside this list still stops and asks you**,
exactly as before. The deny list on top of it refuses `sudo`, disk formatting
and recursive deletes outright, so no future edit to the allow list can
accidentally reach them.

**You still give the one yes** in step 3 of the install guide, when you trust the
folder. That is the real decision. This file just stops the agent asking twelve
more times for things you already said yes to.

## Changing it

It is yours once you have installed. Add a line if you find yourself approving
the same safe command over and over.

**Be specific when you do.** `Bash(bash install/personalize.sh:*)` allows one
script. `Bash(bash:*)` allows everything, and you will not get the prompt that
would have told you something was wrong.
