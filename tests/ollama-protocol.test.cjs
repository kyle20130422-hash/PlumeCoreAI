const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseToolArguments,
  createToolResultMessage,
  isProjectTaskRequest,
  createToolCapabilityTest
} = require("../desktop-app/ollama-protocol.cjs");

test("parses object and JSON string tool arguments", () => {
  assert.deepEqual(parseToolArguments({ path: "src/main.js" }), { path: "src/main.js" });
  assert.deepEqual(parseToolArguments('{"path":"src/main.js"}'), { path: "src/main.js" });
  assert.deepEqual(parseToolArguments(undefined), {});
});

test("rejects malformed and non-object tool arguments", () => {
  assert.throws(() => parseToolArguments("{bad json"), /不是有效 JSON/);
  assert.throws(() => parseToolArguments("[]"), /必須是 JSON 物件/);
  assert.throws(() => parseToolArguments("null"), /必須是 JSON 物件/);
});

test("tool results include the tool name required by Ollama history", () => {
  assert.deepEqual(createToolResultMessage("file_write", "已建立檔案。"), {
    role: "tool",
    tool_name: "file_write",
    content: "已建立檔案。"
  });
});

test("identifies actual project file and feature implementation requests", () => {
  assert.equal(isProjectTaskRequest("請建立 src/main.js 檔案"), true);
  assert.equal(isProjectTaskRequest("直接修改這個專案的登入功能"), true);
  assert.equal(isProjectTaskRequest("What is a JavaScript closure?"), false);
});

test("provides a harmless tool-call capability probe", () => {
  const tool = createToolCapabilityTest();
  assert.equal(tool.function.name, "report_tool_support");
  assert.deepEqual(tool.function.parameters.required, []);
});
