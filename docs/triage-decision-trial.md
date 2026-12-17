# Triage trial: a small decision model picks the start rung

Question: can NVIDIA's Nemotron 3.5 Decision 8B (released Dec 15, 2026) pick a queue ticket's
start label (`ready:lite`, `ready`, `ready:ultra`) as well as Bob or the nightly triage does?
If it can, the nightly triage could hand that step to a free, local model.

`scripts/triage-decision-trial.mjs` reads tickets from GitHub (read only), asks the model one
`choice` question built from the rules in [queue/TRIAGE.md](../queue/TRIAGE.md), and scores the
answer against three references taken from each ticket's history:

- **Bob's pick**: the first start label a person added;
- **Nightly triage**: the rung in the "Triage — start with" comment;
- **Final rung**: the last start label added, after any escalation.

It reports picks that were too low (the run would escalate) apart from picks that were too high
(the run costs more than it needed). It never writes to GitHub.

## Where the model can run

NVIDIA's model card lists NVIDIA GPUs only (Ampere or newer, Linux), through vLLM, SGLang or
Transformers. The BF16 weights are about 17 GB; the NVFP4 build needs a Blackwell GPU. Apple
silicon and plain CPUs are not listed, and there is no llama.cpp or GGUF build from NVIDIA yet.
So a MacBook Air cannot run it locally today. The options are:

| Backend | Command | Notes |
|---|---|---|
| NVIDIA hosted | `--backend nvidia` with `NVIDIA_API_KEY` | Needs a preview-authorized key from build.nvidia.com |
| Your own GPU box | `--backend http://127.0.0.1:8000/v1/systemone` | vLLM nightly with `NemotronForDecision` support |
| No model | `--backend rules` | Keyword rules from TRIAGE.md: the floor a model must beat |

vLLM, on a Linux machine with an NVIDIA GPU:

```
docker run --rm --gpus all --ipc=host -p 127.0.0.1:8000:8000 vllm/vllm-openai:nightly-b94097132064dde40977bb3fd8d4dc211c30f623 --model nvidia/NVIDIA-Nemotron-3.5-Decision-8B-BF16 --host 0.0.0.0 --port 8000 --dtype bfloat16 --max-model-len 32768 --max-num-batched-tokens 32768
```

## First numbers (Dec 17, 2026, aigovops queue, 45 tickets)

Only the rules floor has run so far, because no NVIDIA GPU or key was available.

| Compared with | Tickets | Rules floor right | Too low | Too high |
|---|---|---|---|---|
| Bob's pick | 14 | 5 (36%) | 2 | 7 |
| Nightly triage | 28 | 17 (61%) | 1 | 10 |
| Final rung | 20 | 8 (40%) | 2 | 10 |

The set is small: 14 tickets carry a start label Bob added. Nightly triage and Bob both picked on
3 tickets and agreed on all 3. The rules lean high, mostly by sending deploy and test fixes to ultra.

## Bar to turn it on

Before the model's pick goes onto real tickets, it should, on the same tickets:

1. match Bob's pick at least as often as the nightly triage does;
2. pick too low no more than once in ten (a too-low pick costs a failed run and an escalation);
3. stay a suggestion first: a comment or digest line, never a start label (TRIAGE.md says only a
   human adds start labels).

The scores it returns are not calibrated confidence, so any "only act when sure" threshold has to
be set on these labelled tickets, not taken from the number.
