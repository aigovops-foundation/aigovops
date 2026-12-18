// aigovops#56: a `pages` run must deploy when the artifact listing lags the upload, and a re-run
// of a failed `pages` run must deploy too. Artifacts persist across attempts of one run, so the
// upload and every deploy have to share one per-attempt name, and a deploy that finds no artifact
// is retried once after a short wait. Same contract as the Library's test for aigovops#53.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const readWorkflow = (name) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
const workflow = readWorkflow("pages");
const PER_ATTEMPT = '"github-pages-${{ github.run_attempt }}"';

const steps = workflow.split(/\n(?=      - | {0,5}\S)/).filter((s) => s.startsWith("      - "));
const uses = (action) => steps.filter((s) => s.includes(`uses: actions/${action}@`));

test("the upload names its artifact per attempt", () => {
  const upload = uses("upload-pages-artifact");
  assert.equal(upload.length, 1);
  assert.ok(upload[0].includes(`name: ${PER_ATTEMPT}`), upload[0]);
});

test("every deploy reads that same per-attempt artifact", () => {
  const deploys = uses("deploy-pages");
  assert.equal(deploys.length, 2, "one deploy and one retry");
  for (const d of deploys) assert.ok(d.includes(`artifact_name: ${PER_ATTEMPT}`), d);
});

test("no Pages step falls back to the default github-pages artifact name", () => {
  for (const s of [...uses("upload-pages-artifact"), ...uses("deploy-pages")]) {
    assert.doesNotMatch(s, /(name|artifact_name):\s*"?github-pages"?\s*([,}\n]|$)/, s);
  }
});

test("the upload comes before both deploys", () => {
  const at = (s) => steps.indexOf(s);
  const [upload] = uses("upload-pages-artifact");
  for (const d of uses("deploy-pages")) assert.ok(at(upload) < at(d), "upload first");
});

test("a failed first deploy is retried once after a wait, and only then", () => {
  const [first, retry] = uses("deploy-pages");
  assert.match(first, /id: deploy\n/);
  assert.match(first, /continue-on-error: true/);
  assert.doesNotMatch(first, /\n\s+if:/, "the first deploy always runs");
  assert.match(retry, /id: deploy-retry\n/);
  assert.match(retry, /if: steps\.deploy\.outcome == 'failure'/);
  assert.doesNotMatch(retry, /continue-on-error/, "a second failure must fail the job");
  const wait = steps[steps.indexOf(retry) - 1];
  assert.match(wait, /if: steps\.deploy\.outcome == 'failure'/);
  assert.match(wait, /run: sleep \d+/);
  assert.equal(steps.indexOf(wait), steps.indexOf(first) + 1, "nothing runs between the deploy and its wait");
});

test("the environment URL comes from whichever deploy ran", () => {
  assert.match(workflow, /url: "\$\{\{ steps\.deploy\.outputs\.page_url \|\| steps\.deploy-retry\.outputs\.page_url \}\}"/);
});

test("Pages accepts bot dispatches but uploads and deploys only from main", () => {
  assert.match(workflow, /^  workflow_dispatch:/m);
  const guard = "if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request'";
  assert.ok(uses("upload-pages-artifact")[0].includes(guard));
  assert.ok(workflow.includes(`  deploy:\n    ${guard}`));
});

test("site writers dispatch main Pages only after a successful changed push", () => {
  const dispatch = readWorkflow("site-dispatch-pages");
  assert.match(dispatch, /^  workflow_call:/m);
  assert.match(dispatch, /actions: write/);
  assert.match(dispatch, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(dispatch, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(dispatch, /gh workflow run pages\.yml --ref main/);
  for (const [name, job] of [["publish-content", "publish"], ["fetch-linkedin-posts", "fetch"], ["next-meeting", "refresh"]]) {
    const writer = readWorkflow(`site-${name}`);
    assert.match(writer, /if: github\.ref == 'refs\/heads\/main'/);
    assert.match(writer, /changed: \$\{\{ steps\.commit\.outputs\.changed \}\}/);
    assert.match(writer, /git push[\s\S]*?echo "changed=true" >> "\$GITHUB_OUTPUT"/);
    assert.ok(writer.includes(`needs: ${job}\n    if: needs.${job}.outputs.changed == 'true'`));
    assert.match(writer, /uses: \.\/\.github\/workflows\/site-dispatch-pages\.yml/);
  }
});

test("IndexNow follows successful main Pages runs, not PR or publisher runs", () => {
  const indexnow = readWorkflow("site-indexnow");
  assert.match(indexnow, /workflows: \[pages\]\n    types: \[completed\]\n    branches: \[main\]/);
  assert.doesNotMatch(indexnow, /^  (pull_request|push):/m);
  assert.match(indexnow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(indexnow, /github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(indexnow, /github\.event\.workflow_run\.event == 'push' \|\| github\.event\.workflow_run\.event == 'workflow_dispatch'/);
  assert.match(indexnow, /ref: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/);
});

test("IndexNow diffs site/sitemap.xml against an earlier revision", (t) => {
  const root = mkdtempSync(join(tmpdir(), "indexnow-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, "site");
  mkdirSync(join(site, "scripts"), { recursive: true });
  const script = join(site, "scripts", "indexnow.py");
  writeFileSync(script, readFileSync(new URL("../site/scripts/indexnow.py", import.meta.url)));
  const sitemap = (...entries) => `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map(
    ([page, date]) => `<url><loc>https://www.aigovops-foundation.com/${page}</loc><lastmod>${date}</lastmod></url>`
  ).join("")}</urlset>`;
  const sitemapPath = join(site, "sitemap.xml");
  const key = "00000000000000000000000000000000";
  writeFileSync(join(site, `${key}.txt`), key);
  const unchanged = ["unchanged.html", "2026-12-01"];
  writeFileSync(sitemapPath, sitemap(unchanged, ["updated.html", "2026-12-01"]));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("add", "site/sitemap.xml");
  git("-c", "user.name=Tests", "-c", "user.email=tests@example.test", "commit", "-qm", "Baseline");
  writeFileSync(sitemapPath, sitemap(unchanged, ["updated.html", "2026-12-02"], ["new.html", "2026-12-02"]));
  const result = execFileSync("python3", [script, "--changed-since", "HEAD", "--dry-run"], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(result).urlList, [
    "https://www.aigovops-foundation.com/new.html",
    "https://www.aigovops-foundation.com/updated.html",
  ]);
});
