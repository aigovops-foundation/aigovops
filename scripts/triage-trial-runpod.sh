#!/usr/bin/env bash
# Runs the Nemotron 3.5 Decision triage trial on a rented RunPod GPU, then deletes the GPU.
#
# What it does, in order:
#   1. Installs RunPod's command-line tool (runpodctl) with Homebrew if it is missing.
#   2. Reads your RunPod API key from the Mac keychain (asks once, saves it as "runpod-api-key").
#   3. Rents one GPU (L40S first; RTX A6000, L40, A40 or A100 if no L40S is free) on RunPod Secure Cloud.
#   4. Starts NVIDIA's vLLM image for the model there, behind a one-time password.
#   5. Waits for the model to load, runs scripts/triage-decision-trial.mjs against it.
#   6. Deletes the GPU, even if something fails or you press Ctrl-C.
#
# It reads GitHub tickets only (through gh) and never writes to GitHub.
# Output: report.md and results.json in --out (default ~/Downloads/files/triage-trial-gpu).
set -euo pipefail

OUT="${1:-$HOME/Downloads/files/triage-trial-gpu}"
IMAGE="vllm/vllm-openai:nemotron-3.5-decision-8b"
MODEL="nvidia/NVIDIA-Nemotron-3.5-Decision-8B-BF16"
LOAD_MINUTES="${LOAD_MINUTES:-30}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
POD=""

say() { printf '\n== %s\n' "$*"; }

cleanup() {
  if [ -n "$POD" ]; then
    say "Deleting the GPU ($POD) so the charges stop"
    if runpodctl pod delete "$POD" >/dev/null 2>&1; then
      echo "Deleted."
    else
      echo "!! I could not delete the GPU. Open https://console.runpod.io/pods and terminate $POD now, or it keeps charging."
    fi
    POD=""
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

command -v node >/dev/null || { echo "Node.js is needed (brew install node)."; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "GitHub's gh tool must be signed in (gh auth login)."; exit 1; }

if ! command -v runpodctl >/dev/null; then
  say "Installing runpodctl with Homebrew"
  brew install runpod/runpodctl/runpodctl
fi

if ! security find-generic-password -s runpod-api-key -w >/dev/null 2>&1; then
  say "Paste your RunPod API key (it will not show), then press Return twice"
  security add-generic-password -s runpod-api-key -a "$USER" -w
fi
RUNPOD_API_KEY="$(security find-generic-password -s runpod-api-key -w)"
export RUNPOD_API_KEY

say "Finding a free GPU"
GPU="$(runpodctl gpu list --output=json | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const ids = [];
    const walk = (v) => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === "object") {
        const id = v.id ?? v.gpuId ?? v.gpuTypeId;
        const ok = v.available ?? v.stockStatus ?? true;
        if (typeof id === "string" && ok !== false && ok !== "None") ids.push(id);
        Object.values(v).forEach(walk);
      }
    };
    walk(JSON.parse(s));
    for (const want of ["L40S", "RTX A6000", "L40", "A40", "A100"]) {
      const hit = ids.find((id) => id.replace(/_/g, " ").includes(want) && !(want === "L40" && /L40S/.test(id)));
      if (hit) { console.log(hit); return; }
    }
    process.exit(1);
  });')" || { echo "No suitable GPU is free on RunPod right now. Try again later."; exit 1; }
echo "Using $GPU"

KEY="$(openssl rand -hex 24)"
say "Renting the GPU and starting the model"
CREATED="$(runpodctl pod create --output=json \
  --name nemotron-triage-trial \
  --image "$IMAGE" \
  --gpu-id "$GPU" --gpu-count 1 \
  --cloud-type SECURE \
  --container-disk-in-gb 60 \
  --ports 8000/http \
  --docker-args "$MODEL --host 0.0.0.0 --port 8000 --dtype bfloat16 --max-model-len 32768 --max-num-batched-tokens 32768 --api-key $KEY")"
POD="$(printf '%s' "$CREATED" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const id=j.id??j.podId??j.pod?.id??j.data?.id;if(!id)process.exit(1);console.log(id)})')" \
  || { echo "RunPod did not return a GPU id:"; echo "$CREATED"; exit 1; }
echo "GPU $POD is starting."

BASE="${TRIAL_BASE_URL:-https://$POD-8000.proxy.runpod.net}"
say "Waiting for the model to load (up to $LOAD_MINUTES minutes; the first download is about 17 GB)"
START=$(date +%s)
until curl -fsS -m 10 -H "Authorization: Bearer $KEY" "$BASE/health" >/dev/null 2>&1; do
  if [ $(( $(date +%s) - START )) -gt $(( LOAD_MINUTES * 60 )) ]; then
    echo "The model did not come up in $LOAD_MINUTES minutes."; exit 1
  fi
  sleep 15
done
echo "Model ready after $(( ($(date +%s) - START) / 60 )) minutes."

say "Running the triage trial"
DECISION_API_KEY="$KEY" node "$HERE/scripts/triage-decision-trial.mjs" --backend "$BASE/v1/systemone" --out "$OUT"

say "Done. Report: $OUT/report.md"
