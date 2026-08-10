import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import {
  startPostgresFixture,
  type PostgresFixture,
} from "../support/postgres-fixture";

let fixture: PostgresFixture;
let appServer: ChildProcess;
let baseUrl: string;
let serverOutput = "";

async function reservePort() {
  const server = createServer();
  server.unref();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("无法为浏览器测试分配本地端口");
  }
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

async function waitForApp(url: string) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (appServer.exitCode !== null) {
      throw new Error(`Next 生产服务提前退出：\n${serverOutput}`);
    }
    try {
      const response = await fetch(`${url}/demo`);
      if (response.ok) return;
    } catch {
      // 服务尚未开始监听。
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`等待 Next 生产服务超时：\n${serverOutput}`);
}

async function stopAppServer() {
  if (!appServer || appServer.exitCode !== null) return;
  appServer.kill("SIGTERM");
  await Promise.race([
    once(appServer, "exit"),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  if (appServer.exitCode === null) appServer.kill("SIGKILL");
}

async function expectNoWcagViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations,
    result.violations
      .map(
        (violation) =>
          `${violation.id}: ${violation.help} (${violation.nodes.length})`,
      )
      .join("\n"),
  ).toEqual([]);
}

async function createSandbox(page: Page, mode: "full" | "quick") {
  await page.goto(`${baseUrl}/demo?mode=${mode}`);
  await expect(
    page.getByRole("heading", { name: "同一份确定性数据，两条理解路径。" }),
  ).toBeVisible();
  if (mode === "full") await expectNoWcagViolations(page);

  const selectedMode = page.getByRole("radio", {
    name: mode === "full" ? /完整演示/ : /快速售后/,
  });
  if ((await selectedMode.getAttribute("aria-checked")) !== "true") {
    await selectedMode.click();
  }
  await page.getByRole("button", { name: "继续创建沙箱" }).click();
  await expect(
    page.getByRole("heading", { name: "演示沙箱已就绪" }),
  ).toBeVisible();
  if (mode === "full") await expectNoWcagViolations(page);
  await page.getByRole("button", { name: "进入演示" }).click();
  await expect(page).toHaveURL(/\/sandbox\/[0-9a-f-]+$/);
  return page.url();
}

async function closeJourney(page: Page) {
  const close = page.getByRole("button", { name: "关闭主演示清单" });
  await expect(close).toBeVisible();
  await close.click();
  await expect(close).toBeHidden();
}

test.beforeAll(async () => {
  process.env.TESTCONTAINERS_RYUK_DISABLED = "true";
  fixture = await startPostgresFixture();
  const port = await reservePort();
  baseUrl = `http://127.0.0.1:${port}`;
  appServer = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_DRIVER: "pg",
        DATABASE_URL: fixture.appDatabaseUrl,
        DATABASE_CLEANUP_URL: fixture.cleanupDatabaseUrl,
        SESSION_SECRET: "browser-test-session-secret-with-at-least-32-chars",
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_ENV: "production",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  appServer.stdout?.on("data", (chunk: Buffer) => {
    serverOutput += chunk.toString();
  });
  appServer.stderr?.on("data", (chunk: Buffer) => {
    serverOutput += chunk.toString();
  });
  await waitForApp(baseUrl);
});

test.afterAll(async () => {
  await stopAppServer();
  await fixture?.stop();
});

test("完整主演示从公开入口落到 WL-SAL03，并通过无障碍门禁", async ({
  page,
}) => {
  await createSandbox(page, "full");
  await expect(
    page.getByText("WL-SAL03", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByLabel("导览完成进度")).toContainText("15 步");
  await expectNoWcagViolations(page);
  await page.getByRole("button", { name: /打开步骤 2：/ }).click();
  await expect(page).toHaveURL(/\?screen=WL-ENG04$/);
  await expect(
    page.getByText("WL-ENG04", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /切换当前身份：陈川，工程师/ }),
  ).toBeVisible();
  await expectNoWcagViolations(page);
});

test("快速主演示可关闭导览并继续普通导航", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createSandbox(page, "quick");
  await expect(
    page.getByText("WL-CUS04", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByLabel("导览完成进度")).toContainText("14 步");
  await closeJourney(page);
  await page.getByRole("button", { name: "客户概览" }).click();
  await expect(page).toHaveURL(/\?screen=WL-CUS01$/);
  await expect(
    page.getByText("WL-CUS01", { exact: true }).first(),
  ).toBeVisible();
  await expectNoWcagViolations(page);
});

test("重置原子切换到第二代，并让旧链接统一失效", async ({ page }) => {
  const oldUrl = await createSandbox(page, "full");
  await closeJourney(page);

  await page.locator("[data-sandbox-status-trigger]:visible").first().click();
  await expect(
    page.getByRole("heading", { name: "创建新的沙箱代次" }),
  ).toBeVisible();
  await expectNoWcagViolations(page);
  await page.getByRole("button", { name: "继续确认" }).click();
  await page.getByLabel("确认关键词").fill("RESET");
  await expectNoWcagViolations(page);
  await page.getByRole("button", { name: "确认并重置" }).click();
  await expect(page).not.toHaveURL(oldUrl);
  await expect(page).toHaveURL(/\/sandbox\/[0-9a-f-]+$/);

  await closeJourney(page);
  await page.goto(oldUrl);
  await expect(
    page.getByRole("heading", { name: "演示沙箱不存在或已失效。" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "创建新沙箱" })).toBeVisible();
  await expectNoWcagViolations(page);
});

test("另一沙箱的对象深链在浏览器会话中统一返回 404", async ({ browser }) => {
  const sourceContext = await browser.newContext();
  const sourcePage = await sourceContext.newPage();
  await createSandbox(sourcePage, "full");
  const sourceObjects = await sourcePage.evaluate(async () => {
    const response = await fetch("/api/objects");
    return (await response.json()) as { objects: Array<{ id: string }> };
  });
  expect(sourceObjects.objects.length).toBeGreaterThan(0);
  const sourceObjectId = sourceObjects.objects[0]?.id;
  if (!sourceObjectId) throw new Error("源沙箱没有可用于越权测试的对象");

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await createSandbox(otherPage, "quick");
  const denied = await otherPage.evaluate(async (objectId) => {
    const response = await fetch(`/api/objects/${objectId}`);
    return { status: response.status, body: await response.json() };
  }, sourceObjectId);
  expect(denied).toMatchObject({
    status: 404,
    body: { error: "object_not_found" },
  });

  await otherContext.close();
  await sourceContext.close();
});
