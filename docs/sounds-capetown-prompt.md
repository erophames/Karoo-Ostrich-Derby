Paste the text below into the Claude Code session that has the ElevenLabs connector.

---

Make the missing sound clips for the Cape Town track of my game with ElevenLabs sound effects.

- The list is in `docs/sounds-capetown.json`. It has 20 clips. Make only the clips that are not in `assets-src/audio/` yet.
- For each entry, send its `prompt` as it is. Use `seconds` as the length and `loop` as the loop setting. Send nothing else about me or the game.
- "variants" is a note for the game. It is the number of separate sounds inside one clip, so make one clip per entry, not more.
- Tell me first how many credits it costs, and wait for my yes.
- Save each clip as mp3 in `assets-src/audio/`, with the exact name from `file`, for example `assets-src/audio/foot-tar-1.mp3`.
- If a clip fails, go on with the next one and tell me at the end which ones are missing. The game has its own version of every sound, so missing clips break nothing.
- Change nothing else: no code, no other files, no clips that are already in that folder.

When you are done, run `node tools/import-sounds.mjs` once and show me what it prints.
