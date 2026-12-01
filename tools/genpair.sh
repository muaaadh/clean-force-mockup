#!/bin/bash
# genpair.sh NAME "after prompt" "before changes"  -> gen/NAME-after.png, gen/NAME-before.png via codex image generation
set -u
cd "$HOME/cleanforce-mockup/gen" || exit 1
N="$1"; A="$2"; B="$3"
if [ ! -s "$N-after.png" ]; then
printf '%s\n' "Use your image generation tool to create ONE photorealistic image, landscape 3:2 (1536x1024). $A Shot like a real phone photo by a cleaning company at eye height, natural colours, no people, no text, no logos, no watermark, not overly staged. Save the final image file as $N-after.png in the current directory and print its path." \
 | codex exec --skip-git-repo-check -s workspace-write -C "$PWD" - > "log-$N-after.txt" 2>&1
fi
[ -s "$N-after.png" ] || { echo "FAIL after $N"; exit 1; }
if [ ! -s "$N-before.png" ]; then
printf '%s\n' "Use your image generation tool in EDIT mode on the attached image ($N-after.png). Produce the SAME room from the exact same camera position, same framing, same furniture and fixtures, same window and view, same lighting. Only change its condition to BEFORE a professional cleaning: $B Realistic lived-in dirt of a busy Maldivian household, not a disaster, not dramatic. Photorealistic, no text, no watermark. Keep the output 1536x1024. Save it as $N-before.png in the current directory and print its path." \
 | codex exec --skip-git-repo-check -s workspace-write -C "$PWD" --image "$N-after.png" - > "log-$N-before.txt" 2>&1
fi
[ -s "$N-before.png" ] && echo "OK $N" || echo "FAIL before $N"
