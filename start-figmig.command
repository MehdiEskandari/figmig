#!/bin/zsh
set -e

# Finder launches .command files with a minimal environment. Load the user's
# normal shell setup when available, then resolve the project from this file's
# own location so moving or renaming the checkout does not break the launcher.
if [[ -r "$HOME/.zshrc" ]]; then
  source "$HOME/.zshrc"
fi

PROJECT_DIR="${0:A:h}"
cd "$PROJECT_DIR"

SQLX_OFFLINE="${SQLX_OFFLINE:-true}" ./start_all.sh

echo
echo "Figmig stack is running. Keep this Terminal window open."
exec /bin/zsh -l
