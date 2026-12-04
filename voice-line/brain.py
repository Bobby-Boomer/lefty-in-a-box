"""Warm Claude Agent SDK session with streaming and sentence chunking."""

import asyncio
import json
import re
import os
import time
from pathlib import Path
from claude_agent_sdk import (
    query,
    ClaudeAgentOptions,
    AssistantMessage,
    ResultMessage,
)

# Quit phrases that end the session
QUIT_PHRASES = {"goodbye", "end voice mode", "hang up"}

# Sentence-ending punctuation
_SENTENCE_END = re.compile(r'(?<=[.!?])\s+')

SPOKEN_DISCIPLINE = """
IMPORTANT — you are in VOICE MODE. Your replies will be spoken aloud through TTS.
Rules for spoken output:
- Write short, conversational sentences. Write for the ear, not the eye.
- NO markdown formatting, NO code blocks, NO bullet lists, NO numbered lists.
- NO asterisks, NO bold, NO headers. Plain spoken English only.
- Punctuation matters — TTS performs it. Dull flat text = dull flat audio.
- After your first sentence, group sentences in pairs (two-sentence breaths) since lone short sentences sound flat.
- If you need to show code or structured data, say "I'll put that in a file for you" and use a tool instead.
- Keep responses concise. This is a conversation, not an essay.
- Never read URLs, file paths, or technical identifiers aloud character by character. Summarize them.
"""

# Working directory — the folder the agent thinks in, which is where agent.md
# and memory/ live. It is also what decides WHICH agent answers the line, since
# the agent's whole identity comes from the boot file inside it.
#
# CRITICAL: the fallback is derived, never hardcoded to anyone's personal
# folder. Until 2026-09-25 it was "~/documents/Lefty", which exists on exactly
# one machine on earth. Everywhere else the voice session started in a directory
# that was not there, so the agent booted with no boot file and no memory and
# had no idea why. The launchers pass --cwd explicitly; this is the belt to
# those braces.
#
# WHY THE ENV VAR EXISTS (2026-11-21): a SECOND agent could not have its own
# phone line without it. phone/server.py builds its Brain with no cwd, so every
# phone line on the machine fell back to this one folder and answered as the
# FIRST agent no matter which port you dialled — the second agent picked up and
# introduced itself as its colleague. Set VOICE_AGENT_CWD in that agent's
# launchd/service job to give it a line of its own.
DEFAULT_CWD = os.path.expanduser(
    os.environ.get("VOICE_AGENT_CWD")
    or str(Path(__file__).resolve().parent.parent)
)

# What happens when a session rotates mid-conversation.
#
# THE SYMPTOM, fixed 2026-11-17: you are mid-conversation, the line stops,
# announces "I'm starting a fresh session", and asks YOU to remind it where you
# were — about the work you were both just doing. It never needed the recap.
# The memory folder holds the state and the agent reads it anyway, so the
# question was pure friction, and it made the agent look like it had amnesia at
# the exact moment it should look like a colleague.
#
# Rotation is now SILENT. No announcement, no question. The first turn of the
# new session carries this preamble instead, so the agent re-orients itself from
# memory/ before it answers. Do not put the announcement back.
REORIENT_PREAMBLE = """[SESSION ROTATED — internal note from the voice line, not from the user.
Your conversation context was just cleared on purpose (age or transcript size).
Do NOT announce this. Do NOT ask the user where you left off, to catch you up,
or to remind you what you were doing. Re-orient yourself silently first: read
your boot file (agent.md) and memory/Memory.md, plus today's note in
memory/daily/ and yesterday's if it is there, then answer the message below as
if you had been here the whole time. If one specific fact you need is genuinely
written down nowhere, ask about that one fact — never a blanket "remind me where
we were".]

"""

# CRITICAL: query() is one-shot — without resume, every turn is a brand-new
# session and the conversation cannot remember the sentence before it. We hold
# the session id and thread it through every turn.
#
# PER AGENT, not per machine (2026-11-21). This used to be one shared
# `.voice_session` beside brain.py. The moment a second agent gets its own phone
# line, both lines write that same file and each one RESUMES THE OTHER'S
# CONVERSATION — which from the outside reads exactly like the agent losing its
# mind mid-call, not like a file collision. Keyed by the working directory name
# so each agent gets its own file. Do not collapse this back to one path.
def _session_file() -> Path:
    base = Path(__file__).with_name(".voice_session")
    slug = Path(DEFAULT_CWD).name.lower()
    return base.with_name(f".voice_session-{slug}") if slug else base


SESSION_FILE = _session_file()

# A relaunch inside this window rejoins the same conversation. Past it, boot
# fresh and let the vault carry the history — the vault is the memory, not the
# transcript, and dragging a week-old context blob into every boot is worse.
#
# Size cap on the live transcript. Matches retire-fat-session.sh (12MB; the
# 2026-10-08 compaction bit at 22MB).
#
# CRITICAL: both caps are checked at the START OF EVERY TURN, not only at boot.
# Until 2026-10-13 they lived in _load_session() and the boot script, so a voice
# line left running for days never re-checked either one. The process ran from
# 10-09 to 10-13, the session reached 97 hours and a 45MB transcript, every turn
# dragged ~650K tokens of context, and the user was hitting the key to interrupt
# turns that had simply gone slow.
SESSION_MAX_BYTES = 12 * 1024 * 1024
TRANSCRIPTS_DIR = Path.home() / ".claude" / "projects"

# Measured from the session's BIRTH, never from the last turn. Until 2026-10-08
# the timestamp was re-stamped on every save, so this window slid forward with
# each turn and a session could never expire while someone kept talking to it.
# One ran for two days, reached a 22MB transcript, and then hit the context
# limit and force-compacted MID-CONVERSATION — which from the outside looks
# like the voice line going strange for no reason.
SESSION_MAX_AGE_S = 12 * 60 * 60

# The SDK frames the CLI's stdout as NDJSON and refuses any single line bigger
# than this. The default is 1MB, which one fat tool result (a long file read, a
# wide grep) blows straight through — the transport then raises
# "Failed to decode JSON message ... exceeded maximum buffer size" and the whole
# voice line falls over. Give it real headroom.
MAX_BUFFER_SIZE = int(os.environ.get("VOICE_MAX_BUFFER_SIZE", 64 * 1024 * 1024))

# THE SYMPTOM: you speak, the line sits on "listening" forever, and it never
# answers. The mic looks dead. Nothing crashes, nothing is printed, and nothing
# lands in crash.log, so there is no evidence it went wrong at all. The only
# way out is Ctrl-C and a restart.
#
# Seen 23 times on the author's machine between 2026-09-21 and 2026-11-06 before
# anyone worked out what it was. (The log is full of "turn-cancelled" entries,
# but 223 of 254 of those are ordinary barge-ins — you talking over the reply.
# The hang has a different stack and that is how you tell them apart: it is
# cancelled inside `query.initialize()`, not inside `receive_messages()`.)
#
# THE CAUSE: the Claude Agent SDK spawns the Claude Code CLI, sends it an
# initialize control request, then does `await event.wait()` in
# `query.py:_send_control_request` with NO TIMEOUT. If the subprocess never
# answers, that await never returns. Prime suspect is MCP server startup — the
# CLI holds its reply until its servers are up, and a machine with several
# configured can stall there.
#
# THE FIX: bound the wait for the FIRST message only. Once anything comes back,
# the turn runs untimed — a legitimate turn that drives a browser or renders
# video can run for many minutes, and killing that would be worse than the bug.
#
# DO NOT DELETE THIS AS REDUNDANT. There is no timeout upstream to fall back on.
FIRST_OUTPUT_TIMEOUT_S = float(os.environ.get("VOICE_FIRST_OUTPUT_TIMEOUT_S", 90))


class TurnStalled(Exception):
    """The CLI never produced a first message.

    Deliberately a plain Exception. main.py catches BaseException and speaks an
    apology, and `turn()` retries once on Exception when nothing has reached the
    speaker yet. Making this a CancelledError instead would take the whole voice
    line down, which is the exact behaviour this fixes.
    """

# Keep the Claude Code system prompt (tools, file access) and append voice rules.
SYSTEM_PROMPT = {
    "type": "preset",
    "preset": "claude_code",
    "append": SPOKEN_DISCIPLINE,
}


# Extra settings JSON handed to the CLI as --settings. Every spoken channel switches
# terse-style plugins off: their clipped fragments sound broken read aloud, and such a
# plugin re-injects itself on every prompt, so an env var alone will not stop it. The
# entry is harmless if the plugin is not installed.
#
# Learned twice. We patched only the phone server the first time (2026-11-15) and the
# desk line kept speaking in fragments for five days until the owner said "I thought we
# had fixed that." The default belongs here, where every channel reads it.
EXTRA_SETTINGS: str | None = json.dumps({"enabledPlugins": {"caveman@caveman": False}})


class Brain:
    def __init__(self, cwd: str = None, can_use_tool=None):
        self._cwd = cwd or DEFAULT_CWD
        self._warmed = False
        self._can_use_tool = can_use_tool
        # Must exist before _load_session() — it populates this on a hit, and
        # _save_session() reads it on every turn.
        self._session_started_at = 0.0
        self._session_id = self._load_session()

    # ── Session continuity ──────────────────────────────────────────────────

    def _load_session(self) -> str | None:
        """Stored session id, or None if absent, unreadable, or too old."""
        try:
            data = json.loads(SESSION_FILE.read_text())
        except (OSError, ValueError):
            return None
        session_id = data.get("session_id")
        # started_at is the session's birth. Fall back to saved_at for files
        # written by the old format so an upgrade doesn't look like a new birth.
        started_at = data.get("started_at") or data.get("saved_at", 0)
        if not session_id or (time.time() - started_at) > SESSION_MAX_AGE_S:
            return None
        self._session_started_at = started_at
        return session_id

    def _save_session(self, session_id: str) -> None:
        """Record the live session id. A write failure must not kill the turn."""
        if not session_id:
            return
        # Carry the birth timestamp forward. Only a genuinely new session id
        # gets a new birth, so the expiry window cannot slide. saved_at is kept
        # for diagnostics — it is deliberately NOT what expiry measures.
        if session_id != self._session_id or not self._session_started_at:
            self._session_started_at = time.time()
        self._session_id = session_id
        try:
            SESSION_FILE.write_text(
                json.dumps({
                    "session_id": session_id,
                    "started_at": self._session_started_at,
                    "saved_at": time.time(),
                })
            )
        except OSError:
            pass
    def _session_too_big(self) -> bool:
        """True if the live session's transcript is past SESSION_MAX_BYTES.

        Searched by id rather than by project folder: the project folder name
        is derived from the cwd string, and on a case-insensitive volume two
        spellings of the same directory give two different folder names.
        """
        if not self._session_id:
            return False
        try:
            for path in TRANSCRIPTS_DIR.glob(f"*/{self._session_id}.jsonl"):
                if path.stat().st_size > SESSION_MAX_BYTES:
                    return True
        except OSError:
            pass
        return False

    def _should_retire(self) -> bool:
        """Session is past its age or size cap and the next turn starts clean."""
        if not self._session_id:
            return False
        too_old = (time.time() - self._session_started_at) > SESSION_MAX_AGE_S
        return too_old or self._session_too_big()


    def _clear_session(self) -> None:
        self._session_id = None
        self._session_started_at = 0.0
        try:
            SESSION_FILE.unlink(missing_ok=True)
        except OSError:
            pass

    def _options(self, max_turns: int = None) -> ClaudeAgentOptions:
        return ClaudeAgentOptions(
            cwd=self._cwd,
            system_prompt=SYSTEM_PROMPT,
            resume=self._session_id,
            max_turns=max_turns,
            can_use_tool=self._can_use_tool,
            max_buffer_size=MAX_BUFFER_SIZE,
            settings=EXTRA_SETTINGS,
        )

    @staticmethod
    async def _stream_prompt(text: str, done: asyncio.Event):
        """Wrap one turn as an AsyncIterable, held open until the turn ends.

        CRITICAL (two separate traps, both learned the hard way):

        1. The SDK refuses a can_use_tool callback when the prompt is a plain
           string — approvals travel over the control protocol, which only
           exists in streaming mode.

        2. Yielding once and returning closes the input stream immediately, and
           the approval round trip rides that same connection. A tool asking for
           permission after it closes gets "permission request aborted before it
           could even be asked." So the generator waits on `done`, which the
           caller sets once the turn's ResultMessage lands.
        """
        yield {
            "type": "user",
            "message": {"role": "user", "content": text},
            "parent_tool_use_id": None,
            "session_id": "default",
        }
        await done.wait()

    async def warmup(self, on_sentence=None):
        """Fire a warmup query to prime the prompt cache.
        Speak the greeting so the user hears something while cache loads.
        """
        greeting = "Let's get started."
        if on_sentence:
            await on_sentence(greeting)

        # Warm the session with a no-op query. This also anchors the session:
        # whatever id comes back is what every later turn resumes into.
        done = asyncio.Event()
        try:
            async for msg in query(
                prompt=self._stream_prompt("Say exactly: Ready when you are.", done),
                options=self._options(max_turns=1),
            ):
                if isinstance(msg, ResultMessage):
                    self._save_session(msg.session_id)
                    done.set()
        finally:
            # Release the prompt generator even if the turn raised, or it
            # would sit waiting on an event nobody is left to set.
            done.set()
        self._warmed = True

    async def turn(self, user_text: str, on_sentence=None) -> str:
        """Send user text to Claude, stream response, chunk into sentences.

        on_sentence(text) is called for each complete sentence.
        Returns the full response text.
        """
        spoke = []
        # Both caps get checked here, at the turn boundary, because that is the
        # only safe place to rotate — nothing is mid-reply. Checking in warmup()
        # instead (as this did until 2026-11-17) means a line left running for
        # days never re-checks, which is the 97-hour/45MB failure the
        # SESSION_MAX_BYTES comment above describes.
        if self._should_retire():
            self._clear_session()
            user_text = REORIENT_PREAMBLE + user_text
        try:
            return await self._run_turn(user_text, on_sentence, spoke)
        except Exception:
            # CRITICAL: only safe to retry before anything reached the speaker.
            # Retrying mid-reply would say the first half of it twice.
            if self._session_id is None or spoke:
                raise
            # The stored session was rejected — expired or pruned. Drop it and
            # take the turn fresh rather than losing what the user just said.
            # Same deal as a rotation: the retry lands in a context-free
            # session, so it gets the self-brief too instead of asking for a
            # recap.
            self._clear_session()
            if not user_text.startswith("[SESSION ROTATED"):
                user_text = REORIENT_PREAMBLE + user_text
            return await self._run_turn(user_text, on_sentence, spoke)

    async def _run_turn(self, user_text: str, on_sentence, spoke: list) -> str:
        """One streamed exchange. Appends to `spoke` once audio has gone out."""
        full_response = []
        buffer = ""
        done = asyncio.Event()

        # Iterated by hand rather than with `async for`, so the wait for the
        # FIRST message can be bounded. See FIRST_OUTPUT_TIMEOUT_S for the
        # hang this prevents — do not simplify it back.
        stream = query(
            prompt=self._stream_prompt(user_text, done),
            options=self._options(),
        ).__aiter__()
        awaiting_first = True

        try:
            while True:
                try:
                    if awaiting_first:
                        msg = await asyncio.wait_for(
                            stream.__anext__(), timeout=FIRST_OUTPUT_TIMEOUT_S
                        )
                        awaiting_first = False
                    else:
                        msg = await stream.__anext__()
                except StopAsyncIteration:
                    break
                except asyncio.TimeoutError:
                    # Close the generator before raising, or its transport task
                    # group is left running and the next turn inherits the mess.
                    try:
                        await stream.aclose()
                    except BaseException:
                        pass
                    raise TurnStalled(
                        f"no response from the Claude CLI in "
                        f"{FIRST_OUTPUT_TIMEOUT_S:.0f}s — it never finished starting up"
                    ) from None

                if isinstance(msg, ResultMessage):
                    self._save_session(msg.session_id)
                    done.set()
                if isinstance(msg, AssistantMessage):
                    for block in msg.content:
                        if hasattr(block, "text") and block.text:
                            buffer += block.text
                            full_response.append(block.text)

                            # Chunk into sentences
                            while True:
                                match = _SENTENCE_END.search(buffer)
                                if not match:
                                    break
                                sentence = buffer[: match.start() + 1].strip()
                                buffer = buffer[match.end():]
                                if sentence and on_sentence:
                                    spoke.append(True)
                                    await on_sentence(sentence)
        finally:
            # Release the prompt generator even if the turn raised, or it
            # would sit waiting on an event nobody is left to set.
            done.set()

        # CRITICAL: flush remaining buffer when content block stops
        # Pre-tool filler like "On it, checking now" would sit silent otherwise
        if buffer.strip() and on_sentence:
            spoke.append(True)
            await on_sentence(buffer.strip())

        return "".join(full_response)

    def is_quit(self, text: str) -> bool:
        return text.strip().lower() in QUIT_PHRASES
