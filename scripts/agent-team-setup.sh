#!/usr/bin/env bash
# Agent team setup for Bob's Mac: Devin CLI, one shared context file and default skills for all agents,
# and the Devin, Fo and DeepWiki MCP servers. See docs/agent-team.md.
#
# Every step that installs or changes something asks first (y/N, default No). Nothing is sent to
# anyone. Secrets stay in 1Password: this script stores only op:// references, never a key.
#
# One paste (after the pull request merges):
#   bash <(gh api repos/aigovops-foundation/aigovops/contents/scripts/agent-team-setup.sh -H "Accept: application/vnd.github.raw")
set -euo pipefail

CONTEXT_DIR="${CONTEXT_DIR:-$HOME/agent-context}"
OP_ENV="$HOME/.config/agent-team/op.env"
DEVIN_REF="${DEVIN_REF:-op://Private/Devin API key/credential}"
TEMPLATE_URL="repos/aigovops-foundation/aigovops/contents/docs/agent-team/global-AGENTS.md"
SKILL_URL="repos/aigovops-foundation/aigovops/contents/.claude/skills/agent-team/SKILL.md"
STAMP="$(date +%Y%m%d-%H%M%S)"

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  ✓ %s\n' "$*"; }
skip() { printf '  – %s\n' "$*"; }
ask()  { local a; printf '  %s [y/N] ' "$1"; read -r a </dev/tty || a=""; [[ "$a" =~ ^[Yy] ]]; }
have() { command -v "$1" >/dev/null 2>&1; }

[[ "$(uname -s)" == "Darwin" ]] || { echo "This script is for macOS."; exit 1; }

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
  mkdir -p "$CONTEXT_DIR"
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
    git -C "$CONTEXT_DIR" init -q && git -C "$CONTEXT_DIR" add -A && git -C "$CONTEXT_DIR" commit -qm "Shared agent context"
  fi
  if ! git -C "$CONTEXT_DIR" remote get-url origin >/dev/null 2>&1 \
     && ask "Create a PRIVATE GitHub repo 'agent-context' under your account and push it?"; then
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
if have op; then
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

say "6. Let the cloud reach this Mac"
echo "  Claude Duet: open the Computers screen, tap Add a computer, and follow its steps on this Mac."
echo "  Devin: Devin Desktop or 'devin' in Terminal works on this Mac; cloud Devin works in GitHub."
echo "  Fo: works from its own cloud; on this Mac it is reached through Claude Code (step 5)."

say "Done. Nothing was sent to anyone. Backups end in .bak-$STAMP."
