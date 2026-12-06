#!/bin/bash
# Put the Firefly voice recordings into the game. The earlier ElevenLabs files
# are kept in audio/vo_elevenlabs_backup/ (first run only).
set -e
cd "$(dirname "$0")/.."
if [ ! -d audio/vo_elevenlabs_backup ]; then mkdir -p audio/vo_elevenlabs_backup && cp public/audio/vo/*.mp3 audio/vo_elevenlabs_backup/; fi
cp audio/firefly/vo/*.mp3 public/audio/vo/
node tools/build_audio_manifest.mjs
