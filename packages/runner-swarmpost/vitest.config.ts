import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "runner-swarmpost",
    include: ["src/**/*.test.ts"],
  },
});
