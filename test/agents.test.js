import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS, AUDITORS, COORDINATOR_SYSTEM } from "../src/agents.js";

test("all required specialist agents are registered", () => {
  assert.deepEqual(Object.keys(AGENTS), [
    "planner",
    "entertainment",
    "learning",
    "weather",
    "projects",
    "ideas",
    "game_developer"
  ]);
});

test("two independent auditors are registered", () => {
  assert.equal(AUDITORS.length, 2);
  assert.notEqual(AUDITORS[0].system, AUDITORS[1].system);
});

test("coordinator prompt names the routing contract", () => {
  assert.match(COORDINATOR_SYSTEM, /agentId/);
  assert.match(COORDINATOR_SYSTEM, /game_developer/);
});
