"use strict";
(async function(){
const remotePage=document.body.dataset.page==="remote";
const response=await fetch(remotePage?"./remote_jobs.json":"./jobs.json",{cache:"no-store"});if(!response.ok)throw new Error("求人データを取得できません");const report=await response.json();const jobs=report.jobs;if(!Array.isArray(jobs)||new Set(jobs.map(j=>j.id)).size!==jobs.length||jobs.some(j=>typeof j.id!=="string"||!/^job-[A-Za-z0-9-]+$/.test(j.id)))throw new Error("求人IDが不正です");

    const state = {
      search: "", area: "all", employment: "all", maxHours: Infinity, newOnly: false,
      minHolidays: 0, sort: "rank", view: "card"
    };

    const els = {
      search: document.querySelector("#search"), area: document.querySelector("#area"),
      employment: document.querySelector("#employment"), hours: document.querySelector("#hours"),
      holidays: document.querySelector("#holidays"), sort: document.querySelector("#sort"),
      grid: document.querySelector("#job-grid"), tableWrap: document.querySelector("#table-wrap"),
      tableBody: document.querySelector("#job-table-body"), count: document.querySelector("#result-count"),
      empty: document.querySelector("#empty-state"), cardView: document.querySelector("#card-view"),
      tableView: document.querySelector("#table-view"), newOnly: document.querySelector("#new-only"),
      sevenHourCount: document.querySelector("#seven-hour-count"), reset: document.querySelector("#reset"),
      print: document.querySelector("#print"), dialog: document.querySelector("#job-dialog"),
      dialogTitle: document.querySelector("#dialog-title"), dialogSubtitle: document.querySelector("#dialog-subtitle"),
      dialogBody: document.querySelector("#dialog-body"), dialogClose: document.querySelector("#dialog-close")
    };


    const api = "https://api.github.com/repos/onkhi/job-research/contents/user_data.json";
    const branch = "main";
    const production = location.origin === "https://onkhi.github.io" && /^\/job-research\/(?:index\.html|remote\.html)?$/.test(location.pathname);
    const status = document.querySelector("#sync-status");
    const statuses = ["","検討中","応募済","面接","内定","見送り"];
    const validIds = new Set(jobs.map(j=>j.id));
    let token = "", userData = {version:2,jobs:{}}, busy = false, loaded = false, pendingAction = null;
    // Keep editing authentication only in this browser tab's session.
    const sessionKey = "onkhi/job-research:edit-token";
    let sessionAvailable = true;
    function readSessionToken(){
      if(!production||!sessionAvailable)return token;
      try{return sessionStorage.getItem(sessionKey)||"";}catch(_){sessionAvailable=false;return token;}
    }
    function storeSessionToken(key){
      if(!production||!sessionAvailable)return;
      try{if(key)sessionStorage.setItem(sessionKey,key);else sessionStorage.removeItem(sessionKey);}catch(_){sessionAvailable=false;}
    }
    function clearToken(){token="";storeSessionToken("");}
    const entry = id => userData.jobs[id] || {};
    function clean(data) {
      if(!data || ![1,2].includes(data.version) || !data.jobs || typeof data.jobs !== "object" || Array.isArray(data.jobs)) throw new Error("保存データの形式が不正です");
      const result = {version:2,jobs:{}};
      for(const [id,v] of Object.entries(data.jobs)) {
        if(!/^job-[A-Za-z0-9-]+$/.test(id)||!v||typeof v!=="object"||Array.isArray(v)) throw new Error("求人データの形式が不正です");
        const item={};
        for(const k of ["favorite","viewed","hidden","excluded"]) if(typeof v[k]==="boolean") item[k]=v[k];
        if(statuses.includes(v.status)) item.status=v.status;
        if(typeof v.memo==="string") item.memo=v.memo.slice(0,1000);
        if(v.identity && typeof v.identity==="object") item.identity=identity(v.identity);
        result.jobs[id]=item;
      }
      return result;
    }
    function canonicalUrl(value){
      try{const u=new URL(value);if(!["https:","http:"].includes(u.protocol))return "";u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||/^(fbclid|gclid|yclid|msclkid)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();u.pathname=u.pathname.replace(/\/+$/,"")||"/";return u.href;}catch(_){return "";}
    }
    function identity(job){const field=k=>typeof job[k]==="string"?job[k].slice(0,500):"";return {company:field("company"),role:field("role"),location:field("location"),jobUrl:canonicalUrl(job.jobUrl).slice(0,2000)};}
    function normalized(v){return String(v||"").normalize("NFKC").toLocaleLowerCase("ja").replace(/\s+/g,"").trim();}
    function matchesIdentity(a,b){
      if(a.jobUrl&&b.jobUrl&&a.jobUrl===b.jobUrl)return true;
      if(!a.company||/非公開|匿名|不明/.test(a.company))return false;
      return ["company","role","location"].every(k=>normalized(a[k])&&normalized(a[k])===normalized(b[k]));
    }
    function exclusionIds(job){
      const key=identity(job);
      return Object.entries(userData.jobs).filter(([id,u])=>u.excluded===true&&(id===job.id||u.identity&&matchesIdentity(u.identity,key))).map(([id])=>id);
    }
    function excluded(job){return exclusionIds(job).length>0;}
    // Display rank is derived from the original recommendation order.
    // Search, sorting, favorites and temporary hiding do not change overall rank.
    function buildDisplayRanks(allJobs,isExcluded){
      const ordered=allJobs.filter(job=>!job.closed&&!isExcluded(job)).sort((a,b)=>a.rank-b.rank);
      return new Map(ordered.map((job,index)=>[job.id,index+1]));
    }
    let displayRanks=new Map();
    function rankLabel(job){
      if(job.closed)return "掲載終了";
      if(!displayRanks.has(job.id))return "順位対象外";
      return "総合 "+displayRanks.get(job.id)+"位";
    }
    function detailSubtitle(job){return job.company+"｜"+job.location+"｜"+rankLabel(job);}
    const headers = key => ({Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(key?{Authorization:"Bearer "+key}:{})});
    function decode(s){return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,"")),c=>c.charCodeAt(0)));}
    function encode(s){const bytes=new TextEncoder().encode(s);let b="";for(const byte of bytes)b+=String.fromCharCode(byte);return btoa(b);}
    async function readRemote(key=token) {
      const r=await fetch(api+"?ref="+branch,{headers:headers(key),cache:"no-store"});
      if(!r.ok){const error=new Error("GitHub 読み込み失敗 ("+r.status+")");error.status=r.status;throw error;}
      const f=await r.json();return {sha:f.sha,data:clean(JSON.parse(decode(f.content)))};
    }
    function mode(){els.dialogBody.querySelectorAll("[data-favorite],[data-exclude],[data-restore]").forEach(el=>{el.disabled=busy;});els.dialogBody.querySelectorAll("[data-hide],[data-save-detail],#job-status,#job-memo").forEach(el=>{el.disabled=!token||busy||!loaded;});document.querySelector("#connect").hidden=!!token;document.querySelector("#disconnect").hidden=!token;document.querySelector("#import-label").hidden=!token;document.querySelector("#connect").disabled=busy;document.querySelector("#disconnect").disabled=busy;document.querySelector("#refresh-user").disabled=busy;render();}
    async function refreshUser(){
      if(busy)return;
      busy=true;token=readSessionToken();mode();
      try{
        userData=(await readRemote()).data;loaded=true;
        status.textContent=token?(sessionAvailable?"編集モード・同期済み":"編集モード・同期済み（ページ切替時は再認証が必要）"):"閲覧専用・同期済み";
      }catch(e){
        if(token&&e.status===401){
          clearToken();
          try{userData=(await readRemote("")).data;loaded=true;status.textContent="認証期限切れ・閲覧専用。再接続してください。";}
          catch(err){status.textContent=err.message;}
        }else{status.textContent=e.message;}
      }finally{busy=false;mode();}
    }
    async function savePatch(patches){
      if(!production||!token||busy||!loaded)return false;
      busy=true;mode();status.textContent="保存中…";
      try{
        for(let i=0;i<3;i++){
          const latest=await readRemote();
          const next=latest.data;
          for(const [id,patch] of Object.entries(patches))next.jobs[id]={...(next.jobs[id]||{}),...patch};
          const r=await fetch(api,{method:"PUT",headers:{...headers(token),"Content-Type":"application/json"},body:JSON.stringify({message:"Update job preferences",branch,sha:latest.sha,content:encode(JSON.stringify(next,null,2)+"\n")})});
          if(r.status===409)continue;
          if(!r.ok){if(r.status===401)clearToken();throw new Error("保存失敗 ("+r.status+")");}
          userData=next;status.textContent="保存完了・端末間同期済み";return true;
        }throw new Error("同時更新の競合が発生しました。再度お試しください。");
      }catch(e){if(e.status===401)clearToken();status.textContent=e.message+"（変更は未保存）";return false;}finally{busy=false;mode();}
    }
    function controls(job){
      const u=entry(job.id),disabled=!token||busy||!loaded?" disabled":"",actionDisabled=busy?" disabled":"";
      const removed=excluded(job);
      return `<div class="manager-row job-manager"><button class="button favorite-toggle ${u.favorite?"selected":""}" type="button" data-favorite="${escapeHTML(job.id)}" aria-pressed="${!!u.favorite}" aria-label="お気に入り"${actionDisabled}>${u.favorite?"★":"☆"}</button><span class="tag">${u.viewed?"既読":"未閲覧"}</span>${u.status?'<span class="tag">'+escapeHTML(u.status)+'</span>':""}<button class="button ghost" type="button" data-hide="${escapeHTML(job.id)}"${disabled}>${u.hidden?"復元":"非表示"}</button><button class="button ghost delete-job" type="button" ${removed?"data-restore":"data-exclude"}="${escapeHTML(job.id)}"${actionDisabled}>${removed?"削除を取り消す":"削除"}</button>${removed?'<span class="tag risk">削除済み</span>':""}</div>`;
    }
    function detailControls(job){const u=entry(job.id),d=!token||busy||!loaded?" disabled":"";return `<section class="detail-section"><h3>求人管理</h3>${controls(job)}<label>応募状況<select class="control" id="job-status"${d}>${statuses.map(s=>'<option value="'+escapeHTML(s)+'"'+((u.status||"")===s?" selected":"")+'>'+escapeHTML(s||"未設定")+'</option>').join("")}</select></label><label>公開メモ<textarea class="control job-memo" id="job-memo" maxlength="1000"${d}>${escapeHTML(u.memo||"")}</textarea></label><p class="public-warning">個人情報は入力しないでください。過去のメモもコミット履歴に残ります。</p><button type="button" class="button" data-save-detail="${escapeHTML(job.id)}"${d}>応募状況・メモを保存</button><p id="detail-save-status" role="status"></p></section>`;}
    const auth=document.querySelector("#auth-dialog");
    function openAuth(action=null){
      if(!production){status.textContent="編集認証は正式な公開URLでのみ利用できます";return;}
      if(busy||auth.open)return;
      pendingAction=action;
      document.querySelector("#auth-message").textContent=action?"操作を保存するにはGitHub認証が必要です。接続後に操作を続けます。":"GitHubのトークンで編集モードに接続します。";
      auth.showModal();
    }
    document.querySelector("#connect").onclick=()=>openAuth();
    document.querySelector("#auth-cancel").onclick=()=>{pendingAction=null;auth.close();};
    auth.addEventListener("cancel",e=>{if(busy){e.preventDefault();return;}pendingAction=null;});
    auth.addEventListener("close",()=>{document.querySelector("#pat").value="";if(!token)pendingAction=null;});
    document.querySelector("#auth-form").onsubmit=async e=>{
      e.preventDefault();if(busy||!production)return;
      const input=document.querySelector("#pat"),key=input.value.trim(),submit=auth.querySelector('[type="submit"]'),cancel=document.querySelector("#auth-cancel");
      input.value="";busy=true;submit.disabled=true;cancel.disabled=true;input.disabled=true;mode();
      document.querySelector("#auth-message").textContent="接続中…";
      try{
        const r=await fetch("https://api.github.com/repos/onkhi/job-research",{headers:headers(key),cache:"no-store"});
        if(!r.ok||!(await r.json()).permissions?.push)throw new Error("リポジトリの書き込み権限を確認できません");
        const remote=await readRemote(key);token=key;storeSessionToken(key);userData=remote.data;loaded=true;
        status.textContent=sessionAvailable?"編集モード・接続済み":"編集モード・接続済み（ページ切替時は再認証が必要）";
        const action=pendingAction;pendingAction=null;
        if(auth.open)auth.close();busy=false;mode();
        if(action)await performAction(action);
      }catch(e){document.querySelector("#auth-message").textContent=e.message+"。トークンを確認して再試行してください。";status.textContent=e.message;}
      finally{busy=false;submit.disabled=false;cancel.disabled=false;input.disabled=false;mode();}
    };
    document.querySelector("#disconnect").onclick=()=>{clearToken();status.textContent="閲覧専用";mode();};
    document.querySelector("#refresh-user").onclick=refreshUser;
    document.querySelector("#user-filter").onchange=render;
    document.querySelector("#export-user").onclick=()=>{if(!loaded){status.textContent="同期してから出力してください";return;}const url=URL.createObjectURL(new Blob([JSON.stringify(userData,null,2)],{type:"application/json"}));const link=document.createElement("a");link.href=url;link.download="user_data.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
    document.querySelector("#import-user").onchange=async e=>{const file=e.target.files[0];e.target.value="";if(!file||!token||busy)return;try{if(file.size>1000000)throw new Error("ファイルが大きすぎます");const incoming=clean(JSON.parse(await file.text()));if(confirm("取り込むデータは公開されます。個人情報が含まれないことを確認しましたか？既存データに項目単位で統合します。"))await savePatch(incoming.jobs);}catch(err){status.textContent=err.message;}};
    async function performAction(action){
      if(!token||busy||!loaded)return;
      const job=jobs.find(j=>j.id===action.id);if(!job)return;
      const id=job.id,u=entry(id);
      let patches={};
      if(action.type==="favorite")patches[id]={favorite:action.value};
      else if(action.type==="hide")patches[id]={hidden:action.value};
      else if(action.type==="exclude") {
        if(!confirm("この求人を削除し、今後の調査でも同じ求人を除外しますか？削除済み一覧から取り消せます。"))return;
        patches[id]={excluded:true,identity:identity(job)};
      }else if(action.type==="restore"){
        const ids=exclusionIds(job);for(const key of ids)patches[key]={excluded:false};
      }else if(action.type==="detail"){
        const patch=Object.fromEntries(Object.entries(action.values).filter(([k,v])=>v!==(u[k]||"")));
        if(!Object.keys(patch).length)return;
        if("memo" in patch&&!confirm("このメモは公開されます。個人情報を含まないことを確認しましたか？"))return;
        patches[id]=patch;
      }
      if(!Object.keys(patches).length)return;
      const ok=await savePatch(patches);
      if(els.dialog.open&&els.dialogBody.querySelector("[data-save-detail]")?.dataset.saveDetail===id){
        if(action.type==="exclude"&&ok){els.dialog.close();return;}
        if(action.type==="detail"){document.querySelector("#detail-save-status").textContent=ok?"保存完了":"未保存。再度お試しください。";}
        else if(ok){
          const old=els.dialogBody.querySelector(".job-manager");
          if(old)old.outerHTML=controls(job);
          const msg=document.querySelector("#detail-save-status");if(msg)msg.textContent="保存完了";
        }else {const msg=document.querySelector("#detail-save-status");if(msg)msg.textContent="未保存。再度お試しください。";}
      }
    }
    document.addEventListener("click",async e=>{
      const b=e.target.closest("[data-favorite],[data-hide],[data-save-detail],[data-exclude],[data-restore]");if(!b||busy)return;
      const id=b.dataset.favorite||b.dataset.hide||b.dataset.saveDetail||b.dataset.exclude||b.dataset.restore;if(!validIds.has(id))return;
      let action;
      if(b.hasAttribute("data-favorite"))action={id,type:"favorite",value:!entry(id).favorite};
      else if(b.hasAttribute("data-hide"))action={id,type:"hide",value:!entry(id).hidden};
      else if(b.hasAttribute("data-exclude"))action={id,type:"exclude"};
      else if(b.hasAttribute("data-restore"))action={id,type:"restore"};
      else action={id,type:"detail",values:{status:document.querySelector("#job-status").value,memo:document.querySelector("#job-memo").value}};
      if(!token){openAuth(action);return;}
      await performAction(action);
    });

    function escapeHTML(value) {
      return String(value).replace(/[&<>'"]/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[char]));
    }

    function safeHref(value) {
      if (!value) return "";
      try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol) ? escapeHTML(url.href) : "";
      } catch (_) {
        return "";
      }
    }

    function linksTemplate(job) {
      const companyUrl = safeHref(job.companyUrl);
      const jobUrl = safeHref(job.jobUrl);
      return `<div class="job-links">
        ${companyUrl ? `<a class="source-link" href="${companyUrl}" target="_blank" rel="noopener noreferrer">企業公式サイト</a>` : '<span class="link-pending">企業公式サイト未確認</span>'}
        ${jobUrl ? `<a class="source-link" href="${jobUrl}" target="_blank" rel="noopener noreferrer">${job.closed ? "掲載終了ページ" : "求人掲載ページ"}</a>` : '<span class="link-pending">求人ページ未確認</span>'}
      </div>`;
    }

    function searchable(job) {
      return [job.company, job.role, job.area, job.additionalArea, job.location, job.employment, job.pay, job.summary, job.commute, job.remotePolicy, job.remoteEvidence,
        ...job.tasks, ...job.fit, ...job.concerns].join(" ").toLocaleLowerCase("ja");
    }

    function getFilteredJobs() {
      const query = state.search.trim().toLocaleLowerCase("ja");
      const result = jobs.filter(job => {
        const u=entry(job.id),f=document.querySelector("#user-filter").value;
        if(f==="excluded")return u.excluded===true;
        if(excluded(job))return false;
        if(f==="hidden"? !u.hidden : u.hidden && f!=="favorite") return false;
        if(f==="favorite"&&!u.favorite || f==="unread"&&u.viewed || f==="closed"&&!job.closed)return false;
        if (query && !searchable(job).includes(query)) return false;
        if (state.newOnly && !job.isNew) return false;
        if (state.area !== "all" && (remotePage ? (state.area==="zero" ? job.fullRemote!==true : job.officeDaysPerMonth!==1) : (job.area !== state.area && job.additionalArea !== state.area))) return false;
        if (state.employment !== "all" && job.employment !== state.employment) return false;
        if (Number.isFinite(state.maxHours) && (job.weeklyHours === null || job.weeklyHours > state.maxHours)) return false;
        if (job.holidays < state.minHolidays) return false;
        return true;
      });

      const sorters = {
        rank: (a, b) => a.rank - b.rank,
        fit: (a, b) => b.fitScore - a.fitScore || a.rank - b.rank,
        hours: (a, b) => (a.weeklyHours ?? Infinity) - (b.weeklyHours ?? Infinity) || a.rank - b.rank,
        holidays: (a, b) => b.holidays - a.holidays || a.rank - b.rank,
        overtime: (a, b) => (a.overtime ?? Infinity) - (b.overtime ?? Infinity) || a.rank - b.rank
      };
      return result.sort((a, b) => Number(Boolean(a.closed)) - Number(Boolean(b.closed)) || sorters[state.sort](a, b));
    }

    function riskTag(job) {
      if (job.overtime >= 20) return '<span class="tag risk">残業注意</span>';
      if (job.weeklyHours !== null && job.weeklyHours <= 35) return '<span class="tag">週35時間以下</span>';
      if (job.remote) return '<span class="tag">在宅制度あり</span>';
      return "";
    }

    function statusTag(job) {
      if (job.closed) return '<span class="tag risk">掲載終了</span>';
      if (job.isNew) return '<span class="tag new">NEW</span>';
      return "";
    }

    function cardTemplate(job) {
      return `
        <article class="job-card ${job.priority === 1 ? "is-priority" : ""}">
          <div class="card-main">
            <div class="card-top">
              <div>
                <span class="rank">${job.closed ? "過去の掲載" : escapeHTML(rankLabel(job))}</span>
                <h3 class="job-title">${escapeHTML(job.role)}</h3>
                <p class="company">${escapeHTML(job.company)}｜${escapeHTML(job.location)}</p>
              </div>
              <div class="grade" aria-label="適合評価 ${escapeHTML(job.grade)}">${escapeHTML(job.grade)}<small>${escapeHTML(job.fitScore)}点</small></div>
            </div>
            <div class="tags">
              <span class="tag">${escapeHTML(job.employment)}</span>
              <span class="tag">${escapeHTML(job.area)}</span>
              ${statusTag(job)}
              ${job.fullRemote===true?'<span class="tag remote-tag">完全在宅</span>':job.officeDaysPerMonth===1?'<span class="tag remote-tag">月1回以下出社</span>':""}
              ${job.commute?.includes("要確認") ? '<span class="tag warn">通勤要確認</span>' : ""}
              ${riskTag(job)}
              ${job.verified.includes("未確認") || job.verified.includes("要") ? '<span class="tag warn">要確認項目あり</span>' : ""}
            </div>
            ${controls(job)}
            ${linksTemplate(job)}
            <dl class="job-stats">
              <div class="job-stat"><dt>勤務時間</dt><dd>${escapeHTML(job.hoursLabel)}</dd></div>
              <div class="job-stat"><dt>給与</dt><dd>${escapeHTML(job.pay)}</dd></div>
              <div class="job-stat"><dt>休日</dt><dd>${escapeHTML(job.holidaysLabel)}</dd></div>
              <div class="job-stat"><dt>残業</dt><dd>${escapeHTML(job.overtimeLabel)}</dd></div>
            </dl>
            ${job.remotePolicy?`<p class="remote-policy"><strong>在宅条件：</strong>${escapeHTML(job.remotePolicy)}</p>`:""}
            <p class="card-summary">${escapeHTML(job.summary)}</p>
            <p class="concern"><strong>主な懸念：</strong>${escapeHTML(job.concerns[0])}</p>
          </div>
          <div class="card-actions">
            <span class="priority-label">応募優先度<strong>${escapeHTML(job.priorityLabel)}</strong></span>
            <button class="detail-button" type="button" data-detail="${escapeHTML(job.id)}">詳細を見る</button>
          </div>
        </article>`;
    }

    function tableRowTemplate(job) {
      return `
        <tr>
          <td>${displayRanks.has(job.id) ? escapeHTML(displayRanks.get(job.id)) : "—"}</td>
          <td><strong>${escapeHTML(job.role)}</strong><small>${escapeHTML(job.company)}</small>${statusTag(job)}${controls(job)}${linksTemplate(job)}</td>
          <td>${escapeHTML(job.location)}<small>${escapeHTML(job.area)}</small>${job.remotePolicy?`<small>${escapeHTML(job.remotePolicy)}</small>`:""}</td>
          <td>${escapeHTML(job.hoursLabel)}</td>
          <td>${escapeHTML(job.pay)}</td>
          <td>${escapeHTML(job.holidaysLabel)}</td>
          <td>${escapeHTML(job.overtimeLabel)}</td>
          <td><strong>${escapeHTML(job.grade)}・${escapeHTML(job.fitScore)}点</strong><small>${escapeHTML(job.priorityLabel)}</small></td>
          <td>${escapeHTML(job.concerns[0])}</td>
          <td><button class="detail-button" type="button" data-detail="${escapeHTML(job.id)}">詳細</button></td>
        </tr>`;
    }

    function render() {
      displayRanks=buildDisplayRanks(jobs,excluded);
      const filtered = getFilteredJobs();
      updateOverview();
      if(els.dialog.open){const id=els.dialogBody.querySelector("[data-save-detail]")?.dataset.saveDetail;const job=jobs.find(item=>item.id===id);if(job)els.dialogSubtitle.textContent=detailSubtitle(job);}
      els.grid.innerHTML = filtered.map(cardTemplate).join("");
      els.tableBody.innerHTML = filtered.map(tableRowTemplate).join("");
      els.count.innerHTML = `<strong>${filtered.length}件</strong>を表示（削除を除く${jobs.filter(j=>!excluded(j)).length}件）`;
      els.newOnly.classList.toggle("active", state.newOnly);
      els.newOnly.setAttribute("aria-pressed", String(state.newOnly));
      els.empty.style.display = filtered.length ? "none" : "block";
      updateView();
    }

    function updateView() {
      const card = state.view === "card";
      els.grid.style.display = card ? "grid" : "none";
      els.tableWrap.style.display = card ? "none" : "block";
      els.cardView.classList.toggle("active", card);
      els.tableView.classList.toggle("active", !card);
      els.cardView.setAttribute("aria-pressed", String(card));
      els.tableView.setAttribute("aria-pressed", String(!card));
    }

    function listHTML(items) {
      return `<ul>${items.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul>`;
    }

    function showDetail(id) {
      const job = jobs.find(item => item.id === id);
      if (!job) return;
      els.dialogTitle.textContent = `${job.role}`;
      els.dialogSubtitle.textContent = detailSubtitle(job);
      els.dialogBody.innerHTML = `
        ${detailControls(job)}
        <div class="detail-hero">
          <div class="detail-kpi"><span>適合度</span><strong>${escapeHTML(job.grade)}・${escapeHTML(job.fitScore)}点</strong></div>
          <div class="detail-kpi"><span>勤務時間</span><strong>${escapeHTML(job.hoursLabel)}</strong></div>
          <div class="detail-kpi"><span>休日</span><strong>${escapeHTML(job.holidaysLabel)}</strong></div>
          <div class="detail-kpi"><span>応募優先度</span><strong>${escapeHTML(job.priorityLabel)}</strong></div>
        </div>
        <div class="priority-callout"><strong>この求人の位置づけ</strong><p>${escapeHTML(job.summary)}</p></div>
        ${job.remotePolicy ? `<section class="detail-section"><h3>フルリモートの条件</h3><p>${escapeHTML(job.remotePolicy)}</p><p>${escapeHTML(job.remoteEvidence||"詳細は求人票で確認")}</p></section>`:""}
        ${job.commute ? `<section class="detail-section"><h3>通勤・アクセス</h3><p>${escapeHTML(job.commute)}</p></section>` : ""}
        <section class="detail-section"><h3>主な仕事内容</h3>${listHTML(job.tasks)}</section>
        <section class="detail-section"><h3>合う理由</h3>${listHTML(job.fit)}</section>
        <section class="detail-section"><h3>懸念点</h3>${listHTML(job.concerns)}</section>
        <section class="detail-section"><h3>応募前に確認すること</h3>${listHTML(job.checks)}</section>
        <section class="detail-section"><h3>関連リンク</h3>${linksTemplate(job)}</section>
        <section class="detail-section"><h3>調査時の補足</h3><p>${escapeHTML(job.verified)}。求人条件は変更されるため、応募前に最新の募集要項で再確認してください。</p></section>`;
      els.dialog.showModal();
      if(token&&!busy&&!entry(job.id).viewed)void savePatch({[job.id]:{viewed:true}}).then(ok=>{if(ok&&els.dialog.open&&els.dialogBody.querySelector("[data-save-detail]")?.dataset.saveDetail===job.id){const tag=els.dialogBody.querySelector(".job-manager .tag");if(tag)tag.textContent="既読";}});
    }

    function syncState() {
      state.search = els.search.value;
      state.area = els.area.value;
      state.employment = els.employment.value;
      state.maxHours = els.hours.value === "all" ? Infinity : Number(els.hours.value);
      state.minHolidays = Number(els.holidays.value);
      state.sort = els.sort.value;
      render();
    }

    [els.search, els.area, els.employment, els.hours, els.holidays, els.sort].forEach(control => {
      control.addEventListener(control === els.search ? "input" : "change", syncState);
    });

    els.cardView.addEventListener("click", () => { state.view = "card"; updateView(); });
    els.tableView.addEventListener("click", () => { state.view = "table"; updateView(); });
    els.newOnly.addEventListener("click", () => { state.newOnly = !state.newOnly; render(); });
    els.print.addEventListener("click", () => window.print());
    els.reset.addEventListener("click", () => {
      els.search.value = ""; els.area.value = "all"; els.employment.value = "all";
      els.hours.value = "all"; els.holidays.value = "0"; els.sort.value = "rank";
      state.newOnly = false;
      document.querySelector("#user-filter").value="all";
      syncState();
    });

    document.addEventListener("click", event => {
      const button = event.target.closest("[data-detail]");
      if (button) showDetail(button.dataset.detail);
    });

    els.dialogClose.addEventListener("click", () => els.dialog.close());
    els.dialog.addEventListener("click", event => {
      if (event.target === els.dialog) els.dialog.close();
    });

    function updateOverview(){
      const visible=jobs.filter(j=>!excluded(j)),active=visible.filter(j=>!j.closed),newCount=active.filter(j=>j.isNew).length;
      document.querySelector("#job-total").textContent=visible.length+"件";
      document.querySelector("#jobs-title").textContent="求人"+visible.length+"件を比較";
      document.querySelector("#job-summary").textContent="今回追加"+newCount+"件・掲載終了"+visible.filter(j=>j.closed).length+"件・削除"+(jobs.length-visible.length)+"件";
      document.querySelector("#research-date").textContent="調査基準日："+(report.updatedAt||"初回調査前");
      document.querySelector("#research-eyebrow").textContent=(remotePage?"REMOTE JOB RESEARCH":"FUKUOKA JOB RESEARCH")+" / "+(report.updatedAt?report.updatedAt.replaceAll("-","."):"初回調査前");
      document.querySelector("#research-lead").textContent=(remotePage?"福岡から勤務できる全国の完全在宅・月1回以下出社の求人を比較。":"福岡市東区・博多区・糟屋郡と周辺の通勤可能エリアの求人を比較。")+(remotePage&&!report.updatedAt?"初回調査後に求人が表示されます。":"今回の追加は"+newCount+"件です。");
      const count=document.querySelector("#candidate-count");if(count)count.textContent=Math.min(active.length,15)+"件";
      const empty=document.querySelector("#empty-state p");if(remotePage&&empty)empty.textContent=!report.updatedAt?"初回の定期調査で求人を追加します。":"条件を一つ緩めるか、「条件を解除」を押してください。";
      document.querySelector("#first-wave").replaceChildren(...active.sort((a,b)=>a.rank-b.rank).slice(0,15).map(j=>{const el=document.createElement("div");el.className="first-wave-item";const name=document.createElement("strong");name.textContent=j.company;const note=document.createElement("span");note.textContent=j.priorityLabel;el.append(name,note);return el;}));
      els.sevenHourCount.textContent=active.filter(j=>j.dailyHours===7).length+"件";
    }
    render();
    void refreshUser();
    window.addEventListener("focus",()=>{if(!els.dialog.open&&!auth.open&&!busy)void refreshUser();});
    window.addEventListener("pageshow",event=>{if(event.persisted&&!busy)void refreshUser();});
})().catch(error=>{document.querySelector("#result-count").textContent="読み込み失敗："+error.message;});
