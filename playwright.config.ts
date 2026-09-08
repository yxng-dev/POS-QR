import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:3217",
    browserName: "chromium",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3217",
    url: "http://127.0.0.1:3217",
    reuseExistingServer: false,
    timeout: 60_000,
    // Never use the project's real Supabase instance in browser tests.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3218",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-publishable-key",
      SUPABASE_SERVICE_ROLE_KEY: "",
    },
  },
});
