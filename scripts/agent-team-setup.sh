#!/usr/bin/env bash
# Agent team setup for Bob's Mac: Devin CLI, Gemini CLI, one shared context file for all agents,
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
GEMINI_REF="${GEMINI_REF:-op://Private/Gemini API key/credential}"
TEMPLATE_URL="repos/aigovops-foundation/aigovops/contents/docs/agent-team/global-AGENTS.md"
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

say "3. Gemini"
echo "  Google moved consumer Gemini CLI to Antigravity CLI in June 2026. Gemini CLI still works with"
echo "  a paid Gemini API key. Pick one: 1 = Gemini CLI with an API key, 2 = Antigravity (install it"
echo "  yourself from Google), 3 = skip for now."
printf '  Choice [3] '; read -r gchoice </dev/tty || gchoice=3
GEMINI_CLI=0
if [[ "$gchoice" == "1" ]] && have npm && ask "Install Gemini CLI (npm i -g @google/gemini-cli)?"; then
  npm i -g @google/gemini-cli && GEMINI_CLI=1
elif have gemini; then GEMINI_CLI=1; ok "Gemini CLI is already installed"
else skip "no Gemini install"; fi

say "4. One shared context file for every agent and project"
echo "  Canonical file: $CONTEXT_DIR/AGENTS.md, linked into Claude Code, Devin CLI and Gemini CLI."
if ask "Set this up now (any existing global files are kept inside the new one and backed up)?"; then
  mkdir -p "$CONTEXT_DIR"
  if [[ ! -f "$CONTEXT_DIR/AGENTS.md" ]]; then
    gh api "$TEMPLATE_URL" -H "Accept: application/vnd.github.raw" > "$CONTEXT_DIR/AGENTS.md"
    ok "started $CONTEXT_DIR/AGENTS.md from the team template"
  fi
  for target in "$HOME/.claude/CLAUDE.md" "$HOME/.config/devin/AGENTS.md" "$HOME/.gemini/GEMINI.md"; do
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
  if [[ ! -d "$CONTEXT_DIR/.git" ]]; then
    git -C "$CONTEXT_DIR" init -q && git -C "$CONTEXT_DIR" add -A && git -C "$CONTEXT_DIR" commit -qm "Shared agent context"
  fi
  if ! git -C "$CONTEXT_DIR" remote get-url origin >/dev/null 2>&1 \
     && ask "Create a PRIVATE GitHub repo 'agent-context' under your account and push it?"; then
    (cd "$CONTEXT_DIR" && gh repo create agent-context --private --source . --push)
  fi
else skip "skipped"; fi

say "5. Keys, by 1Password reference only"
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
  [[ $GEMINI_CLI == 1 ]] && add_ref GEMINI_API_KEY "$GEMINI_REF"
else skip "1Password CLI is missing, so no keys were checked"; fi

say "6. Connect the agents to each other (MCP)"
if have claude && ask "Add DeepWiki (free), Fo and Devin to Claude Code for all projects?"; then
  claude mcp add --scope user --transport http deepwiki https://mcp.deepwiki.com/mcp || true
  claude mcp add --scope user --transport http fo https://mcp.api.wajo.ai/fo || true
  claude mcp add --scope user --transport http devin https://mcp.devin.ai/mcp \
    --header 'Authorization: Bearer ${DEVIN_API_KEY}' || true
  ok "added. Fo asks you to sign in the first time Claude uses it."
fi
if [[ $GEMINI_CLI == 1 ]] && ask "Point Gemini CLI at AGENTS.md and add DeepWiki and Devin to it?"; then
  GSET="$HOME/.gemini/settings.json"; mkdir -p "$HOME/.gemini"; [[ -f "$GSET" ]] && cp "$GSET" "$GSET.bak-$STAMP"
  node -e '
    const fs = require("fs"); const p = process.argv[1];
    const s = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : {};
    s.context = { ...(s.context || {}), fileName: ["AGENTS.md", "GEMINI.md"] };
    s.mcpServers = { ...(s.mcpServers || {}),
      deepwiki: { httpUrl: "https://mcp.deepwiki.com/mcp" },
      devin: { httpUrl: "https://mcp.devin.ai/mcp", headers: { Authorization: "Bearer $DEVIN_API_KEY" } } };
    fs.writeFileSync(p, JSON.stringify(s, null, 2));' "$GSET"
  ok "updated $GSET"
fi
if ask "Add short commands 'claude-team' and 'gemini-team' to ~/.zshrc (they load the keys from 1Password)?"; then
  grep -q "agent-team aliases" "$HOME/.zshrc" 2>/dev/null || cat >> "$HOME/.zshrc" <<ALIASES

# agent-team aliases: keys come from 1Password at launch, never stored on disk
alias claude-team='op run --env-file $OP_ENV -- claude'
alias gemini-team='op run --env-file $OP_ENV -- gemini'
alias devin-team='op run --env-file $OP_ENV -- devin'
ALIASES
  ok "open a new Terminal window to use them"
fi

say "Done. Nothing was sent to anyone. Backups end in .bak-$STAMP."
