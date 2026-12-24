import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const config = window.PCLOUD_CONFIG || {};
const SUPABASE_URL = config.url || "";
const SUPABASE_PUBLISHABLE_KEY = config.publishableKey || "";
const $ = (selector) => document.querySelector(selector);
const state = { user:null, projects:[], project:null, threads:[], thread:null, messages:[], requests:[], branches:[], activeBranchId:null, providers:[], dailyLimit:3, busy:false, pollTimer:null, pollBusy:false, authMode:"login" };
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
async function enterWorkspace(user) {
  state.user = user; $("#bootScreen").hidden = true; $("#authView").hidden = true; $("#appView").hidden = false;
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
  renderProjects(); $("#activeProjectTitle").textContent = state.project.name; $("#emptyProject").hidden = true; $("#workspace").hidden = false; $("#newThreadButton").disabled = false;
  $("#projectMeta").textContent = state.project.repo_url || state.project.description || "尚未新增專案說明";
  const { data, error } = await supabase.from("pca_threads").select("*").eq("project_id",id).order("updated_at",{ascending:false});
  if (error) return toast(error.message,true); state.threads = data || []; renderThreads();
  if (state.threads.length) await selectThread(state.threads[0].id);
  else { state.thread=null; state.messages=[]; state.requests=[]; state.branches=[]; state.activeBranchId=null; renderBranches(); renderMessages(); renderRequests(); $("#composerForm").hidden=false; }
}
function renderThreads() {
  const host=$("#threadList"); host.replaceChildren();
  if (!state.threads.length) { host.innerHTML='<div class="empty-sidebar">尚無討論紀錄</div>'; return; }
  state.threads.forEach(t => {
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

function renderMessages() {
  const visibleMessages=state.messages.filter(m=>state.activeBranchId ? m.branch_id===state.activeBranchId : !m.branch_id);
  const has=visibleMessages.length>0; $("#discussionEmpty").hidden=state.messages.length>0; $("#messageList").hidden=!has; const host=$("#messageList"); host.replaceChildren();
  const labels={request:"需求",proposal:"提案",review:"交叉審查",decision:"會議結論",branch_opened:"建立子討論",branch:"子討論",branch_decision:"子討論結論",branch_followup:"子討論追問",branch_update:"子討論更新"};
  visibleMessages.forEach(m=>{
    const article=document.createElement("article"); article.className="message-entry "+m.role+" stage-"+(m.metadata?.stage||"");
    const head=document.createElement("div"); head.className="message-head";
    const who=document.createElement("strong"); who.textContent=m.speaker||"AI";
    const stage=document.createElement("span"); stage.textContent=labels[m.metadata?.stage]||"訊息";
    const time=document.createElement("time"); time.textContent=new Date(m.created_at).toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit"});
    head.append(who,stage,time); const content=document.createElement("pre"); content.className="message-body"; content.textContent=escapeText(m.content);
    article.append(head,content); host.append(article);
  });
  host.scrollTop=host.scrollHeight;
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
    if(error)throw await readableError(error);state.providers=data.providers||[];state.dailyLimit=data.dailyLimit||3;renderProviders();
  }catch(e){$("#providerList").innerHTML='<div class="service-warning">雲端 AI 尚未完成平台金鑰設定。</div>';$("#usageText").textContent="AI 服務待設定";}
}
function renderProviders(){
  const host=$("#providerList");host.replaceChildren();
  state.providers.forEach(p=>{
    const row=document.createElement("div");row.className="provider-row "+(p.configured?"configured":"missing");
    const dot=document.createElement("i"),copy=document.createElement("div"),name=document.createElement("strong"),model=document.createElement("small");
    name.textContent=p.label;model.textContent=p.configured?p.model:"等待平台設定 Key";copy.append(name,model);row.append(dot,copy);host.append(row);
  });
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
    const body={action,threadId,prompt};
    if(branchId)body.branchId=branchId;
    const {data,error}=await supabase.functions.invoke("plumecoreai",{body});
    if(error)throw await readableError(error);if(data?.error)throw new Error(data.error);
    await selectThread(threadId,branchId);await loadUsage();
    toast(branchId?"子討論已更新，三個 AI 已重新檢查先前結論。":"AI 討論完成，已產生提案、審查與決策紀錄。");
  }catch(error){toast(error.message||"AI 討論失敗。",true);await selectThread(threadId,branchId);await loadUsage();}
  finally{stopLiveUpdates();state.busy=false;$("#sendButton").disabled=false;$("#promptInput").disabled=false;$("#thinkingPanel").hidden=true;$("#promptInput").focus();}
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
  const {data,error}=await supabase.from("pca_projects").insert({user_id:state.user.id,name,description,repo_url:repo}).select("*").single();
  if(error){$("#projectError").textContent=error.message;$("#projectError").hidden=false;return;}
  $("#projectDialog").close();$("#projectForm").reset();state.projects.unshift(data);state.project=data;renderProjects();await selectProject(data.id);await createThread();toast("專案已建立。");
}
function bind(){
  $("#authForm").addEventListener("submit",handleAuth);
  $("#googleSignInButton").addEventListener("click",handleGoogleAuth);
  $("#signOutButton").addEventListener("click",async()=>{await supabase.auth.signOut();state.user=null;showAuth();});
  $("#newProjectButton").addEventListener("click",()=>$("#projectDialog").showModal());
  $("#emptyCreateProject").addEventListener("click",()=>$("#projectDialog").showModal());
  $("#closeProjectDialog").addEventListener("click",()=>$("#projectDialog").close());
  $("#cancelProjectButton").addEventListener("click",()=>$("#projectDialog").close());
  $("#projectForm").addEventListener("submit",createProject);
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
