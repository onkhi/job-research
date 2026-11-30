"use strict";
(async function(){
const response=await fetch("./jobs.json",{cache:"no-store"});if(!response.ok)throw new Error("求人データを取得できません");const report=await response.json();const jobs=report.jobs;if(!Array.isArray(jobs)||new Set(jobs.map(j=>j.id)).size!==jobs.length||jobs.some(j=>typeof j.id!=="string"||!/^job-[A-Za-z0-9-]+$/.test(j.id)))throw new Error("求人IDが不正です");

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
    const production = location.origin === "https://onkhi.github.io" && /^\/job-research\/(?:index\.html)?$/.test(location.pathname);
    const status = document.querySelector("#sync-status");
    const statuses = ["","検討中","応募済","面接","内定","見送り"];
    const validIds = new Set(jobs.map(j=>j.id));
    let token = "", userData = {version:1,jobs:{}}, busy = false, loaded = false;
    const entry = id => userData.jobs[id] || {};
    function clean(data) {
      if(!data || data.version !== 1 || !data.jobs || typeof data.jobs !== "object" || Array.isArray(data.jobs)) throw new Error("保存データの形式が不正です");
      const result = {version:1,jobs:{}};
      for(const [id,v] of Object.entries(data.jobs)) {
        if(!/^job-[A-Za-z0-9-]+$/.test(id)||!v||typeof v!=="object"||Array.isArray(v)) throw new Error("求人データの形式が不正です");
        const item={};
        for(const k of ["favorite","viewed","hidden"]) if(typeof v[k]==="boolean") item[k]=v[k];
        if(statuses.includes(v.status)) item.status=v.status;
        if(typeof v.memo==="string") item.memo=v.memo.slice(0,1000);
        result.jobs[id]=item;
      }
      return result;
    }
    const headers = key => ({Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(key?{Authorization:"Bearer "+key}:{})});
    function decode(s){return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,"")),c=>c.charCodeAt(0)));}
    function encode(s){const bytes=new TextEncoder().encode(s);let b="";for(const byte of bytes)b+=String.fromCharCode(byte);return btoa(b);}
    async function readRemote(key=token) {
      const r=await fetch(api+"?ref="+branch,{headers:headers(key),cache:"no-store"});
      if(!r.ok)throw new Error("GitHub 読み込み失敗 ("+r.status+")");
      const f=await r.json();return {sha:f.sha,data:clean(JSON.parse(decode(f.content)))};
    }
    function mode(){els.dialogBody.querySelectorAll("[data-favorite],[data-hide],[data-save-detail],#job-status,#job-memo").forEach(el=>{el.disabled=!token||busy||!loaded;});document.querySelector("#connect").hidden=!!token;document.querySelector("#disconnect").hidden=!token;document.querySelector("#import-label").hidden=!token;document.querySelector("#connect").disabled=busy;document.querySelector("#disconnect").disabled=busy;document.querySelector("#refresh-user").disabled=busy;render();}
    async function refreshUser(){if(busy)return;busy=true;mode();try{userData=(await readRemote()).data;loaded=true;status.textContent=token?"編集モード・同期済み":"閲覧専用・同期済み";}catch(e){status.textContent=e.message;}finally{busy=false;mode();}}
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
          if(!r.ok)throw new Error("保存失敗 ("+r.status+")");
          userData=next;status.textContent="保存完了・端末間同期済み";return true;
        }throw new Error("同時更新の競合が発生しました。再度お試しください。");
      }catch(e){status.textContent=e.message+"（変更は未保存）";return false;}finally{busy=false;mode();}
    }
    function controls(job){
      const u=entry(job.id),disabled=!token||busy||!loaded?" disabled":"";
      return `<div class="manager-row job-manager"><button class="button favorite-toggle ${u.favorite?"selected":""}" type="button" data-favorite="${escapeHTML(job.id)}" aria-pressed="${!!u.favorite}" aria-label="お気に入り"${disabled}>${u.favorite?"★":"☆"}</button><span class="tag">${u.viewed?"既読":"未閲覧"}</span>${u.status?'<span class="tag">'+escapeHTML(u.status)+'</span>':""}<button class="button ghost" type="button" data-hide="${escapeHTML(job.id)}"${disabled}>${u.hidden?"復元":"非表示"}</button></div>`;
    }
    function detailControls(job){const u=entry(job.id),d=!token||busy||!loaded?" disabled":"";return `<section class="detail-section"><h3>求人管理</h3>${controls(job)}<label>応募状況<select class="control" id="job-status"${d}>${statuses.map(s=>'<option value="'+escapeHTML(s)+'"'+((u.status||"")===s?" selected":"")+'>'+escapeHTML(s||"未設定")+'</option>').join("")}</select></label><label>公開メモ<textarea class="control job-memo" id="job-memo" maxlength="1000"${d}>${escapeHTML(u.memo||"")}</textarea></label><p class="public-warning">個人情報は入力しないでください。過去のメモもコミット履歴に残ります。</p><button type="button" class="button" data-save-detail="${escapeHTML(job.id)}"${d}>応募状況・メモを保存</button><p id="detail-save-status" role="status"></p></section>`;}
    const auth=document.querySelector("#auth-dialog");
    document.querySelector("#connect").onclick=()=>{if(!production){status.textContent="編集認証は正式な公開URLでのみ利用できます";return;}auth.showModal();};
    document.querySelector("#auth-cancel").onclick=()=>auth.close();
    auth.addEventListener("close",()=>{document.querySelector("#pat").value="";});
    document.querySelector("#auth-form").onsubmit=async e=>{
      e.preventDefault();if(busy||!production)return;const key=document.querySelector("#pat").value.trim();document.querySelector("#pat").value="";auth.close();busy=true;mode();
      try{const r=await fetch("https://api.github.com/repos/onkhi/job-research",{headers:headers(key),cache:"no-store"});if(!r.ok||!(await r.json()).permissions?.push)throw new Error("リポジトリの書き込み権限を確認できません");const remote=await readRemote(key);token=key;userData=remote.data;loaded=true;status.textContent="編集モード・接続済み（書き込みは初回保存時に確認）";}catch(e){status.textContent=e.message;}finally{busy=false;mode();}
    };
    document.querySelector("#disconnect").onclick=()=>{token="";status.textContent="閲覧専用";mode();};
    document.querySelector("#refresh-user").onclick=refreshUser;
    document.querySelector("#user-filter").onchange=render;
    document.querySelector("#export-user").onclick=()=>{if(!loaded){status.textContent="同期してから出力してください";return;}const url=URL.createObjectURL(new Blob([JSON.stringify(userData,null,2)],{type:"application/json"}));const link=document.createElement("a");link.href=url;link.download="user_data.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
    document.querySelector("#import-user").onchange=async e=>{const file=e.target.files[0];e.target.value="";if(!file||!token||busy)return;try{if(file.size>1000000)throw new Error("ファイルが大きすぎます");const incoming=clean(JSON.parse(await file.text()));if(confirm("取り込むデータは公開されます。個人情報が含まれないことを確認しましたか？既存データに項目単位で統合します。"))await savePatch(incoming.jobs);}catch(err){status.textContent=err.message;}};
    document.addEventListener("click",async e=>{
      const b=e.target.closest("[data-favorite],[data-hide],[data-save-detail]");if(!b||!token||busy)return;
      const id=b.dataset.favorite||b.dataset.hide||b.dataset.saveDetail;if(!validIds.has(id))return;
      const patch=b.dataset.favorite?{favorite:!entry(id).favorite}:b.dataset.hide?{hidden:!entry(id).hidden}:Object.fromEntries(Object.entries({status:document.querySelector("#job-status").value,memo:document.querySelector("#job-memo").value}).filter(([k,v])=>v!==(entry(id)[k]||""))); if(!Object.keys(patch).length)return;
      if(b.dataset.saveDetail&&patch.memo!== (entry(id).memo||"")&&!confirm("このメモは公開されます。個人情報を含まないことを確認しましたか？"))return;
      b.disabled=true;const ok=await savePatch({[id]:patch});b.disabled=!token||busy||!loaded;
      if(els.dialog.open && els.dialogBody.querySelector("[data-save-detail]")?.dataset.saveDetail===id){if(b.dataset.saveDetail){document.querySelector("#detail-save-status").textContent=ok?"保存完了":"未保存。再度お試しください。";}else if(ok){b.textContent=b.dataset.favorite?(entry(id).favorite?"★":"☆"):(entry(id).hidden?"復元":"非表示");if(b.dataset.favorite){b.classList.toggle("selected",!!entry(id).favorite);b.setAttribute("aria-pressed",String(!!entry(id).favorite));}}}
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
      return [job.company, job.role, job.area, job.additionalArea, job.location, job.employment, job.pay, job.summary, job.commute,
        ...job.tasks, ...job.fit, ...job.concerns].join(" ").toLocaleLowerCase("ja");
    }

    function getFilteredJobs() {
      const query = state.search.trim().toLocaleLowerCase("ja");
      const result = jobs.filter(job => {
        const u=entry(job.id),f=document.querySelector("#user-filter").value;
        if(f==="hidden"? !u.hidden : u.hidden && f!=="favorite") return false;
        if(f==="favorite"&&!u.favorite || f==="unread"&&u.viewed || f==="closed"&&!job.closed)return false;
        if (query && !searchable(job).includes(query)) return false;
        if (state.newOnly && !job.isNew) return false;
        if (state.area !== "all" && job.area !== state.area && job.additionalArea !== state.area) return false;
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
                <span class="rank">${job.closed ? "過去の掲載" : `総合 ${escapeHTML(job.rank)}位`}</span>
                <h3 class="job-title">${escapeHTML(job.role)}</h3>
                <p class="company">${escapeHTML(job.company)}｜${escapeHTML(job.location)}</p>
              </div>
              <div class="grade" aria-label="適合評価 ${escapeHTML(job.grade)}">${escapeHTML(job.grade)}<small>${escapeHTML(job.fitScore)}点</small></div>
            </div>
            <div class="tags">
              <span class="tag">${escapeHTML(job.employment)}</span>
              <span class="tag">${escapeHTML(job.area)}</span>
              ${statusTag(job)}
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
          <td>${job.closed ? "—" : escapeHTML(job.rank)}</td>
          <td><strong>${escapeHTML(job.role)}</strong><small>${escapeHTML(job.company)}</small>${statusTag(job)}${controls(job)}${linksTemplate(job)}</td>
          <td>${escapeHTML(job.location)}<small>${escapeHTML(job.area)}</small></td>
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
      const filtered = getFilteredJobs();
      els.grid.innerHTML = filtered.map(cardTemplate).join("");
      els.tableBody.innerHTML = filtered.map(tableRowTemplate).join("");
      els.count.innerHTML = `<strong>${filtered.length}件</strong>を表示（全${jobs.length}件）`;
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
      els.dialogSubtitle.textContent = `${job.company}｜${job.location}｜${job.closed ? "掲載終了" : `総合${escapeHTML(job.rank)}位`}`;
      els.dialogBody.innerHTML = `
        ${detailControls(job)}
        <div class="detail-hero">
          <div class="detail-kpi"><span>適合度</span><strong>${escapeHTML(job.grade)}・${escapeHTML(job.fitScore)}点</strong></div>
          <div class="detail-kpi"><span>勤務時間</span><strong>${escapeHTML(job.hoursLabel)}</strong></div>
          <div class="detail-kpi"><span>休日</span><strong>${escapeHTML(job.holidaysLabel)}</strong></div>
          <div class="detail-kpi"><span>応募優先度</span><strong>${escapeHTML(job.priorityLabel)}</strong></div>
        </div>
        <div class="priority-callout"><strong>この求人の位置づけ</strong><p>${escapeHTML(job.summary)}</p></div>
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

    document.querySelector("#job-total").textContent = jobs.length + "件";
document.querySelector("#jobs-title").textContent = "求人" + jobs.length + "件を比較";
document.querySelector("#job-summary").textContent = "今回追加" + jobs.filter(j=>j.isNew&&!j.closed).length + "件・掲載終了" + jobs.filter(j=>j.closed).length + "件を含む";
document.querySelector("#research-date").textContent = "調査基準日：" + report.updatedAt;
document.querySelector("#research-eyebrow").textContent = "FUKUOKA JOB RESEARCH / " + report.updatedAt.replaceAll("-",".");
document.querySelector("#research-lead").textContent = "福岡市東区・博多区・糟屋郡と周辺の通勤可能エリアの求人を比較。今回の追加は" + jobs.filter(j=>j.isNew&&!j.closed).length + "件です。";
document.querySelector("#first-wave").replaceChildren(...jobs.filter(j=>!j.closed).sort((a,b)=>a.rank-b.rank).slice(0,15).map(j=>{const el=document.createElement("div");el.className="first-wave-item";const name=document.createElement("strong");name.textContent=j.company;const note=document.createElement("span");note.textContent=j.priorityLabel;el.append(name,note);return el;}));
els.sevenHourCount.textContent = `${jobs.filter(job => !job.closed && job.dailyHours === 7).length}件`;
    render();
    void refreshUser();
    window.addEventListener("focus",()=>{if(!els.dialog.open&&!auth.open&&!busy)void refreshUser();});
})().catch(error=>{document.querySelector("#result-count").textContent="読み込み失敗："+error.message;});
