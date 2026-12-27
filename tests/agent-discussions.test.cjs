const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateParticipantProfiles,
  createDiscussionRecord,
  appendDiscussionMessage,
  buildProposalPrompt,
  buildReviewPrompt,
  buildDecisionPrompt
} = require("../desktop-app/agent-discussions.cjs");

const profiles = [
  { id: "gpt", provider: "openai", label: "OpenAI 主模型", model: "gpt-4.1" },
  { id: "gem", provider: "gemini", label: "Gemini", model: "gemini-2.5-pro" },
  { id: "router", provider: "openrouter", label: "OpenRouter", model: "anthropic/claude-sonnet" }
];

test("supports two to ten independent seats and intentionally allows duplicate profiles", () => {
  const seats = validateParticipantProfiles(["gpt", "gpt", "gem"], profiles);
  assert.equal(seats.length, 3);
  assert.equal(seats[0].profileId, seats[1].profileId);
  assert.notEqual(seats[0].seatId, seats[1].seatId);
  assert.throws(() => validateParticipantProfiles(["gpt"], profiles), /2 至 10/);
  assert.throws(() => validateParticipantProfiles(Array(11).fill("gpt"), profiles), /2 至 10/);
});

test("rejects unavailable profiles and creates a persistent discussion thread", () => {
  assert.throws(() => validateParticipantProfiles(["missing", "gem"], profiles), /沒有對應/);
  const discussion = createDiscussionRecord({
    title: "討論新功能",
    prompt: "請比較兩種實作方式。",
    profileIds: ["gpt", "gem"]
  }, profiles, "2026-12-27T08:00:00.000Z");
  assert.equal(discussion.status, "queued");
  assert.equal(discussion.participants.length, 2);
  assert.equal(discussion.createdAt, "2026-12-27T08:00:00.000Z");
});

test("builds independent proposal, cross-review and final decision prompts", () => {
  const discussion = createDiscussionRecord({
    title: "設計討論",
    prompt: "建立一個可維護的系統。",
    profileIds: ["gpt", "gem"]
  }, profiles);
  const [a, b] = discussion.participants;
  const proposals = [
    { seatId: a.seatId, seatName: a.seatName, provider: a.provider, model: a.model, content: "方案 A" },
    { seatId: b.seatId, seatName: b.seatName, provider: b.provider, model: b.model, content: "方案 B" }
  ];
  const proposalPrompt = buildProposalPrompt(discussion, a, "C:/Work");
  const reviewPrompt = buildReviewPrompt(discussion, a, proposals);
  const decisionPrompt = buildDecisionPrompt(discussion, proposals, []);
  assert.match(proposalPrompt, /獨立分析/);
  assert.match(reviewPrompt, /方案 B/);
  assert.match(reviewPrompt, /投票/);
  assert.match(decisionPrompt, /最終決議/);
  assert.match(decisionPrompt, /方案 A/);
});

test("stores message provenance and enforces the message limit", () => {
  const discussion = createDiscussionRecord({
    title: "訊息保存",
    prompt: "測試",
    profileIds: ["gpt", "gem"]
  }, profiles);
  const message = appendDiscussionMessage(discussion, {
    seatId: discussion.participants[0].seatId,
    seatName: "AI 1",
    provider: "openai",
    model: "gpt-4.1",
    round: "proposal",
    kind: "proposal",
    content: "方案內容"
  });
  assert.equal(message.provider, "openai");
  assert.equal(discussion.messages.length, 1);
  assert.throws(() => appendDiscussionMessage({ messages: Array(220).fill({}) }, { content: "超量" }), /安全上限/);
});
