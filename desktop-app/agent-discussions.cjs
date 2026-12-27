const crypto = require("node:crypto");

const MAX_PARTICIPANTS = 10;
const MIN_PARTICIPANTS = 2;
const MAX_TITLE = 120;
const MAX_PROMPT = 12000;
const MAX_MESSAGES = 220;
const MAX_MESSAGE_LENGTH = 30000;

function makeId() {
  return crypto.randomUUID();
}

function validateParticipantProfiles(profileIds, profiles) {
  if (!Array.isArray(profileIds) || profileIds.length < MIN_PARTICIPANTS || profileIds.length > MAX_PARTICIPANTS) {
    throw new Error("AI 討論必須選擇 2 至 10 個席位。");
  }
  const available = new Map((Array.isArray(profiles) ? profiles : []).map(profile => [String(profile.id), profile]));
  return profileIds.map((rawId, index) => {
    const id = String(rawId || "").trim();
    const profile = available.get(id);
    if (!profile) throw new Error("第 " + (index + 1) + " 個討論席位沒有對應的 AI 連線。");
    if (!profile.model) throw new Error("AI 連線「" + (profile.label || profile.id) + "」尚未設定模型。");
    return {
      seatId: makeId(),
      profileId: profile.id,
      provider: profile.provider,
      profileLabel: profile.label || profile.provider,
      model: profile.model,
      seatName: "AI " + (index + 1),
      role: index === 0 ? "主持代理" : "討論代理"
    };
  });
}

function createDiscussionRecord(input, profiles, now = new Date().toISOString()) {
  const title = String(input?.title || "").trim().slice(0, MAX_TITLE);
  const prompt = String(input?.prompt || "").trim().slice(0, MAX_PROMPT);
  if (!prompt) throw new Error("請輸入要討論的主題或任務。");
  if (!title) throw new Error("請輸入討論串標題。");
  const participants = validateParticipantProfiles(input.profileIds, profiles);
  return {
    id: makeId(),
    title,
    prompt,
    status: "queued",
    phase: "等待開始",
    progress: 0,
    participants,
    messages: [],
    decision: "",
    createdAt: now,
    updatedAt: now
  };
}

function appendDiscussionMessage(discussion, entry) {
  if (!discussion || typeof discussion !== "object") throw new Error("討論串不存在。");
  const messages = Array.isArray(discussion.messages) ? discussion.messages : [];
  if (messages.length >= MAX_MESSAGES) throw new Error("討論串訊息已達到安全上限。");
  const content = String(entry?.content || "").trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!content) throw new Error("討論訊息不可空白。");
  const message = {
    id: makeId(),
    seatId: String(entry.seatId || ""),
    seatName: String(entry.seatName || "AI 代理").slice(0, 60),
    provider: String(entry.provider || "").slice(0, 60),
    model: String(entry.model || "").slice(0, 180),
    round: String(entry.round || "proposal"),
    kind: String(entry.kind || "message"),
    content,
    voteTargetId: entry.voteTargetId ? String(entry.voteTargetId) : "",
    voteTargetLabel: entry.voteTargetLabel ? String(entry.voteTargetLabel) : "",
    voteParsed: Boolean(entry.voteParsed),
    createdAt: entry.createdAt || new Date().toISOString()
  };
  discussion.messages = [...messages, message].slice(-MAX_MESSAGES);
  discussion.updatedAt = new Date().toISOString();
  return message;
}

function buildProposalPrompt(discussion, participant, workspacePath) {
  return [
    "你是 PlumeCoreAI 多 AI 討論室中的獨立專家。",
    "席位：" + participant.seatName + "；角色：" + participant.role + "。",
    "討論主題：" + discussion.title,
    "目前專案工作區：" + (workspacePath || "未選擇"),
    "請獨立分析使用者需求，先提出你自己的方案。此階段看不到其他代理的提案，因此不要假裝已與其他代理討論。",
    "請使用繁體中文，明確列出：目標理解、建議方案、實作順序、風險與待確認事項。若資訊不足，請標明假設；不可聲稱已讀取專案檔案或已執行任何工作。",
    "使用者需求：\n" + discussion.prompt
  ].join("\n\n");
}

function buildReviewPrompt(discussion, participant, proposals) {
  const others = proposals
    .filter(item => item.seatId !== participant.seatId)
    .map(item => "【" + item.seatName + "｜" + item.provider + "／" + item.model + "】\n" + item.content)
    .join("\n\n");
  return [
    "你現在是 PlumeCoreAI 討論串中的交叉審查代理。",
    "席位：" + participant.seatName + "；角色：" + participant.role + "。",
    "請認真閱讀其他代理的提案，找出可行性、技術正確性、成本、維護性與使用者體驗上的優缺點。不要為了附和而同意，也不要只說空泛好話。",
    "請提出最值得採用的方案及必要修正，並說明投票理由。最後一行必須嚴格使用以下格式之一，不可省略：最終投票：AI 1（或其他確切席位名稱）；最終投票：整合方案；最終投票：暫不支持。席位名稱必須完全採用上方列出的 AI 1 至 AI N。",
    "使用者需求：\n" + discussion.prompt,
    "其他代理的提案：\n" + (others || "目前沒有其他代理提案。")
  ].join("\n\n");
}


function parseDiscussionVote(content, participants) {
  const lines = String(content || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const voteLine = [...lines].reverse().find(line => /^(?:最終)?投票\s*[:：]/i.test(line));
  if (!voteLine) return { parsed: false, targetId: "", label: "" };
  const raw = voteLine.replace(/^(?:最終)?投票\s*[:：]\s*/i, "").replace(/[。.!！]+$/, "").trim();
  if (/^(整合方案|整合)$/i.test(raw)) return { parsed: true, targetId: "integration", label: "整合方案" };
  if (/^(暫不支持|棄權|不支持)$/i.test(raw)) return { parsed: true, targetId: "abstain", label: "暫不支持" };
  const exact = participants.find(item => item.seatName.toLowerCase() === raw.toLowerCase());
  if (exact) return { parsed: true, targetId: exact.seatId, label: exact.seatName };
  const indexMatch = raw.match(/^AI\s*(\d+)$/i);
  if (indexMatch) {
    const participant = participants.find(item => item.seatName === "AI " + Number(indexMatch[1]));
    if (participant) return { parsed: true, targetId: participant.seatId, label: participant.seatName };
  }
  return { parsed: false, targetId: "", label: raw.slice(0, 80) };
}

function buildVoteSummary(messages, participants) {
  const votes = (Array.isArray(messages) ? messages : []).filter(item => item.round === "review" && item.kind === "review");
  const counts = new Map();
  let unparsed = 0;
  for (const message of votes) {
    if (!message.voteParsed || !message.voteTargetId) {
      unparsed++;
      continue;
    }
    const key = message.voteTargetId;
    const current = counts.get(key) || { targetId: key, label: message.voteTargetLabel || key, count: 0 };
    current.count++;
    counts.set(key, current);
  }
  return {
    submitted: votes.length,
    parsed: votes.length - unparsed,
    unparsed,
    counts: [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  };
}

function buildDecisionPrompt(discussion, proposals, reviews) {
  const proposalText = proposals.map(item =>
    "【提案：" + item.seatName + "｜" + item.provider + "／" + item.model + "】\n" + item.content
  ).join("\n\n");
  const reviewText = reviews.map(item =>
    "【審查與投票：" + item.seatName + "｜" + item.provider + "／" + item.model + "】\n" + item.content
  ).join("\n\n");
  return [
    "你是本討論串的主持代理。請依據原始需求、所有提案與交叉審查，整理出可執行的最終決議。",
    "禁止只選擇最長或最有自信的提案。比較不同意見，解決矛盾，並說明採用、捨棄及整合了哪些內容。",
    "輸出章節：最終決議、採用理由、決議中的執行步驟、主責席位建議、風險與驗收條件、尚待使用者決定事項。",
    "此決議是規劃結果，不代表任何檔案已被修改或任何測試已執行。",
    "原始需求：\n" + discussion.prompt,
    "全部提案：\n" + (proposalText || "沒有成功取得提案。"),
    "全部交叉審查與投票：\n" + (reviewText || "沒有成功取得審查。"),
    "機器可辨識的投票統計：\n" + JSON.stringify(buildVoteSummary(reviews, discussion.participants))
  ].join("\n\n");
}

function publicDiscussion(discussion) {
  if (!discussion) return null;
  return {
    id: discussion.id,
    title: discussion.title,
    prompt: discussion.prompt,
    status: discussion.status,
    phase: discussion.phase,
    progress: discussion.progress,
    participants: discussion.participants.map(item => ({ ...item })),
    messages: discussion.messages.map(item => ({ ...item })),
    voteSummary: buildVoteSummary(discussion.messages, discussion.participants),
    decision: discussion.decision || "",
    createdAt: discussion.createdAt,
    updatedAt: discussion.updatedAt
  };
}

module.exports = {
  MAX_PARTICIPANTS,
  MIN_PARTICIPANTS,
  MAX_MESSAGES,
  validateParticipantProfiles,
  createDiscussionRecord,
  appendDiscussionMessage,
  buildProposalPrompt,
  buildReviewPrompt,
  parseDiscussionVote,
  buildVoteSummary,
  buildDecisionPrompt,
  publicDiscussion
};
