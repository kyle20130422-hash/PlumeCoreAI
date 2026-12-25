import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const config = window.PCLOUD_CONFIG || {};
const SUPABASE_URL = config.url || "";
const SUPABASE_PUBLISHABLE_KEY = config.publishableKey || "";
const $ = (selector) => document.querySelector(selector);
const state = { user:null, projects:[], project:null, threads:[], thread:null, messages:[], requests:[], branches:[], activeBranchId:null, providers:[], modelOverrides:{}, editProjectId:null, dailyLimit:3, busy:false, pollTimer:null, pollBusy:false, threadSearch:"", authMode:"login" };
let supabase = null;

function toast(message, error = false) {
  const n = document.createElement("div"); n.className = "toast" + (error ? " error" : ""); n.textContent = message;
  $("#toastRegion").append(n); setTimeout(() => n.remove(), 4500);
}
function showAuth(message = "") {
  $("#bootScreen").hidden = true; $("#authView").hidden = false; $("#appView").hidden = true;
  $("#authError").textContent = message; $("#authError").hidden = !message;
}
function escapeText(value) { return String(value ?? ""); }
async function readableError(error) {
  try { const data = await error.context.json(); return new Error(data.error || error.message); }
  catch { return new Error(error.message || "請求失敗。"); }
}
function appRedirectUrl() {
  return new URL("./", window.location.href).href;
}
async function handleGoogleAuth() {
  const button = $("#googleSignInButton");
  button.disabled = true;
  $("#authError").hidden = true;
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: appRedirectUrl(),
        queryParams: { access_type: "offline", prompt: "select_account" }
      }
    });
    if (error) throw error;
  } catch (error) {
    showAuth(error.message || "Google 登入啟動失敗。請確認 Supabase 已啟用 Google Provider。");
    button.disabled = false;
  }
}
async function handleAuth(event) {
  event.preventDefault(); $("#authSubmit").disabled = true; $("#authError").hidden = true;
  const email = $("#authEmail").value.trim(), password = $("#authPassword").value;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await enterWorkspace(data.user);
  } catch (error) { showAuth(error.message || "登入失敗。"); }
  finally { $("#authSubmit").disabled = false; }
}
function modelOverrideStorageKey(userId) { return "plumecoreai:model-overrides:" + userId; }
function loadModelOverrides(userId) {
  try {
    const raw = localStorage.getItem(modelOverrideStorageKey(userId));
    const value = raw ? JSON.parse(raw) : {};
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
async function enterWorkspace(user) {
  state.user = user; state.modelOverrides = loadModelOverrides(user.id);
  $("#bootScreen").hidden = true; $("#authView").hidden = true; $("#appView").hidden = false;
  $("#accountEmail").textContent = user.email || "已登入"; $("#accountAvatar").textContent = (user.email || "U")[0].toUpperCase();
  await loadProjects(); await loadStatus(); await loadUsage();
}
async function loadProjects() {
  const { data, error } = await supabase.from("pca_projects").select("*").order("updated_at", { ascending:false });
  if (error) throw error; state.projects = data || []; renderProjects();
  if (state.project) state.project = state.projects.find(x => x.id === state.project.id) || null;
  if (!state.project && state.projects.length) state.project = state.projects[0];
  if (state.project) await selectProject(state.project.id);
  else { $("#activeProjectTitle").textContent = "選擇或建立專案"; $("#workspace").hidden = true; $("#emptyProject").hidden = false; $("#newThreadButton").disabled = true; }
}
function renderProjects() {
  $("#projectCount").textContent = String(state.projects.length); const host = $("#projectList"); host.replaceChildren();
  if (!state.projects.length) { host.innerHTML = '<div class="empty-sidebar">尚無專案</div>'; return; }
  state.projects.forEach(p => {
    const b = document.createElement("button"); b.type = "button"; b.className = "project-item" + (state.project?.id === p.id ? " active" : "");
    const icon = document.createElement("span"); icon.className = "project-mark"; icon.textContent = p.name.slice(0,1).toUpperCase();
    const name = document.createElement("span"); name.className = "project-item-title"; name.textContent = p.name; b.append(icon,name);
    b.addEventListener("click", () => selectProject(p.id)); host.append(b);
  });
}
async function selectProject(id) {
  state.project = state.projects.find(x => x.id === id) || null; if (!state.project) return;
  renderProjects(); $("#activeProjectTitle").textContent = state.project.name; $("#emptyProject").hidden = true; $("#workspace").hidden = false; $("#newThreadButton").disabled = false; $("#projectSettingsButton").disabled = false;
  $("#projectMeta").textContent = state.project.repo_url || state.project.description || "尚未新增專案說明";
  const { data, error } = await supabase.from("pca_threads").select("*").eq("project_id",id).order("updated_at",{ascending:false});
  if (error) return toast(error.message,true); state.threads = data || []; renderThreads();
  if (state.threads.length) await selectThread(state.threads[0].id);
  else { state.thread=null; state.messages=[]; state.requests=[]; state.branches=[]; state.activeBranchId=null; renderBranches(); renderMessages(); renderRequests(); $("#composerForm").hidden=false; }
}
function renderThreads() {
  const host=$("#threadList"); host.replaceChildren();
  const needle=(state.threadSearch||"").trim().toLocaleLowerCase();
  const rows=state.threads.filter(t=>!needle||(t.title||"").toLocaleLowerCase().includes(needle));
  if (!rows.length) { host.innerHTML='<div class="empty-sidebar">'+(needle?"找不到符合的討論":"尚無討論紀錄")+'</div>'; return; }
  rows.forEach(t => {
    const b=document.createElement("button"); b.type="button"; b.className="thread-item"+(state.thread?.id===t.id?" active":"");
    const title=document.createElement("strong"); title.textContent=t.title||"新的討論";
    const date=document.createElement("small"); date.textContent=new Date(t.updated_at).toLocaleDateString("zh-TW",{month:"numeric",day:"numeric"});
    b.append(title,date); b.addEventListener("click",()=>selectThread(t.id)); host.append(b);
  });
}
async function createThread() {
  if (!state.project) return;
  const { data, error }=await supabase.from("pca_threads").insert({project_id:state.project.id,user_id:state.user.id,title:"新的討論",status:"discussion"}).select("*").single();
  if(error) return toast(error.message,true);
  state.threads.unshift(data); state.thread=data; state.messages=[]; state.requests=[]; state.branches=[]; state.activeBranchId=null; renderThreads(); renderBranches(); renderMessages(); renderRequests(); $("#composerForm").hidden=false; $("#promptInput").placeholder="描述你想完成的專案或問題…"; $("#promptInput").focus();
}
async function selectThread(id, preferredBranchId = null) {
  const t=state.threads.find(x=>x.id===id); if(!t)return; state.thread=t; renderThreads();
  const [m,r,b]=await Promise.all([
    supabase.from("pca_messages").select("*").eq("thread_id",id).order("created_at",{ascending:true}),
    supabase.from("pca_change_requests").select("*").eq("thread_id",id).order("created_at",{ascending:false}),
    supabase.from("pca_discussion_branches").select("*").eq("thread_id",id).order("created_at",{ascending:true})
  ]);
  if(m.error)return toast(m.error.message,true); if(r.error)return toast(r.error.message,true); if(b.error)return toast(b.error.message,true);
  state.messages=m.data||[]; state.requests=r.data||[]; state.branches=b.data||[];
  state.activeBranchId=preferredBranchId && state.branches.some(x=>x.id===preferredBranchId) ? preferredBranchId : null;
  renderBranches(); renderMessages(); renderRequests(); $("#composerForm").hidden=false;
}

function renderBranches() {
  const host=$("#branchList");
  if(!host)return;
  host.replaceChildren();
  if(!state.branches.length){host.hidden=true;$("#promptInput").placeholder="描述你想完成的專案或問題…";return;}
  host.hidden=false;
  const heading=document.createElement("div");heading.className="branch-heading";heading.textContent="AI 延伸討論";
  const tabs=document.createElement("div");tabs.className="branch-tabs";
  const main=document.createElement("button");main.type="button";main.className="branch-tab"+(!state.activeBranchId?" active":"");
  const mainTitle=document.createElement("strong");mainTitle.textContent="主討論";
  const mainMeta=document.createElement("small");mainMeta.textContent="所有提案與審查";
  main.append(mainTitle,mainMeta);main.addEventListener("click",()=>{state.activeBranchId=null;renderBranches();renderMessages();});
  tabs.append(main);
  state.branches.forEach(branch=>{
    const button=document.createElement("button");button.type="button";
    button.className="branch-tab"+(state.activeBranchId===branch.id?" active":"");
    button.title=branch.reason||branch.topic||"AI 建立的子討論";
    const title=document.createElement("strong");title.textContent=branch.title||"延伸討論";
    const meta=document.createElement("small");
    meta.textContent=(branch.status==="resolved"?"已形成共識":branch.status==="reopened"?"待繼續討論":"討論中")+" · "+(branch.round_count||0)+" 輪";
    button.append(title,meta);
    button.addEventListener("click",()=>{state.activeBranchId=branch.id;renderBranches();renderMessages();});
    tabs.append(button);
  });
  host.append(heading,tabs);
  $("#promptInput").placeholder=state.activeBranchId
    ?"在這條子討論串繼續追問，三個 AI 會重新檢查先前結論…"
    :"描述你想完成的專案或問題…";
}


function renderRichText(host, value) {
  const lines=String(value||"").replace(/\r/g,"").split("\n");
  const backtickFence=String.fromCharCode(96).repeat(3);
  let list=null, listType="", codeLines=null;
  const closeList=()=>{list=null;listType="";};
  const addText=(node,text)=>{
    const chunks=String(text).split(/(\*\*[^*]+\*\*)/g);
    chunks.forEach(chunk=>{
      if(chunk.startsWith("**")&&chunk.endsWith("**")){
        const strong=document.createElement("strong");strong.textContent=chunk.slice(2,-2);node.append(strong);
      }else node.append(document.createTextNode(chunk));
    });
  };
  for(const line of lines){
    if(line.trim().startsWith("~~~")||line.trim().startsWith(backtickFence)){
      closeList();
      if(codeLines===null)codeLines=[];
      else{
        const pre=document.createElement("pre");pre.className="rendered-code";
        const code=document.createElement("code");code.textContent=codeLines.join("\n");pre.append(code);host.append(pre);codeLines=null;
      }
      continue;
    }
    if(codeLines!==null){codeLines.push(line);continue;}
    if(!line.trim()){closeList();continue;}
    const trimmed=line.trim();
    if(trimmed.startsWith("### ")||trimmed.startsWith("## ")||trimmed.startsWith("# ")){
      closeList();const heading=document.createElement(trimmed.startsWith("### ")? "h4":trimmed.startsWith("## ")? "h3":"h2");
      addText(heading,trimmed.replace(/^#+\s*/,""));host.append(heading);continue;
    }
    const bullet=trimmed.startsWith("- ")||trimmed.startsWith("* ");
    const numbered=/^\d+[.)]\s/.test(trimmed);
    if(bullet||numbered){
      const kind=bullet?"ul":"ol";
      if(!list||listType!==kind){closeList();list=document.createElement(kind);host.append(list);listType=kind;}
      const item=document.createElement("li");addText(item,trimmed.replace(bullet? /^[-*]\s+/ : /^\d+[.)]\s+/,""));list.append(item);continue;
    }
    closeList();
    const p=document.createElement("p");addText(p,line);host.append(p);
  }
  if(codeLines!==null){
    const pre=document.createElement("pre");pre.className="rendered-code";
    const code=document.createElement("code");code.textContent=codeLines.join("\n");pre.append(code);host.append(pre);
  }
}

function renderMessages() {
  const visibleMessages=state.messages.filter(m=>state.activeBranchId ? m.branch_id===state.activeBranchId : !m.branch_id);
  const has=visibleMessages.length>0; $("#discussionEmpty").hidden=state.messages.length>0; $("#messageList").hidden=!has; const host=$("#messageList");
  const wasNearBottom=host.scrollHeight-host.scrollTop-host.clientHeight<100;
  host.replaceChildren();
  const labels={request:"你的需求",proposal:"獨立提案",review:"交叉審查",decision:"決策紀錄",branch_opened:"建立子討論",branch:"子討論",branch_decision:"子討論結論",branch_followup:"子討論追問",branch_update:"子討論更新",repo_context:"讀取專案",repo_read_error:"讀取失敗",assistant_response:"協作答覆",assistant_response_error:"答覆未完成",branch_assistant_response:"子討論整理"};
  visibleMessages.forEach(m=>{
    const article=document.createElement("article"); article.className="message-entry "+m.role+" stage-"+(m.metadata?.stage||"");
    const head=document.createElement("div"); head.className="message-head";
    const who=document.createElement("strong"); who.textContent=m.speaker||"AI";
    const stage=document.createElement("span"); stage.textContent=labels[m.metadata?.stage]||"訊息";
    const time=document.createElement("time"); time.textContent=new Date(m.created_at).toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit"});
    const actions=document.createElement("div");actions.className="message-actions";
    const copy=document.createElement("button");copy.type="button";copy.textContent="複製";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(String(m.content||""));toast("已複製訊息。");}catch{toast("無法使用剪貼簿，請手動選取文字。",true);}});
    const quote=document.createElement("button");quote.type="button";quote.textContent="引用追問";quote.addEventListener("click",()=>{
      const excerpt=String(m.content||"").slice(0,1800).split("\n").map(x=>"> "+x).join("\n");
      $("#promptInput").value="請針對以下討論內容進一步分析，指出你認同或不同意的部分，並給出修正或下一步：\n\n"+excerpt+"\n\n";
      $("#promptInput").focus();
    });
    actions.append(copy,quote);head.append(who,stage,time,actions);
    const content=document.createElement("div");content.className="message-body rich-message";renderRichText(content,m.content);
    article.append(head,content);host.append(article);
  });
  if(wasNearBottom)host.scrollTop=host.scrollHeight;
  const conclusion=[...state.messages].reverse().find(m=>m.metadata?.stage==="decision");
  if(conclusion?.metadata?.executor_provider){
    const id=conclusion.metadata.executor_provider, p=state.providers.find(x=>x.id===id);
    $("#executorPanel").className="executor-panel"; $("#executorPanel").replaceChildren();
    const label=document.createElement("span"); label.className="executor-label"; label.textContent="建議執行者";
    const name=document.createElement("strong"); name.textContent=p?.label||id;
    const votes=document.createElement("small"); votes.textContent="審查投票："+Object.entries(conclusion.metadata.votes||{}).map(([k,v])=>k+" "+v+" 票").join(" · ");
    $("#executorPanel").append(label,name,votes);
  } else { $("#executorPanel").className="executor-empty"; $("#executorPanel").textContent="完成一輪討論後，會依照 AI 審查投票顯示建議執行者。"; }
}
function renderRequests() {
  $("#requestCount").textContent=String(state.requests.length); const host=$("#requestList"); host.replaceChildren();
  if(!state.requests.length){host.innerHTML='<div class="executor-empty">其他 AI 發現問題時，會在這裡提出修改申請。</div>';return;}
  state.requests.forEach(r=>{
    const card=document.createElement("article"); card.className="request-card";
    const title=document.createElement("strong"); title.textContent=r.summary;
    const meta=document.createElement("small"); meta.textContent=r.requester_provider+" → "+r.target_provider;
    const reason=document.createElement("p"); reason.textContent=r.rationale||r.proposed_change||"AI 建議調整此項目。";
    const status=document.createElement("span"); status.className="request-status "+r.status; status.textContent=({pending:"等待確認",accepted:"已核准",rejected:"已駁回",resolved:"已處理"})[r.status]||r.status;
    card.append(title,meta,reason,status);
    if(r.status==="pending"){
      const actions=document.createElement("div");actions.className="request-actions";
      for(const [value,label] of [["accepted","核准申請"],["rejected","駁回"]]){
        const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",()=>updateRequest(r.id,value));actions.append(b);
      } card.append(actions);
    } host.append(card);
  });
}
async function updateRequest(id,status){
  const {error}=await supabase.from("pca_change_requests").update({status,response:status==="accepted"?"使用者已核准；目前版本尚未自動修改專案檔案。":"使用者已駁回。",updated_at:new Date().toISOString()}).eq("id",id);
  if(error)return toast(error.message,true); const item=state.requests.find(x=>x.id===id);if(item)item.status=status;renderRequests();
  toast(status==="accepted"?"已核准；自動修改功能仍在開發中。":"已駁回修改申請。");
}
async function loadStatus(){
  try{
    const {data,error}=await supabase.functions.invoke("plumecoreai",{body:{action:"status"}});
    if(error)throw await readableError(error);
    state.providers=data.providers||[];state.readyCount=data.readyCount??state.providers.filter(x=>x.configured).length;
    state.minimumParticipants=data.minimumParticipants||2;state.dailyLimit=data.dailyLimit||3;renderProviders();
  }catch(e){$("#providerList").innerHTML='<div class="service-warning">雲端 AI 尚未完成平台金鑰設定。</div>';$("#providerCount").textContent="待設定";$("#usageText").textContent="AI 服務待設定";}
}
function renderProviders(){
  const host=$("#providerList");host.replaceChildren();
  const ready=state.providers.filter(p=>p.configured);
  $("#providerCount").textContent=ready.length+" / "+state.providers.length+" 可用";
  state.providers.forEach(p=>{
    const row=document.createElement("div");row.className="provider-row "+(p.configured?"configured":"missing");
    const dot=document.createElement("i"),copy=document.createElement("div"),name=document.createElement("strong"),model=document.createElement("small");
    name.textContent=p.label;model.textContent=p.configured?(state.modelOverrides[p.id]||p.model):"平台未設定 API Key";
    copy.append(name,model);row.append(dot,copy);host.append(row);
  });
  if(ready.length<2){
    const warning=document.createElement("div");warning.className="service-warning";
    warning.textContent="至少設定兩個供應商的 API Key 才能開始 AI 協作。";host.append(warning);
  }
}
async function openModelSettings(){
  const dialog=$("#aiSettingsDialog"),host=$("#aiSettingsList"),errorNode=$("#aiSettingsError");
  errorNode.hidden=true;host.replaceChildren();
  const loading=document.createElement("div");loading.className="settings-loading";loading.textContent="正在向供應商讀取模型清單…";host.append(loading);
  dialog.showModal();
  const configured=state.providers.filter(p=>p.configured);
  if(!configured.length){host.replaceChildren();const note=document.createElement("div");note.className="settings-loading";note.textContent="目前沒有已設定 API Key 的供應商。";host.append(note);return;}
  const results=await Promise.all(configured.map(async p=>{
    try{
      const {data,error}=await supabase.functions.invoke("plumecoreai",{body:{action:"models",provider:p.id}});
      if(error)throw await readableError(error);if(data?.error)throw new Error(data.error);
      return {provider:p,models:data.models||[]};
    }catch(e){return {provider:p,error:e.message||"無法讀取模型清單。"};}
  }));
  host.replaceChildren();
  results.forEach(result=>{
    const section=document.createElement("section");section.className="model-setting";
    const label=document.createElement("label");label.textContent=result.provider.label+" · 模型";
    const selected=state.modelOverrides[result.provider.id]||result.provider.model;
    if(result.error){
      const note=document.createElement("p");note.className="settings-warning";note.textContent=result.error;section.append(label,note);
    }else{
      const select=document.createElement("select");select.dataset.providerModel=result.provider.id;
      const models=[...new Set([result.provider.model,selected,...result.models].filter(Boolean))];
      models.forEach(modelId=>{const option=document.createElement("option");option.value=modelId;option.textContent=modelId;option.selected=modelId===selected;select.append(option);});
      const note=document.createElement("small");note.textContent="目前使用："+selected;section.append(label,select,note);
    }
    host.append(section);
  });
  if(results.some(x=>x.error)){errorNode.textContent="部分供應商未能提供模型清單；其餘成功載入的設定仍可儲存。";errorNode.hidden=false;}
}
async function saveModelSettings(event){
  event.preventDefault();const next={};
  state.providers.filter(p=>p.configured).forEach(p=>{
    const select=$("#aiSettingsList").querySelector('[data-provider-model="'+p.id+'"]');
    if(select&&select.value&&select.value!==p.model)next[p.id]=select.value;
    else if(!select&&state.modelOverrides[p.id])next[p.id]=state.modelOverrides[p.id];
  });
  state.modelOverrides=next;
  try{localStorage.setItem(modelOverrideStorageKey(state.user.id),JSON.stringify(next));}
  catch{toast("瀏覽器無法保存模型設定，這個頁面工作階段仍會套用。",true);}
  renderProviders();$("#aiSettingsDialog").close();toast("AI 模型設定已儲存。");
}
async function loadUsage(){
  try{
    const today=new Date().toISOString().slice(0,10);
    const {data,error}=await supabase.from("pca_usage").select("discussions").eq("user_id",state.user.id).eq("usage_date",today).maybeSingle();
    if(error)throw error;$("#usageText").textContent="今日討論 "+(data?.discussions||0)+" / "+state.dailyLimit;
  }catch{$("#usageText").textContent="AI 討論額度";}
}

function stopLiveUpdates() {
  if(state.pollTimer)clearInterval(state.pollTimer);
  state.pollTimer=null;state.pollBusy=false;
}
function updateThinkingStatus() {
  const newestUser=[...state.messages].reverse().find(m=>m.role==="user");
  const latest=[...state.messages].reverse().find(m=>m.role!=="user"&&(!newestUser||new Date(m.created_at)>=new Date(newestUser.created_at)));
  const stage=latest?.metadata?.stage||"request";
  const status={
    request:"需求已送出，AI 正在準備討論。",
    proposal:"第一階段：各 AI 正在提出獨立方案。",
    review:"第二階段：AI 正在交叉審查其他方案。",
    branch_opened:"AI 發現尚未釐清的問題，正在建立子討論串。",
    branch:"延伸階段：AI 正在子討論串中交換與修正意見。",
    branch_decision:"子討論結論已整理，正在回到主討論。",
    branch_followup:"正在把你的追問交給子討論中的 AI。",
    branch_update:"子討論本輪已更新。",
    repo_context:"已讀取公開 Repository 的主要檔案，正在分析專案現況。",
    repo_read_error:"Repository 無法讀取；AI 將只根據你提供的內容分析。",
    assistant_response:"提案與審查已彙整，正在產生整合答覆。",
    assistant_response_error:"整合答覆暫時失敗。",
    branch_assistant_response:"子討論的共識與分歧正在整理。",
    decision:"討論完成，已產生決策紀錄。"
  };
  const node=$("#thinkingStatus");if(node)node.textContent=status[stage]||"AI 正在處理…";
}
async function refreshLiveDiscussion(threadId) {
  if(state.pollBusy||state.thread?.id!==threadId)return;
  state.pollBusy=true;
  try{
    const [m,b]=await Promise.all([
      supabase.from("pca_messages").select("*").eq("thread_id",threadId).order("created_at",{ascending:true}),
      supabase.from("pca_discussion_branches").select("*").eq("thread_id",threadId).order("created_at",{ascending:true})
    ]);
    if(m.error||b.error)return;
    const previousBranchIds=new Set(state.branches.map(x=>x.id));
    const incomingBranches=b.data||[];
    const newlyOpened=incomingBranches.find(x=>!previousBranchIds.has(x.id));
    state.messages=m.data||[];state.branches=incomingBranches;
    if(newlyOpened&&state.busy&&!state.activeBranchId)state.activeBranchId=newlyOpened.id;
    if(state.activeBranchId&&!state.branches.some(x=>x.id===state.activeBranchId))state.activeBranchId=null;
    renderBranches();renderMessages();updateThinkingStatus();
  }finally{state.pollBusy=false;}
}
function startLiveUpdates(threadId) {
  stopLiveUpdates();
  state.pollTimer=setInterval(()=>refreshLiveDiscussion(threadId),1200);
  refreshLiveDiscussion(threadId);
}

async function sendPrompt(event){
  event.preventDefault();const prompt=$("#promptInput").value.trim();if(!prompt||state.busy)return;
  if(!state.project)return toast("請先建立專案。",true);if(!state.thread)await createThread();if(!state.thread)return;
  const threadId=state.thread.id, branchId=state.activeBranchId;
  state.busy=true;$("#sendButton").disabled=true;$("#promptInput").disabled=true;$("#thinkingPanel").hidden=false;$("#discussionEmpty").hidden=true;$("#promptInput").value="";
  $("#thinkingStatus").textContent=branchId?"正在準備延續子討論串…":"正在啟動 AI 討論…";
  startLiveUpdates(threadId);
  try{
    if(state.thread.title==="新的討論"&&!branchId){
      const title=prompt.slice(0,42)+(prompt.length>42?"…":"");
      await supabase.from("pca_threads").update({title,updated_at:new Date().toISOString()}).eq("id",threadId);state.thread.title=title;
    }
    const action=branchId?"branch_followup":"discuss";
    const body={action,threadId,prompt,modelOverrides:state.modelOverrides};
    if(branchId)body.branchId=branchId;
    const {data,error}=await supabase.functions.invoke("plumecoreai",{body});
    if(error)throw await readableError(error);if(data?.error)throw new Error(data.error);
    if(state.thread?.id===threadId)await selectThread(threadId,branchId);
    await loadUsage();
    toast(branchId?"子討論已更新，AI 已重新檢查先前結論並整理答覆。":"AI 已完成分析、交叉審查與整合答覆。");
  }catch(error){toast(error.message||"AI 討論失敗。",true);if(state.thread?.id===threadId)await selectThread(threadId,branchId);await loadUsage();}
  finally{stopLiveUpdates();state.busy=false;$("#sendButton").disabled=false;$("#promptInput").disabled=false;$("#thinkingPanel").hidden=true;$("#promptInput").focus();}
}
async function openProjectSettings(){
  if(!state.project)return;
  state.editProjectId=state.project.id;
  $("#projectDialogEyebrow").textContent="PROJECT SETTINGS";
  $("#projectDialogTitle").textContent="編輯專案";
  $("#projectName").value=state.project.name||"";
  $("#projectDescription").value=state.project.description||"";
  $("#projectRepo").value=state.project.repo_url||"";
  $("#projectError").hidden=true;
  $("#projectForm").querySelector('button[type="submit"]').textContent="儲存修改";
  $("#projectDialog").showModal();
}
function resetProjectDialog(){
  state.editProjectId=null;
  $("#projectForm").reset();
  $("#projectDialogEyebrow").textContent="NEW PROJECT";
  $("#projectDialogTitle").textContent="建立專案";
  $("#projectForm").querySelector('button[type="submit"]').textContent="建立專案";
}

async function createProject(event){
  event.preventDefault();$("#projectError").hidden=true;
  const name=$("#projectName").value.trim(),description=$("#projectDescription").value.trim(),repo=$("#projectRepo").value.trim();
  if (repo) {
    try {
      const parsedRepo = new URL(repo);
      if (parsedRepo.protocol !== "https:" || parsedRepo.hostname !== "github.com" || !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(parsedRepo.pathname)) throw new Error("網址格式錯誤");
    } catch {
      $("#projectError").textContent = "請輸入有效的公開 GitHub Repository 網址。";
      $("#projectError").hidden = false;
      return;
    }
  }
  if(state.editProjectId){
    const editId=state.editProjectId;
    const {data,error}=await supabase.from("pca_projects").update({name,description,repo_url:repo,updated_at:new Date().toISOString()}).eq("id",editId).eq("user_id",state.user.id).select("*").single();
    if(error){$("#projectError").textContent=error.message;$("#projectError").hidden=false;return;}
    state.projects=state.projects.map(p=>p.id===editId?data:p);state.project=data;
    resetProjectDialog();$("#projectDialog").close();renderProjects();await selectProject(data.id);
    toast("專案資訊已更新。");return;
  }
  const {data,error}=await supabase.from("pca_projects").insert({user_id:state.user.id,name,description,repo_url:repo}).select("*").single();
  if(error){$("#projectError").textContent=error.message;$("#projectError").hidden=false;return;}
  resetProjectDialog();$("#projectDialog").close();state.projects.unshift(data);state.project=data;renderProjects();await selectProject(data.id);await createThread();toast("專案已建立。");
}
function bind(){
  $("#authForm").addEventListener("submit",handleAuth);
  $("#googleSignInButton").addEventListener("click",handleGoogleAuth);
  $("#signOutButton").addEventListener("click",async()=>{await supabase.auth.signOut();state.user=null;showAuth();});
  $("#newProjectButton").addEventListener("click",()=>{resetProjectDialog();$("#projectDialog").showModal();});
  $("#emptyCreateProject").addEventListener("click",()=>{resetProjectDialog();$("#projectDialog").showModal();});
  $("#projectSettingsButton").addEventListener("click",openProjectSettings);
  $("#closeProjectDialog").addEventListener("click",()=>{$("#projectDialog").close();resetProjectDialog();});
  $("#cancelProjectButton").addEventListener("click",()=>{$("#projectDialog").close();resetProjectDialog();});
  $("#projectForm").addEventListener("submit",createProject);
  $("#aiSettingsButton").addEventListener("click",openModelSettings);
  $("#closeAiSettings").addEventListener("click",()=>$("#aiSettingsDialog").close());
  $("#cancelAiSettings").addEventListener("click",()=>$("#aiSettingsDialog").close());
  $("#aiSettingsForm").addEventListener("submit",saveModelSettings);
  $("#threadSearch").addEventListener("input",event=>{state.threadSearch=event.target.value;renderThreads();});
  $("#newThreadButton").addEventListener("click",createThread);$("#railNewThread").addEventListener("click",createThread);
  $("#composerForm").addEventListener("submit",sendPrompt);
  $("#promptInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#composerForm").requestSubmit();}});
  document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>{$("#promptInput").value=b.dataset.prompt||"";$("#promptInput").focus();}));
}
async function boot(){
  if(!SUPABASE_URL||!SUPABASE_PUBLISHABLE_KEY){
    showAuth("網站尚未設定 Supabase 公開連線資訊。請在 cloud-config.js 填入專案 URL 與 Publishable Key。");
    return;
  }
  supabase=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  bind();
  const {data,error}=await supabase.auth.getSession();
  if(error)showAuth(error.message);else if(data.session?.user)await enterWorkspace(data.session.user);else showAuth();
  supabase.auth.onAuthStateChange((event,session)=>{
    if(event==="SIGNED_OUT")showAuth();
    else if(event==="SIGNED_IN"&&session?.user&&state.user?.id!==session.user.id)setTimeout(()=>enterWorkspace(session.user).catch(e=>toast(e.message,true)),0);
  });
}
boot().catch(e=>showAuth(e.message||"網站初始化失敗。"));
