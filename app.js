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
                <span class="rank">${job.closed ? "過去の掲載" : `総合 ${job.rank}位`}</span>
                <h3 class="job-title">${escapeHTML(job.role)}</h3>
                <p class="company">${escapeHTML(job.company)}｜${escapeHTML(job.location)}</p>
              </div>
              <div class="grade" aria-label="適合評価 ${escapeHTML(job.grade)}">${escapeHTML(job.grade)}<small>${job.fitScore}点</small></div>
            </div>
            <div class="tags">
              <span class="tag">${escapeHTML(job.employment)}</span>
              <span class="tag">${escapeHTML(job.area)}</span>
              ${statusTag(job)}
              ${job.commute?.includes("要確認") ? '<span class="tag warn">通勤要確認</span>' : ""}
              ${riskTag(job)}
              ${job.verified.includes("未確認") || job.verified.includes("要") ? '<span class="tag warn">要確認項目あり</span>' : ""}
            </div>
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
          <td>${job.closed ? "—" : job.rank}</td>
          <td><strong>${escapeHTML(job.role)}</strong><small>${escapeHTML(job.company)}</small>${statusTag(job)}${linksTemplate(job)}</td>
          <td>${escapeHTML(job.location)}<small>${escapeHTML(job.area)}</small></td>
          <td>${escapeHTML(job.hoursLabel)}</td>
          <td>${escapeHTML(job.pay)}</td>
          <td>${escapeHTML(job.holidaysLabel)}</td>
          <td>${escapeHTML(job.overtimeLabel)}</td>
          <td><strong>${escapeHTML(job.grade)}・${job.fitScore}点</strong><small>${escapeHTML(job.priorityLabel)}</small></td>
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
      els.dialogSubtitle.textContent = `${job.company}｜${job.location}｜${job.closed ? "掲載終了" : `総合${job.rank}位`}`;
      els.dialogBody.innerHTML = `
        <div class="detail-hero">
          <div class="detail-kpi"><span>適合度</span><strong>${escapeHTML(job.grade)}・${job.fitScore}点</strong></div>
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
  
})().catch(error=>{document.querySelector("#result-count").textContent="読み込み失敗："+error.message;});
