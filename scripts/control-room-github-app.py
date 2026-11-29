#!/usr/bin/env python3
"""Set up the read-only GitHub App for the AiGovOps control room.

Run it on Bob's Mac:  python3 control-room-github-app.py
It opens one local page in the browser and walks through three steps. Bob makes the two
decisions GitHub keeps for a signed-in owner (Create the app, Install it); everything else is
done here. If the app was already created by hand and its key is in Downloads, the script
finds that key and carries on from step 2. The private key is created by GitHub, held in this process's memory, saved to
1Password through the `op` command line tool, and put on the clipboard only when Bob presses
Copy. It is never printed, never sent anywhere else, and never served to the browser.
"""
import base64
import glob
import html
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ORG = "aigovops-foundation"
APP_NAME = "AiGovOps Control Room"
HOME_URL = "https://github.com/aigovops-foundation/aigovops"
FLOOT_URL = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith("https://floot.com/") else ""
PERMISSIONS = {"metadata": "read", "contents": "read", "pull_requests": "read", "checks": "read",
               "statuses": "read", "actions": "read", "issues": "read"}
REPOS = ["aigovops", "aigovops-foundation-site-redesign-June2026-ken-and-bob", "aigovops-library-june-ken-bob",
         "practice", "aigovops-ncw-ai-camp", "aigovops-beacon", "Omni-Rapp-June-2026", "umbrella-govops",
         "aigovops-lantern", "aigovops-vendor-rfi", "how-ai-works", "community-ai-guide-app",
         "aigovops-policy-foundry", "openclaw-installer", "One-ai-Receipt-aigovops-foundation"]
TEST = os.environ.get("CONTROL_ROOM_TEST") == "1"
PBCOPY = os.environ.get("CONTROL_ROOM_PBCOPY", "pbcopy")

S = {"token": secrets.token_urlsafe(18), "app": None, "pem": None, "installation": None, "install_url": "",
     "saved": "", "error": "", "done": False, "notes": [], "key_files": [], "in_1password": False}


def api(method, path, bearer=None):
    req = urllib.request.Request("https://api.github.com" + path, method=method, data=b"" if method == "POST" else None)
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "aigovops-control-room-setup")
    if bearer:
        req.add_header("Authorization", "Bearer " + bearer)
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read().decode() or "null")


def gh_number(path, field):
    """One number from `gh api`, or None when gh is missing, signed out, or refused."""
    if not shutil.which("gh"):
        return None
    run = subprocess.run(["gh", "api", path, "--jq", "." + field], capture_output=True, text=True)
    out = run.stdout.strip()
    return out if run.returncode == 0 and out.isdigit() else None


def gh_json(path):
    """A JSON answer from `gh api`, or None when gh is missing, signed out, or refused."""
    if not shutil.which("gh"):
        return None
    run = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    try:
        return json.loads(run.stdout) if run.returncode == 0 else None
    except ValueError:
        return None


def find_keys():
    """GitHub App key files already in Downloads, oldest first."""
    pattern = os.path.join(os.path.expanduser("~"), "Downloads", "*.private-key*.pem")
    return sorted(glob.glob(pattern), key=os.path.getmtime)


def fingerprint(path):
    """The key's fingerprint as GitHub lists it under Private keys (SHA256 of the public key)."""
    der = subprocess.run(["openssl", "rsa", "-in", path, "-pubout", "-outform", "DER"], capture_output=True)
    if der.returncode != 0:
        return ""
    digest = subprocess.run(["openssl", "dgst", "-sha256", "-binary"], input=der.stdout, capture_output=True)
    return "SHA256:" + base64.b64encode(digest.stdout).decode()


def adopt(paths):
    """Carry on from an app Bob already created by hand: its key file is in Downloads."""
    slug = os.path.basename(paths[0]).split(".")[0]
    made = {"id": 123456, "slug": slug, "html_url": "https://github.com/apps/" + slug, "permissions": dict(PERMISSIONS, issues=None)} if TEST \
        else gh_json("apps/" + slug)
    if not made or not made.get("id"):
        S["error"] = ("Found a key file for the app %s in Downloads, but could not look that app up with the gh tool. "
                      "Run gh auth status, then run this script again." % slug)
        return
    chosen = None
    for path in paths:
        with open(path) as f:
            pem = f.read()
        try:
            if TEST or api("GET", "/app", bearer=app_jwt(made["id"], pem)):
                chosen = (path, pem)
                break
        except Exception:
            continue
    if not chosen:
        S["error"] = "None of the key files in Downloads opens the app %s. Generate a new key on the app's page and run this again." % slug
        return
    S["key_files"], S["pem"], S["app"] = paths, chosen[1], made
    missing = [name for name in PERMISSIONS if not (made.get("permissions") or {}).get(name)]
    if missing:
        S["notes"].append("The app is missing read access to: %s. Add it at https://github.com/organizations/%s/settings/apps/%s/permissions "
                          "or part of the list will read as unknown." % (", ".join(missing).replace("_", " "), ORG, slug))
    prints = {path: fingerprint(path) for path in paths}
    if len(set(prints.values())) > 1:
        S["notes"].append("You generated %d different keys. This setup uses the one whose fingerprint is %s. On the app's page "
                          "(https://github.com/organizations/%s/settings/apps/%s), under Private keys, delete the other."
                          % (len(set(prints.values())), prints[chosen[0]], ORG, slug))
    save_key()
    S["install_url"] = build_install_url(slug)
    threading.Thread(target=watch_for_install, daemon=True).start()


def build_install_url(slug):
    base = "https://github.com/apps/%s/installations/new" % slug
    org_id = gh_number("repos/%s/%s" % (ORG, REPOS[0]), "owner.id")
    ids = [i for i in (gh_number("repos/%s/%s" % (ORG, r), "id") for r in REPOS) if i]
    if not org_id or not ids:
        return base
    query = [("suggested_target_id", org_id)] + [("repository_ids[]", i) for i in ids]
    return base + "/permissions?" + urllib.parse.urlencode(query)


def b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def app_jwt(app_id, pem, now=None):
    """A short-lived token that proves this process holds the app's key (RS256, signed by openssl)."""
    now = int(now or time.time())
    head = b64url(json.dumps({"alg": "RS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64url(json.dumps({"iat": now - 30, "exp": now + 540, "iss": str(app_id)}, separators=(",", ":")).encode())
    folder = tempfile.mkdtemp(prefix="control-room-")
    key_path = os.path.join(folder, "key.pem")
    try:
        fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(pem)
        run = subprocess.run(["openssl", "dgst", "-sha256", "-sign", key_path], input=(head + "." + body).encode(),
                             capture_output=True)
        if run.returncode != 0:
            raise RuntimeError("openssl could not sign: " + run.stderr.decode()[:200])
        return head + "." + body + "." + b64url(run.stdout)
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def save_key():
    """Keep the key in 1Password. Without the op tool, fall back to a private file in Downloads."""
    app, pem = S["app"], S["pem"]
    if shutil.which("op") and not TEST:
        item = {"title": "GitHub App: " + APP_NAME, "category": "SECURE_NOTE", "fields": [
            {"id": "notesPlain", "type": "STRING", "purpose": "NOTES", "label": "notesPlain",
             "value": "Read-only GitHub App for the control room, created %s by the setup script. %s" % (
                 time.strftime("%Y-%m-%d"), app.get("html_url", ""))},
            {"id": "app_id", "label": "app id", "type": "STRING", "value": str(app["id"])},
            {"id": "private_key", "label": "private key", "type": "CONCEALED", "value": pem}]}
        run = subprocess.run(["op", "item", "create", "-"], input=json.dumps(item), capture_output=True, text=True)
        if run.returncode == 0:
            S["saved"] = "Saved in 1Password as “GitHub App: %s”." % APP_NAME
            S["in_1password"] = True
            return
        S["error"] = "1Password did not take the key (%s). " % (run.stderr.strip().splitlines() or ["no reason given"])[-1][:160]
    if S["key_files"]:
        S["saved"] = "The key is still in Downloads. Drag one copy into 1Password, then delete both."
        return
    path = os.path.join(os.path.expanduser("~"), "Downloads", "aigovops-control-room.private-key.pem")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(pem)
    S["saved"] = "The key is in your Downloads folder as aigovops-control-room.private-key.pem. Drag it into 1Password, then delete the file."


def watch_for_install():
    """Ask GitHub, as the app, whether it has been installed yet."""
    while not S["installation"] and not S["done"]:
        try:
            found = [{"id": 424242}] if TEST else api("GET", "/app/installations", bearer=app_jwt(S["app"]["id"], S["pem"]))
            if found:
                S["installation"] = str(found[0]["id"])
                return
        except Exception as err:  # keep trying: the app may be seconds old
            S["error"] = "Still waiting for GitHub (%s)." % str(err)[:120]
        time.sleep(3)


def copy(text):
    subprocess.run([PBCOPY], input=text.encode(), check=False)


def step():
    return 1 if not S["app"] else 2 if not S["installation"] else 3


CSS = """body{margin:0;background:#FAF7F0;color:#1E2A22;font:18px/1.5 -apple-system,'Source Sans 3',sans-serif}
main{max-width:640px;margin:0 auto;padding:40px 20px}h1{font:600 34px/1.1 Georgia,serif;margin:0 0 6px}
p{margin:10px 0}.muted{color:#5C675E}.step{border-top:1px solid #E2D9C3;padding:20px 0}
.step.off{opacity:.45}.btn,button{display:inline-block;font:600 18px/1.2 inherit;min-height:52px;padding:14px 22px;margin:6px 8px 6px 0;
border-radius:10px;border:2px solid #2E7D4F;background:#2E7D4F;color:#FFFDF8;text-decoration:none;cursor:pointer}
button.plain,.btn.plain{background:#FFFDF8;color:#1E2A22;border-color:#E2D9C3}.ok{color:#1D7A70;font-weight:600}.warn{color:#9A5B00}"""


def page():
    now, t = step(), S["token"]
    manifest = json.dumps({"name": APP_NAME, "url": HOME_URL,
                           "description": "Reads what is waiting on a founder for the control room. Read-only.",
                           "hook_attributes": {"url": HOME_URL, "active": False},
                           "redirect_url": "http://localhost:%d/created" % S["port"], "public": False,
                           "default_events": [], "default_permissions": PERMISSIONS})
    out = ["<!DOCTYPE html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>",
           "<title>Control room: GitHub setup</title><style>%s</style><main><h1>Control room: GitHub setup</h1>" % CSS,
           "<p class='muted'>Three steps. You click; this page does the rest. Nothing here can change code: the app only reads.</p>"]
    if S["error"]:
        out.append("<p class='warn'>%s</p>" % html.escape(S["error"]))

    out.append("<section class='step%s'><h2>1. Create the app</h2>" % ("" if now == 1 else " off"))
    if now == 1:
        out.append("<p>GitHub shows a page with one green button. Press it.</p>"
                   "<form method='post' action='https://github.com/organizations/%s/settings/apps/new?state=%s'>"
                   "<input type='hidden' name='manifest' value='%s'><button type='submit'>Create the app on GitHub</button></form>"
                   % (ORG, t, html.escape(manifest, quote=True)))
    else:
        out.append("<p class='ok'>Done: app number %s%s. %s</p>" % (html.escape(str(S["app"]["id"])),
                   " (the one you already created)" if S["key_files"] else "", html.escape(S["saved"])))
        for note in S["notes"]:
            out.append("<p class='warn'>%s</p>" % html.escape(note))
    out.append("</section>")

    out.append("<section class='step%s'><h2>2. Install it on the Foundation's repositories</h2>" % ("" if now == 2 else " off"))
    if now == 2:
        picked = "/permissions?" in S["install_url"]
        out.append("<p>%s Then press Install. This page moves on by itself.</p><a class='btn' target='_blank' rel='noreferrer' href='%s'>Open the install page</a>"
                   % ("The fifteen estate repositories are already ticked; check that Investor Plan is not." if picked
                      else "Choose “Only select repositories” and tick everything except Investor Plan.",
                      html.escape(S["install_url"], quote=True)))
    elif now == 3:
        out.append("<p class='ok'>Done: installation number %s.</p>" % html.escape(S["installation"]))
    out.append("</section>")

    out.append("<section class='step%s'><h2>3. Hand the three values to Floot</h2>" % ("" if now == 3 else " off"))
    if now == 3 and not S["done"]:
        out.append("<p>Open Floot's form, then for each box press its button here and paste with ⌘V.</p>"
                   + ("<a class='btn' target='_blank' rel='noreferrer' href='%s'>Open Floot's secure form</a><p>" % html.escape(FLOOT_URL, quote=True)
                      if FLOOT_URL else "<p class='muted'>Open the Floot link Claude gave you in the chat.</p><p>"))
        for what, label in (("id", "Copy App ID"), ("installation", "Copy Installation ID"), ("key", "Copy private key")):
            out.append("<button class='plain' type='button' onclick=\"send('copy/%s',this)\">%s</button>" % (what, label))
        out.append("</p><p class='muted' id='said'>The private key is copied as one long line so it fits a single box. That is expected.</p>"
                   "")
        if S["key_files"] and S["in_1password"]:
            out.append("<button class='plain' type='button' onclick=\"send('trash',this)\">Move the %d key file(s) in Downloads to the Trash</button>" % len(S["key_files"]))
        out.append("<button type='button' onclick=\"send('finish',this)\">Finish and clear the clipboard</button>")
    elif S["done"]:
        out.append("<p class='ok'>All set. The clipboard is cleared. Go back to Claude and say “done”.</p>")
    out.append("</section>")
    out.append("<script>var T=%s,N=%d;function send(p,b){fetch('/'+p+'?t='+T,{method:'POST'}).then(function(r){return r.text()})"
               ".then(function(x){var s=document.getElementById('said');if(s)s.textContent=x;if(p==='finish')location.reload()})}"
               "setInterval(function(){fetch('/status?t='+T).then(function(r){return r.json()}).then(function(j){if(j.step!==N)location.reload()})},2500)</script></main></html>"
               % (json.dumps(t), now))
    return "".join(out)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # no request log: query strings carry the one-time code
        pass

    def reply(self, body, kind="text/html; charset=utf-8", status=200, location=None):
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if location:
            self.send_header("Location", location)
        self.end_headers()
        self.wfile.write(data)

    def parts(self):
        url = urllib.parse.urlparse(self.path)
        return url.path, dict(urllib.parse.parse_qsl(url.query))

    def do_GET(self):
        path, q = self.parts()
        if path == "/":
            return self.reply(page())
        if path == "/status" and q.get("t") == S["token"]:
            return self.reply(json.dumps({"step": step()}), "application/json")
        if path == "/created":
            if q.get("state") != S["token"] or not q.get("code") or S["app"]:
                return self.reply("This link is not from this setup run.", "text/plain", 400)
            try:
                made = ({"id": 123456, "slug": "aigovops-control-room", "html_url": "https://github.com/apps/aigovops-control-room",
                         "pem": os.environ.get("CONTROL_ROOM_TEST_PEM", "TEST")} if TEST
                        else api("POST", "/app-manifests/%s/conversions" % urllib.parse.quote(q["code"], safe="")))
                S["pem"] = made.pop("pem")
                for secret in ("client_secret", "webhook_secret"):
                    made.pop(secret, None)
                S["app"], S["error"] = made, ""
                save_key()
                S["install_url"] = build_install_url(made["slug"])
                threading.Thread(target=watch_for_install, daemon=True).start()
            except Exception as err:
                S["error"] = "GitHub did not hand over the new app (%s). Close this page and run the script again." % str(err)[:160]
            return self.reply("", status=303, location="/")
        self.reply("Not found.", "text/plain", 404)

    def do_POST(self):
        path, q = self.parts()
        if q.get("t") != S["token"] or step() != 3:
            return self.reply("Not allowed.", "text/plain", 403)
        if path == "/copy/id":
            copy(str(S["app"]["id"]))
            return self.reply("App ID copied. Paste it into GITHUB_APP_ID.", "text/plain")
        if path == "/copy/installation":
            copy(S["installation"])
            return self.reply("Installation ID copied. Paste it into GITHUB_APP_INSTALLATION_ID.", "text/plain")
        if path == "/copy/key":
            copy(base64.b64encode(S["pem"].encode()).decode())
            return self.reply("Private key copied as one line. Paste it into GITHUB_APP_PRIVATE_KEY.", "text/plain")
        if path == "/trash":
            if not S["in_1password"]:
                return self.reply("Not moved: the key is not in 1Password yet.", "text/plain")
            bin_dir = os.path.join(os.path.expanduser("~"), ".Trash")
            for found in S["key_files"]:
                if os.path.exists(found):
                    shutil.move(found, os.path.join(bin_dir, "%d-%s" % (int(time.time()), os.path.basename(found))))
            S["key_files"] = [f for f in S["key_files"] if os.path.exists(f)]
            return self.reply("Key files moved to the Trash. The key is in 1Password.", "text/plain")
        if path == "/finish":
            copy("")
            S["done"] = True
            S["pem"] = None
            threading.Timer(4, lambda: os._exit(0)).start()
            return self.reply("Finished.", "text/plain")
        self.reply("Not found.", "text/plain", 404)


def main():
    server = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("CONTROL_ROOM_PORT", "0"))), Handler)
    S["port"] = server.server_address[1]
    url = "http://localhost:%d/" % S["port"]
    print("Control room setup is open in your browser: " + url)
    print("Leave this window alone; it closes itself when you press Finish (or after an hour).")
    threading.Timer(3600, lambda: os._exit(0)).start()
    found = find_keys()
    if found:
        print("Found %d GitHub App key file(s) in Downloads: carrying on from the app you already created." % len(found))
        adopt(found)
    if not TEST:
        webbrowser.open(url)
    server.serve_forever()


if __name__ == "__main__":
    main()
