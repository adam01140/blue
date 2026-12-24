#!/bin/zsh
# Installs the git hooks that keep the approval notes in the repository and in Firestore together (December 23, 2026;
# website/scripts/notes-sync.js). pre-push: the repository's newer notes go to Firestore before every push. post-merge:
# Firestore's newer notes come into the repository after every git pull that merges. A hook that can't reach Firestore
# says so and lets git go on. Hooks already there are kept: these run first, then them (saved as <hook>.local).
set -u
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
HOOKS=$(git -C "$ROOT" rev-parse --git-path hooks)
case "$HOOKS" in /*) ;; *) HOOKS="$ROOT/$HOOKS";; esac
mkdir -p "$HOOKS"
for hook in pre-push post-merge; do
  f="$HOOKS/$hook"
  dir=push; [ "$hook" = post-merge ] && dir=pull
  if [ -f "$f" ] && ! grep -q "notes-sync.js" "$f"; then mv "$f" "$f.local"; echo "kept the old $hook as $hook.local"; fi
  cat > "$f" <<HOOK
#!/bin/sh
# FormStar approval notes (website/scripts/install-note-hooks.sh): $dir with Firestore. Never stops git.
ROOT=\$(git rev-parse --show-toplevel)
node "\$ROOT/website/scripts/notes-sync.js" $dir --quiet --soft
[ -x "\$0.local" ] && exec "\$0.local" "\$@"
exit 0
HOOK
  chmod +x "$f"
  echo "installed $hook ($dir)"
done
