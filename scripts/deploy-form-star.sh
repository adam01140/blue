#!/bin/bash
# Put the website from FormStar's main on www.form-star.com.
#
# form-star.com runs on a paid Render service (blue-9tnf.onrender.com, in a Render login other than the
# one that holds formstar-dochelper). That service builds github.com/adam01140/blue, branch main, from the
# Dockerfile at its root, and deploys every push. Until the service is pointed at FormStar itself (README,
# "Deploying the website"), deploying means making that repository's main hold FormStar's website/.
#
# The two settings the new site needs that the old one didn't are not secrets, so they ride in the
# Dockerfile (Render's own environment settings override them):
#   PREVIEW_GATE=off  no passcode page (website/server.js answers /auth.js with a no-op)
#   TOOLS_URL         the PDF fill engine, formstar-dochelper (deploys itself from FormStar main, rootDir tools)
#   FALLBACK_TOOLS_URL  the engine that takes a fill when formstar-dochelper is down: the public-mode engine on the
#                     owner's Mac (launchd com.formstar.fill-public, Funnel path /formstar-fill; December 31, 2026:
#                     Render suspended formstar-dochelper when its workspace's free hours ran out)
# Everything secret (Firebase, Stripe, OpenAI, email, ADMIN_PASSWORD) is already set on the service under
# the same names the old site used.
#
#   website/scripts/deploy-form-star.sh           prepare the deploy commit and show it
#   website/scripts/deploy-form-star.sh --push    then push it and wait for form-star.com to serve it
set -euo pipefail

TOOLS_URL_DEFAULT="https://formstar-dochelper.onrender.com"
FALLBACK_TOOLS_URL_DEFAULT="https://platnms-mac-mini.tail7f705f.ts.net/formstar-fill"
SITE="https://www.form-star.com"
DEPLOY_REPO="https://github.com/adam01140/blue.git"
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
CLONE="${FORMSTAR_DEPLOY_DIR:-$HOME/.formstar-deploy/blue}"
PUSH=0; [ "${1:-}" = "--push" ] && PUSH=1

cd "$ROOT"
git fetch -q origin main
SHA=$(git rev-parse HEAD)
if [ "$SHA" != "$(git rev-parse origin/main)" ]; then
  echo "HEAD ($(git rev-parse --short HEAD)) is not origin/main ($(git rev-parse --short origin/main)): push FormStar first, so the site matches main." >&2
  exit 1
fi
# While the scenario rollout publishes all day, website/ is never clean: a form is always mid-publish. The deploy takes
# the committed tree only (git archive below), so with FORMSTAR_DEPLOY_ALLOW_DIRTY=1 (set by website/scripts/
# commit-finished.sh, which commits only forms whose publish finished) uncommitted changes are reported, not refused.
if [ -n "$(git status --porcelain -- website)" ]; then
  if [ "${FORMSTAR_DEPLOY_ALLOW_DIRTY:-}" = "1" ]; then
    echo "website/ has uncommitted changes (a publish in progress); deploying the committed tree $(git rev-parse --short HEAD) only." >&2
  else
    echo "website/ has uncommitted changes; the deploy takes the committed tree only. Commit or stash them first." >&2
    exit 1
  fi
fi

if [ ! -d "$CLONE/.git" ]; then
  mkdir -p "$(dirname "$CLONE")"
  git clone -q --depth 1 "$DEPLOY_REPO" "$CLONE"
fi
git -C "$CLONE" fetch -q --depth 1 origin main
git -C "$CLONE" checkout -q -B main origin/main
git -C "$CLONE" rm -rq --cached . >/dev/null
find "$CLONE" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +

# Exactly the committed website/, at the repository's root.
git archive "$SHA" website | tar -x --strip-components=1 -C "$CLONE"

python3 - "$CLONE/Dockerfile" "$TOOLS_URL_DEFAULT" "$FALLBACK_TOOLS_URL_DEFAULT" <<'PY'
import re, sys
path, tools, fallback = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(path).read()
block = ("\n# www.form-star.com (website/scripts/deploy-form-star.sh): public, and PDFs filled by formstar-dochelper,\n"
         "# or by the owner's Mac when formstar-dochelper is down. Render's environment settings override these.\n"
         "ENV PREVIEW_GATE=off TOOLS_URL=" + tools + " FALLBACK_TOOLS_URL=" + fallback + "\n")
src, n = re.subn(r"^(FROM [^\n]*\n)", lambda m: m.group(1) + block, src, count=1, flags=re.M)
if n != 1:
    sys.exit("Dockerfile has no FROM line")
open(path, "w").write(src)
PY

# Which FormStar commit the site runs, served at /version.json: the wait below knows this deploy from
# the one before (checking that the site was public passed at once on every deploy after the first).
printf '{"formstar":"%s","deployedFrom":"github.com/Adam01140114/FormStar"}\n' "$SHA" > "$CLONE/public/version.json"

cd "$CLONE"
git add -A
if git diff --cached --quiet; then
  echo "form-star.com's repository already holds FormStar $(git -C "$ROOT" rev-parse --short "$SHA")'s website."
else
  git -c user.name="$(git -C "$ROOT" config user.name)" -c user.email="$(git -C "$ROOT" config user.email)" \
    commit -q -m "Deploy FormStar $(git -C "$ROOT" rev-parse --short "$SHA") (website/) to www.form-star.com" \
    -m "Made by website/scripts/deploy-form-star.sh in github.com/Adam01140114/FormStar."
  git show --stat --oneline HEAD | tail -1
fi
# No secret the deployed repository doesn't already show. That repository is public. The Firebase web keys
# every page sends to the browser are flagged too, and they are public by design and already there.
if ! command -v gitleaks >/dev/null; then echo "gitleaks is not installed; not deploying without the secret scan." >&2; exit 1; fi
REPORT=$(mktemp); trap 'rm -f "$REPORT"' EXIT
gitleaks dir --no-banner --report-format json --report-path "$REPORT" "$CLONE" >/dev/null 2>&1 || true
python3 - "$REPORT" "$CLONE" <<'PY' || { echo "Not deploying: the tree above would put a new secret in a public repository." >&2; exit 1; }
import json, subprocess, sys
findings, clone = json.load(open(sys.argv[1])), sys.argv[2]
known, new = {}, []
for f in findings:
    s = f["Secret"]
    if s not in known:
        known[s] = subprocess.run(["git", "-C", clone, "grep", "-qF", "-e", s, "origin/main", "--"]).returncode == 0
    if not known[s]:
        new.append(f)
for f in new[:20]:
    print("  new secret? %s  %s:%s" % (f["RuleID"], f["File"].replace(clone + "/", ""), f["StartLine"]), file=sys.stderr)
print("secret scan: %d findings, %d distinct, all already public in the deployed repository" % (len(findings), len(known))
      if not new else "secret scan: %d new" % len(new))
sys.exit(1 if new else 0)
PY

[ "$PUSH" = 1 ] || { echo "Prepared in $CLONE. Run again with --push to deploy."; exit 0; }

# The fill engine first. formstar-dochelper deploys itself from FormStar main when tools/ changes, and a new
# form's PDF lives there: a site that went live first would send fills it can't do yet (December 1, 2026: a
# live FW-003 fill got a 502 right after a deploy). Wait until it runs the last commit that changed tools/
# (GET /version, tools/dev-server.js). SKIP_TOOLS_WAIT=1 skips this.
TOOLS_SHA=$(git -C "$ROOT" log -1 --format=%H "$SHA" -- tools)
if [ "${SKIP_TOOLS_WAIT:-0}" != 1 ] && [ -n "$TOOLS_SHA" ]; then
  echo "Waiting for the fill engine ($TOOLS_URL_DEFAULT) to run tools/ from FormStar $(git -C "$ROOT" rev-parse --short "$TOOLS_SHA")..."
  ready=0
  for i in $(seq 1 40); do
    ran=$(curl -fsS --max-time 20 "$TOOLS_URL_DEFAULT/version?t=$(date +%s)" 2>/dev/null | python3 -c 'import json,sys
try: print(json.load(sys.stdin).get("formstar") or "unknown")
except Exception: print("")' || true)
    if [ "$ran" = unknown ]; then echo "  the fill engine doesn't say which commit it runs (RENDER_GIT_COMMIT unset); not waiting."; ready=1; break; fi
    # Render suspended it (December 31, 2026: the workspace's free hours ran out): the live site sends fills to the
    # Mac's fallback engine, which runs this checkout's tools/ (newer than any commit), so the site may go ahead.
    if curl -sS -o /dev/null -D - --max-time 20 "$TOOLS_URL_DEFAULT/version" 2>/dev/null | grep -qi '^x-render-routing: *suspend' \
      && curl -fsS --max-time 20 "$FALLBACK_TOOLS_URL_DEFAULT/version?t=$(date +%s)" 2>/dev/null | grep -q '"engine":"mac-fallback"'; then
      echo "  the fill engine on Render is suspended; the Mac's fallback engine ($FALLBACK_TOOLS_URL_DEFAULT) answers, and it runs this checkout's tools/."; ready=1; break
    fi
    if [ -n "$ran" ] && git -C "$ROOT" cat-file -e "$ran^{commit}" 2>/dev/null && git -C "$ROOT" merge-base --is-ancestor "$TOOLS_SHA" "$ran"; then
      echo "  the fill engine runs FormStar $(git -C "$ROOT" rev-parse --short "$ran")."; ready=1; break
    fi
    sleep 30
  done
  if [ "$ready" != 1 ]; then
    echo "The fill engine still doesn't run FormStar $(git -C "$ROOT" rev-parse --short "$TOOLS_SHA")'s tools/ after 20 minutes: check formstar-dochelper's deploy on Render. Not deploying the site (SKIP_TOOLS_WAIT=1 to deploy anyway)." >&2
    exit 1
  fi
fi

git push -q origin main
echo "Pushed $(git rev-parse --short HEAD) to adam01140/blue main. Waiting for $SITE to serve it (Docker builds take several minutes)..."
for i in $(seq 1 60); do
  if curl -fsS --max-time 20 "$SITE/version.json?t=$(date +%s)" 2>/dev/null | grep -q "$SHA" \
    && curl -fsS --max-time 20 "$SITE/auth.js" 2>/dev/null | grep -q "FormStar is public"; then
    echo "$SITE serves FormStar $(git -C "$ROOT" rev-parse --short "$SHA"), public."
    exit 0
  fi
  sleep 30
done
echo "$SITE still serves the old site after 30 minutes: check the service's deploy log on Render." >&2
exit 1
