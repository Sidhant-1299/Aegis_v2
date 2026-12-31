import test from "node:test";
import assert from "node:assert/strict";
import { repeated } from "../src/json.mjs";

test("repeated keys are found within one object only", () => {
  assert.equal(repeated('{"decision":"HOLD","decision":"SHIP"}'), "decision");
  assert.equal(repeated('{"decision":"HOLD","\\u0064ecision":1}'), "decision");
  assert.equal(repeated('{"a":{"b":1,"b":2}}'), "b");
  assert.equal(repeated('{"a":{"b":1},"b":[{"a":1},{"a":2}]}'), null);
  assert.equal(repeated('{"a":"\\"a\\":{","b":"a","c":["a","a"]}'), null);
  assert.equal(repeated('"text"'), null);
});
