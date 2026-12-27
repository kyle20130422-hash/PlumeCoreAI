function parseToolArguments(value) {
  if (value === undefined || value === null || value === "") return {};
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw new Error("模型回傳的工具參數不是有效 JSON。");
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("模型回傳的工具參數格式不正確，必須是 JSON 物件。");
  }
  return parsed;
}

function createToolResultMessage(toolName, content) {
  const name = String(toolName || "").trim();
  if (!name) throw new Error("工具結果缺少工具名稱。");
  return {
    role: "tool",
    tool_name: name,
    content: String(content ?? "工具已完成。")
  };
}

function isProjectTaskRequest(input) {
  const text = String(input || "");
  const action = /(建立|新增|產生|生成|修改|更改|編輯|修正|修復|除錯|重構|擴充|整合|寫入|存到|儲存|刪除|更新|實作|製作|完成)/i.test(text);
  const target = /(檔案|資料夾|程式|程式碼|專案|功能|網頁|遊戲|腳本|模組|介面|文件|設定|source|code|project|feature|website|game|script|module)/i.test(text);
  return action && target;
}

function createToolCapabilityTest() {
  return {
    type: "function",
    function: {
      name: "report_tool_support",
      description: "無副作用的工具呼叫能力測試。呼叫此工具只代表模型能呼叫工具，不會讀寫檔案或操作電腦。",
      parameters: {
        type: "object",
        properties: {},
        required: []
      }
    }
  };
}

module.exports = {
  parseToolArguments,
  createToolResultMessage,
  isProjectTaskRequest,
  createToolCapabilityTest
};
