#!/bin/zsh
# Commit and push FormStar's finished work while publishes are still running, then (with --deploy) put it on
# www.form-star.com (December 14, 2026).
#
# Why: during the scenario rollout a publish is always running, and the publish lock (lockf) serves its waiters in no
# order: a commit queued behind 21 publishes waited 47 minutes and would have waited hours. A form mid-publish has its
# new pages on disk before its gates pass, and they are put back if a gate fails, so its files must not be committed.
# A form is mid-publish exactly when its live-site.json stamp is newer than its test record's
# (website/test-results/<folder>.json is written when every gate passed). Those forms' folders, and their stem's
# working files, are left out; everything else is committed.
#
#   website/scripts/commit-finished.sh <message-file>            commit and push to FormStar main
#   website/scripts/commit-finished.sh <message-file> --deploy   then deploy-form-star.sh --push
#
# gitleaks scans what is staged first; a new finding stops it with nothing committed (staged-secrets.js). Pushes website-makeover to main only.
set -u
MSG=${1:?a commit message file}
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
cd "$ROOT"
[ "$(git branch --show-current)" = "website-makeover" ] || { echo "not on website-makeover" >&2; exit 1; }
# The approval notes (December 23, 2026): written on www.form-star.com, they come into notes/approval-notes now, so this
# commit keeps them; written here, they go to Firestore (website/scripts/notes-sync.js; it never stops the commit).
node website/scripts/notes-sync.js both --quiet --soft
git add -A
# Forms mid-publish: live stamp differs from the test record's.
SKIP=$(python3 - <<'PY'
import json, os
out = []
live = 'tools/live-sites'
for folder in sorted(os.listdir(live)):
    ls = os.path.join(live, folder, 'live-site.json')
    if not os.path.exists(ls):
        continue
    try:
        site = json.load(open(ls))
    except Exception:
        continue
    try:
        rec = json.load(open(os.path.join('website/test-results', folder + '.json')))
    except Exception:
        rec = {}
    if site.get('stamp') and site.get('stamp') == rec.get('stamp'):
        continue
    stem = os.path.basename(str(site.get('source') or '')).replace('-gui.json', '')
    out += ['tools/live-sites/' + folder, 'website/public/Forms/' + folder, 'website/test-results/' + folder + '.json']
    if stem:
        out += ['tools/flowchart-history/' + stem] + ['tools/' + stem + s for s in ('-gui.json', '-project.json', '-disqualifiers.json')]
print('\n'.join(out))
PY
)
if [ -n "$SKIP" ]; then
  echo "left out (mid-publish):"
  echo "$SKIP" | while read -r p; do [ -e "$p" ] || git ls-files --error-unmatch -- "$p" >/dev/null 2>&1 || continue; git reset -q -- "$p" 2>/dev/null; echo "  $p"; done
fi
# Held back by name (December 15, 2026): work that must not reach www.form-star.com yet, such as a fill-engine change
# waiting for its :8080 restart and tests. FORMSTAR_COMMIT_HOLD="tools/fill-engine.js tools/dev-server.js ..." (spaces).
if [ -n "${FORMSTAR_COMMIT_HOLD:-}" ]; then
  echo "held back (FORMSTAR_COMMIT_HOLD):"
  for p in ${=FORMSTAR_COMMIT_HOLD}; do git reset -q -- "$p" 2>/dev/null; echo "  $p"; done
fi
# A fill template goes out only with the interview pages that fill it (January 1, 2027: the edition swap's new
# FL-150 reached Render hours before the 12 FL-150 interviews were republished; website/scripts/published-pdfs-only.js).
node website/scripts/published-pdfs-only.js || { git reset -q; echo "STOP: published-pdfs-only.js failed; nothing committed" >&2; exit 2; }
N=$(git diff --cached --name-only | wc -l | tr -d ' ')
echo "staged $N file(s)"
[ "$N" = "0" ] && { echo "nothing to commit"; exit 0; }
# A finding whose value is already in a committed file (the Firebase web key every page carries) isn't new; anything
# else stops the commit (website/scripts/staged-secrets.js, as deploy-form-star.sh does for the public repository).
if ! node website/scripts/staged-secrets.js; then
  git reset -q
  echo "STOP: gitleaks found something new; nothing committed" >&2
  exit 2
fi
git commit -q -F "$MSG" || exit 1
git push -q origin website-makeover:main || exit 1
git log -1 --format='committed and pushed %h %s'
if [ "${2:-}" = "--deploy" ]; then
  FORMSTAR_DEPLOY_ALLOW_DIRTY=1 bash website/scripts/deploy-form-star.sh --push
fi
