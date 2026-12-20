#!/usr/bin/env bash
# Agent team setup for Bob's Mac: Devin CLI, one shared context file and default skills for all agents,
# and the Devin, Fo and DeepWiki MCP servers. See docs/agent-team.md.
#
# It asks once at the start: answer y to do every step, or N to be asked step by step.
# Nothing is sent to anyone. Secrets stay in 1Password: the only key you paste (Devin's) goes
# straight into 1Password and is never shown, logged or written to a file.
#
# One paste (--yes does every step without asking; leave it off to be asked step by step):
#   bash <(gh api repos/aigovops-foundation/aigovops/contents/scripts/agent-team-setup.sh -H "Accept: application/vnd.github.raw") --yes
set -euo pipefail

CONTEXT_DIR="${CONTEXT_DIR:-$HOME/agent-context}"
CONTEXT_REPO="${CONTEXT_REPO:-bobrapp/agent-context}"
OP_ENV="$HOME/.config/agent-team/op.env"
DEVIN_REF="${DEVIN_REF:-op://Private/Devin API key/credential}"
TEMPLATE_URL="repos/aigovops-foundation/aigovops/contents/docs/agent-team/global-AGENTS.md"
SKILL_URL="repos/aigovops-foundation/aigovops/contents/.claude/skills/agent-team/SKILL.md"
STAMP="$(date +%Y%m%d-%H%M%S)"

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  ✓ %s\n' "$*"; }
skip() { printf '  – %s\n' "$*"; }
ALL=0
ask()  { [[ $ALL == 1 ]] && { printf '  %s yes\n' "$1"; return 0; }
         local a; printf '  %s [y/N] ' "$1"; read -r a </dev/tty || a=""; [[ "$a" =~ ^[Yy] ]]; }
have() { command -v "$1" >/dev/null 2>&1; }

[[ "$(uname -s)" == "Darwin" ]] || { echo "This script is for macOS."; exit 1; }

say "Agent team setup"
echo "  It installs Devin CLI (and gh, node, 1Password CLI if missing), links your shared rules and"
echo "  default skill into Claude Code and Devin, saves your Devin key in 1Password, connects"
echo "  Devin, Fo and DeepWiki to Claude Code, and gives Devin's GitHub app read access to your"
echo "  private shared rules repo ($CONTEXT_REPO). Your existing settings are kept and backed up."
if [[ "${1:-}" == "--yes" ]]; then ALL=1; echo "  --yes: doing every step."
else
  printf '  Do all of it now? y = everything, N = ask me step by step [y/N] '
  read -r _all </dev/tty || _all=""; [[ "$_all" =~ ^[Yy] ]] && ALL=1
fi

say "1. Checking the tools you already have"
missing=()
for t in brew node gh op claude; do
  if have "$t"; then ok "$t"; else skip "$t is missing"; missing+=("$t"); fi
done
if have node && [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]]; then skip "node is older than 20"; fi
brew_pkgs=()
for t in "${missing[@]:-}"; do
  case "$t" in gh) brew_pkgs+=(gh);; node) brew_pkgs+=(node);; op) brew_pkgs+=(1password-cli);; esac
done
if [[ ${#brew_pkgs[@]} -gt 0 ]] && have brew && ask "Install ${brew_pkgs[*]} with Homebrew?"; then
  brew install "${brew_pkgs[@]}"
fi
if ! have claude; then skip "Claude Code isn't installed. See https://code.claude.com/docs (not installed by this script)."; fi

say "2. Devin CLI (lets Devin work on this Mac and read AGENTS.md)"
if have devin; then ok "already installed"
elif have brew && ask "Install Devin CLI (brew install --cask devin-cli)?"; then brew install --cask devin-cli
else skip "skipped"; fi

# Gemini is skipped for now (Bob, Dec 15, 2026). See docs/agent-team.md to add it later.

say "3. One shared context file for every agent and project"
echo "  Canonical file: $CONTEXT_DIR/AGENTS.md, linked into Claude Code and Devin CLI."
if ask "Set this up now (any existing global files are kept inside the new one and backed up)?"; then
  if [[ -d "$CONTEXT_DIR/.git" ]]; then
    git -C "$CONTEXT_DIR" pull -q --ff-only 2>/dev/null && ok "updated $CONTEXT_DIR from GitHub" || ok "using $CONTEXT_DIR"
  elif [[ ! -e "$CONTEXT_DIR" ]] && gh api "repos/$CONTEXT_REPO" >/dev/null 2>&1; then
    gh repo clone "$CONTEXT_REPO" "$CONTEXT_DIR" -- -q && ok "copied your shared rules from github.com/$CONTEXT_REPO"
  else
    mkdir -p "$CONTEXT_DIR"
  fi
  if [[ ! -f "$CONTEXT_DIR/AGENTS.md" ]]; then
    gh api "$TEMPLATE_URL" -H "Accept: application/vnd.github.raw" > "$CONTEXT_DIR/AGENTS.md"
    ok "started $CONTEXT_DIR/AGENTS.md from the team template"
  fi
  for target in "$HOME/.claude/CLAUDE.md" "$HOME/.config/devin/AGENTS.md"; do
    mkdir -p "$(dirname "$target")"
    if [[ -L "$target" ]]; then
      [[ "$(readlink "$target")" == "$CONTEXT_DIR/AGENTS.md" ]] && { ok "$target already linked"; continue; }
      mv "$target" "$target.bak-$STAMP"
    elif [[ -f "$target" ]]; then
      { printf '\n\n<!-- kept from %s on %s -->\n' "$target" "$STAMP"; cat "$target"; } >> "$CONTEXT_DIR/AGENTS.md"
      mv "$target" "$target.bak-$STAMP"
      ok "kept your existing $target inside the shared file (backup: $target.bak-$STAMP)"
    fi
    ln -s "$CONTEXT_DIR/AGENTS.md" "$target"; ok "linked $target"
  done
  # Default skills: the team skill, shared by every project through ~/.claude/skills.
  mkdir -p "$CONTEXT_DIR/skills/agent-team" "$HOME/.claude/skills"
  if [[ ! -f "$CONTEXT_DIR/skills/agent-team/SKILL.md" ]]; then
    gh api "$SKILL_URL" -H "Accept: application/vnd.github.raw" > "$CONTEXT_DIR/skills/agent-team/SKILL.md"
  fi
  for skill in "$CONTEXT_DIR"/skills/*/; do
    name="$(basename "$skill")"; link="$HOME/.claude/skills/$name"
    if [[ -e "$link" && ! -L "$link" ]]; then skip "$link already exists, left as it is"; continue; fi
    ln -sfn "${skill%/}" "$link"; ok "default skill: $name"
  done
  if [[ ! -d "$CONTEXT_DIR/.git" ]]; then
    git -C "$CONTEXT_DIR" init -q -b main
  fi
  if [[ -n "$(git -C "$CONTEXT_DIR" status --porcelain)" ]]; then
    git -C "$CONTEXT_DIR" add -A && git -C "$CONTEXT_DIR" commit -qm "Keep this Mac's agent rules" && ok "saved the changes in git"
  fi
  if git -C "$CONTEXT_DIR" remote get-url origin >/dev/null 2>&1; then
    git -C "$CONTEXT_DIR" push -q 2>/dev/null && ok "pushed to GitHub" || skip "couldn't push; run 'git -C $CONTEXT_DIR push' later"
  elif gh api "repos/$CONTEXT_REPO" >/dev/null 2>&1; then
    skip "github.com/$CONTEXT_REPO already exists; rename $CONTEXT_DIR and run this again to use it"
  elif ask "Create a PRIVATE GitHub repo 'agent-context' under your account and push it?"; then
    (cd "$CONTEXT_DIR" && gh repo create agent-context --private --source . --push)
  fi
else skip "skipped"; fi

say "4. Keys, by 1Password reference only"
mkdir -p "$(dirname "$OP_ENV")"
touch "$OP_ENV"; chmod 600 "$OP_ENV"
add_ref() { # name ref
  if op read "$2" >/dev/null 2>&1; then
    grep -q "^$1=" "$OP_ENV" || echo "$1=$2" >> "$OP_ENV"; ok "$1 found in 1Password"
  else
    skip "$1: no 1Password item at $2. Save the key in 1Password under that name, then run this again."
  fi
}
save_devin_key() { # paste once, hidden, straight into 1Password
  echo "  Opening Devin's settings page. Make an API key there and copy it."
  open "https://app.devin.ai/settings" 2>/dev/null || true
  local key; printf '  Paste the key here (it stays hidden), then press Return: '
  read -rs key </dev/tty || key=""; echo
  [[ -n "$key" ]] || { skip "no key pasted"; return 1; }
  DEVIN_KEY="$key" node -e 'process.stdout.write(JSON.stringify({title:"Devin API key",category:"API_CREDENTIAL",
    fields:[{id:"credential",type:"CONCEALED",label:"credential",value:process.env.DEVIN_KEY}]}))' \
    | op item create --vault Private --format json - >/dev/null && ok "saved as 'Devin API key' in your Private vault"
  key=""
}
if have op; then
  if ! op read "$DEVIN_REF" >/dev/null 2>&1 && ask "Save your Devin API key in 1Password now (one paste)?"; then
    save_devin_key || true
  fi
  add_ref DEVIN_API_KEY "$DEVIN_REF"
else skip "1Password CLI is missing, so no keys were checked"; fi

say "5. Connect the agents to each other (MCP)"
if have claude && ask "Add DeepWiki (free), Fo and Devin to Claude Code for all projects?"; then
  claude mcp add --scope user --transport http deepwiki https://mcp.deepwiki.com/mcp || true
  claude mcp add --scope user --transport http fo https://mcp.api.wajo.ai/fo || true
  claude mcp add --scope user --transport http devin https://mcp.devin.ai/mcp \
    --header 'Authorization: Bearer ${DEVIN_API_KEY}' || true
  ok "added. Fo asks you to sign in the first time Claude uses it."
fi
if ask "Add short commands 'claude-team' and 'devin-team' to ~/.zshrc (they load the keys from 1Password)?"; then
  grep -q "agent-team aliases" "$HOME/.zshrc" 2>/dev/null || cat >> "$HOME/.zshrc" <<ALIASES

# agent-team aliases: keys come from 1Password at launch, never stored on disk
alias claude-team='op run --env-file $OP_ENV -- claude'
alias devin-team='op run --env-file $OP_ENV -- devin'
ALIASES
  ok "open a new Terminal window to use them"
fi

say "6. Let the cloud reach this Mac and your shared rules"
# Devin's GitHub app needs read access to the shared rules repo. Only adds that one repo to an
# installation that already lists chosen repos; never installs the app or changes anything else.
devin_access() {
  local owner="${CONTEXT_REPO%%/*}" settings="https://github.com/settings/installations" repo_id insts inst
  repo_id="$(gh api "repos/$CONTEXT_REPO" --jq .id 2>/dev/null)" || { skip "can't see github.com/$CONTEXT_REPO"; return 0; }
  # Only the Devin installation on the rules repo's own account counts.
  if ! insts="$(gh api user/installations --paginate \
      --jq ".installations[] | select((.app_slug | test(\"devin\")) and .account.login == \"$owner\") | \"\\(.id) \\(.repository_selection)\"" 2>/dev/null)"; then
    skip "GitHub didn't let this login list app installations. Add $CONTEXT_REPO to Devin at $settings"
    return 0
  fi
  inst="${insts%%$'\n'*}"
  [[ -n "$inst" ]] || { skip "Devin's GitHub app isn't installed on $owner, so nothing to add"; return 0; }
  set -- $inst
  if [[ "$2" == "all" ]]; then ok "Devin's GitHub app already sees all of $owner's repos"; return 0; fi
  if gh api "user/installations/$1/repositories" --paginate --jq '.repositories[].id' 2>/dev/null | grep -qx "$repo_id"; then
    ok "Devin already has $CONTEXT_REPO"; return 0
  fi
  if ask "Give Devin's GitHub app read access to $CONTEXT_REPO (your private shared rules)?"; then
    if gh api -X PUT "user/installations/$1/repositories/$repo_id" >/dev/null 2>&1; then ok "Devin can now read $CONTEXT_REPO"
    else skip "GitHub refused; add $CONTEXT_REPO to Devin at $settings"; fi
  fi
}
devin_access
if have claude; then
  echo "  Claude Duet: if this Mac isn't on the Computers screen yet, run 'claude remote-control' in $CONTEXT_DIR."
fi
echo "  Fo: works from its own cloud; on this Mac it is reached through Claude Code (step 5)."

say "Done. Nothing was sent to anyone. Backups end in .bak-$STAMP."
