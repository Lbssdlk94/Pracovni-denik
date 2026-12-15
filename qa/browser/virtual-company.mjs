import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import worker from "../../apps/work-diary/dist/server/index.js";
import { environment } from "../../apps/work-diary/tests/fixtures.mjs";

// End-to-end version of test-guided-workflow-v095-browser.mjs, run on fresh in-memory D1/R2 fixtures.
import { chromium, webkit } from "playwright";
import { fileURLToPath } from "node:url";
const engine = process.argv[2] || "chromium";
assert(["chromium", "webkit"].includes(engine));
const out = fileURLToPath(
  new URL("../../.qa/browser/" + engine, import.meta.url),
);
process.chdir(
  fileURLToPath(new URL("../../apps/work-diary/", import.meta.url)),
);
const owner = { id: "qa-owner", email: "owner@qa.test" },
  tech = { id: "qa-lubos", email: "lubos@qa.test" },
  headers = {
    "x-workspace-client-version": "shared-directory-v1",
    "x-work-time-client": "v1",
    "x-zavlahy-request": "1",
  },
  auth = (person) => ({
    "oai-authenticated-user-id": person.id,
    "oai-authenticated-user-email": person.email,
  });
let server, managerServer, browser, workerPage, managerPage;
const errors = [],
  tap = [];
const log = (...v) => console.log(...v);
const env = environment();
env.BUCKET.list = async ({ prefix }) => ({
  objects: [...env.objects.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, data]) => ({ key, size: data.byteLength })),
  truncated: false,
});
globalThis.fetch = async () => {
  throw new Error("External network denied");
};
try {
  mkdirSync(out, { recursive: true });
  env.TEAM_OWNER_EMAIL = owner.email;
  const db = env.DB;
  const dispatchFetch = (url, options) =>
    worker.fetch(new Request(url, options), env, {
      waitUntil: (promise) => promise.catch((e) => errors.push(e.message)),
    });
  const call = async (path, method = "GET", value, person = owner) => {
    const r = await dispatchFetch("http://test.local" + path, {
      method,
      headers: {
        ...headers,
        ...auth(person),
        "content-type": "application/json",
      },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
    });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  await call("/api/me");
  await call("/api/invitations", "POST", { email: tech.email, role: "worker" });
  await call("/api/me", "GET", undefined, tech);
  await db
    .prepare("UPDATE members SET name=? WHERE user_id=?")
    .bind("Luboš Test", tech.id)
    .run();
  await db
    .prepare(
      "INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .bind(
      JSON.stringify({
        googleDrive: false,
        drivePhotos: false,
        protocolPhotos: false,
        location: false,
        offline: false,
      }),
    )
    .run();
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Prague",
  }).format(new Date());
  await call("/api/jobs/qa-service", "PUT", {
    version: 0,
    title: "TEST – servis závlahy",
    description:
      "Vyčistit filtr, zkontrolovat sekce, otestovat funkci. Pouze test.",
    jobType: "service",
    assignedTo: tech.id,
    status: "planned",
    dueDate: today,
    plannedStart: "08:00",
    estimatedMinutes: 90,
    address: "Testovací 1",
  });
  await call("/api/jobs/qa-realization", "PUT", {
    version: 0,
    title: "TEST – realizace závlahy",
    description: "Připravit trasu a další postup.",
    jobType: "installation",
    assignedTo: tech.id,
    status: "planned",
    dueDate: today,
    plannedStart: "10:00",
    estimatedMinutes: 90,
  });
  await call(
    "/api/checklists/completion-rules?discipline=irrigation&jobType=service",
    "PUT",
    { version: 0, required: ["time", "report"] },
  );
  async function serve(person) {
    let s = createServer(async (req, res) => {
      try {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const r = await dispatchFetch(
          "http://127.0.0.1:" + s.address().port + req.url,
          {
            method: req.method,
            headers: { ...req.headers, ...headers, ...auth(person) },
            ...(["GET", "HEAD"].includes(req.method)
              ? {}
              : { body: Buffer.concat(chunks) }),
          },
        );
        if (req.method !== "GET" && req.url.startsWith("/api/jobs"))
          log("UI write", person.id, req.method, req.url, r.status);
        if (r.status >= 500)
          errors.push(req.method + " " + req.url + " " + r.status);
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) {
        res.statusCode = 500;
        res.end(e.message);
      }
    });
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    return s;
  }
  server = await serve(tech);
  managerServer = await serve(owner);
  browser = await { chromium, webkit }[engine].launch({
    headless: true,
    executablePath:
      engine === "chromium" ? process.env.QA_CHROMIUM_PATH : undefined,
  });
  async function pageFor(s, width) {
    const base = "http://127.0.0.1:" + s.address().port,
      ctx = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: width < 500,
        hasTouch: width < 500,
        timezoneId: "Europe/Prague",
        locale: "cs-CZ",
        serviceWorkers: "block",
      }),
      p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    if (width < 500) workerPage = p;
    else managerPage = p;
    log("Open", engine, width);
    await p.goto(base);
    await p.locator(".shell").waitFor();
    await p.waitForTimeout(650);
    if (await p.locator("[data-device-later]").isVisible())
      await p.locator("[data-device-later]").click();
    await p.waitForTimeout(1200);
    const exception = p.locator(".device-permission-exception summary");
    if (await exception.isVisible()) {
      await exception.click();
      await p
        .locator("[data-device-exception] select")
        .selectOption({ index: 1 });
      await p.locator("[data-device-exception] button").click();
      await exception.waitFor({ state: "hidden" });
    }
    if (await p.locator("#release-notes[open]").isVisible())
      await p.locator("#release-notes footer button").click();
    return p;
  }
  workerPage = await pageFor(server, 390);
  const checkWidth = async (p, label) => {
    log(label);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 2,
      ),
      label + " overflows viewport",
    );
  };
  const click = async (p, selector, label) => {
    const l = p.locator(selector).first();
    await l.waitFor({ state: "visible" });
    tap.push(label);
    await l.click();
  };
  const job = async (id, person = tech) =>
    (await call("/api/jobs/" + id, "GET", undefined, person)).job;
  const detail = async (p, id) => {
    const tile = p.locator('[data-overview-job="' + id + '"]:visible').first();
    if (await tile.isVisible()) await tile.click();
    else {
      await click(p, '[data-page="jobs"]:visible', "Zakázky");
      await click(p, '[data-jobs-view="list"]:visible', "Seznam");
      await click(p, '[data-job-open="' + id + '"]:visible', "Detail");
      if (await p.locator("[data-side-full]").isVisible())
        await p.locator("[data-side-full]").click();
    }
    await p.locator('#modal [data-detail-job="' + id + '"]').waitFor();
  };
  await detail(workerPage, "qa-service");
  await workerPage.locator(".job-guide").waitFor();
  assert(
    await workerPage
      .locator(".job-guide")
      .innerText()
      .then((t) => t.includes("Průvodce zakázkou") && t.includes("Materiál")),
  );
  assert.equal(
    await workerPage.locator(".job-guide-more").getAttribute("open"),
    null,
  );
  await checkWidth(workerPage, "01-plan");
  await click(
    workerPage,
    "#modal .sticky-action-bar [data-job-depart]",
    "Vyjíždíme",
  );
  await workerPage
    .locator("#travel-attendance, #job-departure-form")
    .first()
    .waitFor({ state: "visible" });
  if (await workerPage.locator("#travel-attendance").isVisible()) {
    await checkWidth(workerPage, "02-arrival-attendance");
    await click(workerPage, "#travel-attendance button", "Zaznamenat příchod");
  }
  await workerPage.locator("#job-departure-form").waitFor();
  await workerPage.locator("#job-arrival-time").fill(
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Prague",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(Date.now() + 15 * 60000)),
  );
  await checkWidth(workerPage, "03-departure");
  await click(
    workerPage,
    "#job-departure-form [type=submit]",
    "Potvrdit odjezd",
  );
  await workerPage.locator("#modal [data-detail-job=qa-service]").waitFor();
  await workerPage.getByRole("button", { name: "Jsem na místě" }).waitFor();
  await checkWidth(workerPage, "04-travel");
  await workerPage.waitForTimeout(900);
  await click(
    workerPage,
    "#modal .sticky-action-bar [data-job-progress]",
    "Začít práci",
  );
  await workerPage.locator("[data-arrival-form]").waitFor();
  await workerPage
    .locator("[data-arrival-form] [type=submit]:enabled")
    .waitFor();
  assert.equal(await workerPage.locator("[name=worker]:visible").count(), 0);
  assert.equal(await workerPage.locator("[name=worker]").isChecked(), true);
  await checkWidth(workerPage, "05-arrival");
  await click(
    workerPage,
    "[data-arrival-form] [type=submit]",
    "Začít práci potvrdit",
  );
  await workerPage.locator("#modal [data-detail-job=qa-service]").waitFor();
  await workerPage
    .locator("#modal")
    .getByRole("button", { name: "Zapsat práci" })
    .waitFor();
  await checkWidth(workerPage, "06-in-progress");
  assert.equal((await job("qa-service")).myTime?.active?.kind, "work");
  await workerPage.waitForTimeout(900);
  const pause = workerPage
    .locator(".job-guide")
    .getByRole("button", { name: "Pauza", exact: true });
  {
    await pause.click();

    await checkWidth(workerPage, "07-pause");

    const resume = workerPage
      .locator(".job-guide")
      .getByRole("button", { name: "Pokračovat", exact: true });
    await resume.waitFor({ state: "visible" });
    assert.equal((await job("qa-service")).myTime?.active?.kind, "break");
    await resume.click();
    await pause.waitFor();
    assert.equal((await job("qa-service")).myTime?.active?.kind, "work");
  }
  await workerPage.waitForTimeout(900);
  await click(
    workerPage,
    "#modal .sticky-action-bar [data-job-progress]",
    "Ukončit dnešní práci",
  );
  await workerPage.locator("#job-closeout-form").waitFor();
  await checkWidth(workerPage, "08-closeout1");
  await workerPage.locator("[name=outcome]").selectOption("finished");
  await click(workerPage, "[data-closeout-next]", "Pokračovat 1");
  assert.equal(await workerPage.locator("[name=percent]").isVisible(), false);
  assert.equal(await workerPage.locator("[name=percent]").inputValue(), "100");
  await workerPage
    .locator("#job-closeout-form [name=work]")
    .fill("TEST – filtr vyčištěn a sekce zkontrolovány.");
  await checkWidth(workerPage, "09-closeout2");
  await click(workerPage, "[data-closeout-next]", "Pokračovat 2");
  await workerPage
    .getByText("Výkaz právě vyplňujete", { exact: true })
    .waitFor();
  await checkWidth(workerPage, "10-closeout3");
  assert.equal(
    await workerPage.locator("[data-closeout-route]:visible").count(),
    3,
  );
  await workerPage.locator("[data-closeout-route=payments]").click();
  await workerPage
    .getByRole("button", { name: "Zpět na dokončení práce" })
    .waitFor();
  await workerPage
    .getByRole("button", { name: "Zpět na dokončení práce" })
    .click();
  await workerPage
    .locator("#job-closeout-form [type=submit]")
    .waitFor({ state: "visible" });
  assert.equal(
    await workerPage.locator("#job-closeout-form [name=work]").inputValue(),
    "TEST – filtr vyčištěn a sekce zkontrolovány.",
  );
  log("DIRECT PAYMENT RETURN preserved draft");
  await click(workerPage, "#job-closeout-form [type=submit]", "Předat výkaz");
  await workerPage.waitForFunction(
    () => !document.querySelector("#job-closeout-form"),
  );
  let co = await call("/api/jobs/qa-service/closeout", "GET", undefined, tech);
  assert.equal(co.entries[0].state, "pending");
  assert.equal((await job("qa-service")).status, "in_progress");
  assert(
    !!(
      await call(
        "/api/attendance?month=" + today.slice(0, 7),
        "GET",
        undefined,
        tech,
      )
    ).activeShift,
  );
  await workerPage.context().close();
  workerPage = undefined;
  managerPage = await pageFor(managerServer, 1440);
  await managerPage.locator(".shell").waitFor();
  await detail(managerPage, "qa-service");
  await managerPage
    .locator("[data-review][data-state=approved]")
    .waitFor({ state: "attached" });
  const review = managerPage
    .locator("[data-review][data-state=approved]")
    .first();
  await managerPage.locator("[data-job-review-next]").click();
  assert(await review.isVisible());
  assert.equal(
    await review.evaluate((b) => getComputedStyle(b).backgroundColor),
    "rgb(23, 104, 63)",
  );
  const returnButton = managerPage
    .locator("[data-review][data-state=returned]")
    .first();
  assert.equal(
    await returnButton.evaluate((b) => getComputedStyle(b).backgroundColor),
    "rgb(255, 240, 217)",
  );
  await returnButton.click();
  assert(await managerPage.locator("[data-review-note]").first().isVisible());
  assert.equal(
    (await call("/api/jobs/qa-service/closeout")).entries[0].state,
    "pending",
  );
  await checkWidth(managerPage, "11-manager-review");
  await review.click();

  await managerPage
    .locator(".approval-panel")
    .getByRole("button", { name: "Dokončit zakázku" })
    .waitFor({ state: "visible" });
  assert.equal(
    (await call("/api/jobs/qa-service/closeout")).entries[0].state,
    "approved",
  );
  await managerPage
    .locator(".approval-panel")
    .getByRole("button", { name: "Dokončit zakázku" })
    .click();
  await managerPage.locator("#job-status").waitFor();
  assert.equal(await managerPage.locator("#job-status").inputValue(), "done");
  await managerPage.waitForTimeout(900);
  await checkWidth(managerPage, "12-manager-finish");
  const submit = managerPage.locator("#job-status-form [type=submit]");
  assert(
    await submit.isEnabled(),
    await managerPage.locator("[data-status-checklist]").innerText(),
  );
  await Promise.all([
    managerPage.waitForResponse(
      (r) =>
        r.url().endsWith("/api/jobs/qa-service/status") &&
        r.request().method() === "PATCH" &&
        r.ok(),
    ),
    submit.click(),
  ]);
  await managerPage.locator("#job-status-form").waitFor({ state: "hidden" });
  assert.equal((await job("qa-service", owner)).status, "done");
  log("FINAL UI JOB", "done");
  const created = await call(
    "/api/jobs/qa-realization/forms",
    "POST",
    {
      id: "qa-working",
      templateId: "working",
      documentSystem: 2,
      operationId: crypto.randomUUID(),
    },
    tech,
  );
  const doc = created.documents.find((d) => d.id === "qa-working");
  await call(
    "/api/jobs/qa-realization/forms/qa-working",
    "PUT",
    {
      version: doc.version,
      sourceVersion: doc.sourceVersion,
      operationId: crypto.randomUUID(),
      answers: doc.answers,
      submit: true,
    },
    tech,
  );
  if (await managerPage.locator("#modal[open]").isVisible())
    await managerPage.locator("#modal [data-close]").click();
  await click(managerPage, '[data-page="forms"]:visible', "Výkazy a protokoly");
  await click(managerPage, "[data-doc-pending]", "Čeká na schválení");
  await managerPage.setViewportSize({ width: 390, height: 844 });
  await click(
    managerPage,
    '[data-doc-open="qa-realization:qa-working"]',
    "Zkontrolovat výkaz",
  );
  const docApprove = managerPage.locator(
    ".document-approval [data-document-action=approve]",
  );
  await docApprove.waitFor();
  assert(await docApprove.isVisible());
  assert.equal(
    await docApprove.evaluate((b) => getComputedStyle(b).backgroundColor),
    "rgb(23, 104, 63)",
  );
  await checkWidth(managerPage, "13-document-review");
  managerPage.removeAllListeners("dialog");
  managerPage.once("dialog", (d) => d.dismiss());
  await docApprove.click();
  assert(await docApprove.isVisible());
  assert.equal(
    (await call("/api/jobs/qa-realization/forms")).documents.find(
      (d) => d.id === "qa-working",
    ).reviewState,
    "submitted",
  );
  managerPage.once("dialog", (d) => d.accept());
  await docApprove.click();
  await managerPage.waitForFunction(
    () => !document.querySelector("#modal[open]"),
  );
  assert.equal(
    (await call("/api/jobs/qa-realization/forms")).documents.find(
      (d) => d.id === "qa-working",
    ).reviewState,
    "approved",
  );
  assert.equal(
    await managerPage.locator("[data-doc-state]").inputValue(),
    "submitted",
  );
  log("DOCUMENT UI APPROVED", "approved");
  log("UI clicks", tap.length, JSON.stringify(tap));
  assert.deepEqual(errors, []);
  log("PAGE ERRORS", errors);
} catch (e) {
  console.error("UI ERROR", e);
  for (const [p, label] of [
    [workerPage, "worker"],
    [managerPage, "manager"],
  ])
    if (p) {
      try {
        console.log(label, p.url());
        await p.screenshot({ path: out + "/failure-" + label + ".png" });
      } catch {}
    }
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const s of [server, managerServer])
    if (s)
      await new Promise((r) => {
        s.close(r);
        s.closeAllConnections();
      });
  env.sqlite.close();
}
