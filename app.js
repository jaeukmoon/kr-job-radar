/* KR Job Radar — dashboard + in-browser skill matching */
"use strict";

/* ---------------------------------------------------------- data load -- */
let DATA = window.JOBS_DATA || null;
let jobs = [];
let state = { segment: "large", sector: "all", military: "all", company: "all", newOnly: false, sort: "recent", search: "",
              degree: "all", degreeSection: "all", trendScope: "pref", trendFilter: null, period: "all", deadline: "open", savedOnly: false };
let savedJobs = new Set();
try { savedJobs = new Set(JSON.parse(localStorage.getItem("kjr_saved") || "[]")); } catch (_) {}
let matchScores = new Map();   // job id -> result of SkillMatch score()
// The Claude API features are gone: do not leave a visitor's key or resume text behind in the browser.
for (const key of ["kjr_api_key", "kjr_api_model", "kjr_cv"]) localStorage.removeItem(key);

async function init() {
  if (!DATA) {
    try { DATA = await (await fetch("data/jobs.json")).json(); }
    catch (e) {
      document.getElementById("jobList").innerHTML =
        '<div class="empty">데이터 로드 실패 — data/jobs.js 생성 후 새로고침하세요.</div>';
      return;
    }
  }
  jobs = DATA.jobs || [];
  document.getElementById("genDate").textContent = DATA.generated || "-";
  const age = JobInsights.daysTo(DATA.generated);
  const notice = document.getElementById("freshnessNotice");
  notice.hidden = age !== null && age >= -2;
  notice.textContent = age === null ? "국내 공고 수집 날짜를 확인할 수 없습니다." :
    `국내 공고는 ${-age}일 전 수집 자료입니다. 최신 모집 상태는 원문을 확인해 주세요.`;
  renderChips();
  render();
  renderProfile();
  if (hasProfile()) applyProfile();
}

/* ------------------------------------------------- 대기업 / 스타트업 -- */
const OWNERSHIP = { listed: "상장", subsidiary: "대기업 계열", foreign: "해외 기업" };
const CHIP_LIMIT = 24;   // the startup tab has 130+ companies; the rest open on request
let allChips = false;

function segmentJobs() {
  return jobs.filter(j => (j.segment || "large") === state.segment);
}
function selectSegment(segment) {
  if (segment === state.segment) return;
  state.segment = segment;
  Object.assign(state, { sector: "all", military: "all", company: "all", trendFilter: null });
  document.getElementById("militaryFilter").value = "all";
  allChips = false;
  renderChips();
  render();
}

/* ------------------------------------------------------------ filters -- */
function renderSectors() {
  const box = document.getElementById("sectorChips");
  const startup = state.segment === "startup";
  box.hidden = document.getElementById("militaryLabel").hidden =
    document.getElementById("militaryHelp").hidden = !startup;
  if (!startup) return;
  const pool = segmentJobs();
  box.innerHTML = [["all", "전체 분야"], ...Object.entries(JobFilter.SECTORS)].map(([id, name]) => {
    const n = id === "all" ? pool.length : pool.filter(j => j.sector === id).length;
    return `<button class="chip${state.sector === id ? " active" : ""}" data-s="${id}">${esc(name)} <span class="n">${n}</span></button>`;
  }).join("");
  box.querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => {
    Object.assign(state, { sector: b.dataset.s, company: "all" });
    allChips = false;
    renderChips();
    render();
  }));
}

function renderChips() {
  renderSectors();
  const pool = segmentJobs().filter(j => state.sector === "all" || j.sector === state.sector);
  const counts = {};
  for (const j of pool) counts[j.company] = (counts[j.company] || 0) + 1;
  const box = document.getElementById("companyChips");
  const companies = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const shown = allChips || state.segment === "large" ? companies : companies.slice(0, CHIP_LIMIT);
  let html = `<button class="chip active" data-c="all">전체 <span class="n">${pool.length}</span></button>`;
  for (const [c, n] of shown) {
    html += `<button class="chip" data-c="${esc(c)}">${esc(c)} <span class="n">${n}</span></button>`;
  }
  if (shown.length < companies.length) {
    html += `<button class="chip more" id="moreCompanies">회사 ${companies.length - shown.length}곳 더 보기</button>`;
  }
  box.innerHTML = html;
  document.getElementById("moreCompanies")?.addEventListener("click", () => {
    const current = state.company;
    allChips = true;
    renderChips();
    box.querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x.dataset.c === current));
  });
  box.querySelectorAll(".chip:not(.more)").forEach(b => b.addEventListener("click", () => {
    state.company = b.dataset.c;
    box.querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === b));
    render();
  }));
}

/* -------------------------------------------------------- 채용 트렌드 -- */
/* Aggregates the JD-mined domain/skill fields over the currently scoped jobs.
   "pref" uses detected preferred sections; "all" uses the whole cached body.
   This is a distribution of observed open postings, not a market growth rate.
   Clicking a bar/tag
   filters the job list; the panel stays computed over baseJobs() so it doesn't
   collapse. Hidden gracefully if jobs.json predates enrichment. */
const TREND_TOP_DOM = 8, TREND_TOP_SK = 16;

function taxName(axis, id) {
  const t = DATA.taxonomy && DATA.taxonomy[axis];
  return (t && t[id]) || id;
}
function trendField(kind) {
  const p = state.trendScope === "pref";
  return kind === "domain" ? (p ? "pref_domains" : "domains")
                           : (p ? "pref_skills" : "skills");
}
function trendCount(list, field) {
  return JobInsights.rows(list, field).map(row => [row.id, row.count]);
}

function renderTrend() {
  const panel = document.getElementById("trend");
  const enriched = DATA.taxonomy && jobs.some(j => j.domains || j.skills);
  if (!panel || !enriched) { if (panel) panel.hidden = true; return; }
  panel.hidden = false;
  panel.dataset.scope = state.trendScope;

  const pool = baseJobs();
  const list = pool.filter(j => state.trendScope === "pref" ? j.detail_quality?.preferred : j.detail_quality?.full);
  const who = state.company === "all" ? "전체" : state.company;
  const scopeWord = state.trendScope === "pref" ? "우대사항 기준" : "본문 전체 기준";
  document.getElementById("domScope").textContent = scopeWord;
  document.getElementById("skScope").textContent = scopeWord;
  document.getElementById("trendSub").innerHTML =
    `<b>${esc(who)}</b> ${pool.length}개 중 ${scopeWord} 분석 가능 <b>${list.length}개</b> · ` +
    `미확인 ${pool.length - list.length}개 · 키워드가 언급된 공고의 분포`;

  const dom = trendCount(list, trendField("domain")).slice(0, TREND_TOP_DOM);
  const dmax = dom.length ? dom[0][1] : 1;
  document.getElementById("domBars").innerHTML = dom.map(([id, n]) => {
    const sel = state.trendFilter && state.trendFilter.type === "domain" && state.trendFilter.id === id;
    return `<button type="button" class="bar${sel ? " sel" : ""}" data-ttype="domain" data-tid="${esc(id)}">
      <span class="bar-name">${esc(taxName("domains", id))}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.round(100 * n / dmax)}%"></span></span>
      <span class="bar-n">${n} · ${Math.round(100*n/list.length)}%</span></button>`;
  }).join("") || '<div class="empty" style="padding:14px 0">데이터 없음</div>';

  const sk = trendCount(list, trendField("skill")).slice(0, TREND_TOP_SK);
  const smax = sk.length ? sk[0][1] : 1, smin = sk.length ? sk[sk.length - 1][1] : 1;
  document.getElementById("skillTags").innerHTML = sk.map(([id, n]) => {
    const t = smax === smin ? 1 : (n - smin) / (smax - smin);
    const size = (0.8 + t * 0.42).toFixed(2);
    const sel = state.trendFilter && state.trendFilter.type === "skill" && state.trendFilter.id === id;
    return `<button type="button" class="tag${sel ? " sel" : ""}" data-ttype="skill" data-tid="${esc(id)}"` +
      ` style="font-size:${size}rem">${esc(taxName("skills", id))} <span class="tn">${n} · ${Math.round(100*n/list.length)}%</span></button>`;
  }).join("") || '<div class="empty" style="padding:14px 0">데이터 없음</div>';

  const foot = document.getElementById("trendFoot");
  if (state.trendFilter) {
    const nm = taxName(state.trendFilter.type === "domain" ? "domains" : "skills", state.trendFilter.id);
    foot.innerHTML = `필터: <b style="color:var(--text)">${esc(nm)}</b> 관련 공고만 표시 중 · ` +
      '<button type="button" class="clear" id="trendClear">필터 해제</button>';
    document.getElementById("trendClear").addEventListener("click", () => { state.trendFilter = null; render(); });
  } else {
    foot.textContent = "수집된 현재 공고의 분포이며 채용시장 전체의 증가율이 아닙니다. 최근 기간은 게시일이 아닌 최초 등록확인일 기준입니다. 본문에는 회사 소개도 포함될 수 있습니다.";
  }

  document.getElementById("trendTable").innerHTML = ["domain", "skill"].flatMap(type =>
    JobInsights.rows(list, trendField(type)).map(row => `<tr><td><button class="trend-item" data-ttype="${type}" data-tid="${esc(row.id)}">${esc(taxName(type === "domain" ? "domains" : "skills", row.id))}</button></td><td>${row.count}</td><td>${row.percent}%</td><td>${row.companies}</td></tr>`)
  ).join("") || '<tr><td colspan="4">선택 조건에서 분석 가능한 항목이 없습니다.</td></tr>';

  panel.querySelectorAll(".bar, .tag, .trend-item").forEach(el => el.addEventListener("click", () => {
    const f = { type: el.dataset.ttype, id: el.dataset.tid };
    state.trendFilter =
      (state.trendFilter && state.trendFilter.type === f.type && state.trendFilter.id === f.id) ? null : f;
    render();
  }));
}

// company + newOnly + search — the pool the trend panel is computed over
// (deliberately excludes trendFilter so clicking a bar doesn't collapse the chart).
function baseJobs() {
  return jobs.filter(j =>
    JobFilter.matches(j, state, DATA.taxonomy) &&
    (state.period === "all" || JobInsights.recent(j, Number(state.period))) &&
    (state.deadline === "all" || daysTo(j.deadline) === null || daysTo(j.deadline) >= 0) &&
    (!state.savedOnly || savedJobs.has(j.id)) &&
    (!state.newOnly || j.first_seen === DATA.generated)
  );
}

function visibleJobs() {
  let list = baseJobs();
  if (state.trendFilter) list = list.filter(j => JobFilter.matchesTrend(j, state.trendFilter, state.trendScope));
  if (state.sort === "deadline") {
    list = [...list].sort((a, b) =>
      (a.deadline === "상시" ? "9999" : a.deadline).localeCompare(b.deadline === "상시" ? "9999" : b.deadline));
  } else if (state.sort === "match") {
    list = [...list].sort((a, b) => (matchScores.get(b.id)?.fit || 0) - (matchScores.get(a.id)?.fit || 0));
  } else {
    list = [...list].sort((a, b) => b.first_seen.localeCompare(a.first_seen));
  }
  return list;
}

/* ------------------------------------------------------------- render -- */
function render() {
  renderTrend();
  const list = visibleJobs();
  document.getElementById("resultCount").textContent = `${list.length}개 표시 / 수집 ${segmentJobs().length}개`;
  const out = [];
  const today = DATA.generated;
  for (const j of list) {
    const isNew = j.first_seen === today;
    const dueSoon = daysTo(j.deadline) !== null && daysTo(j.deadline) <= 7 && daysTo(j.deadline) >= 0;
    const m = matchScores.get(j.id);
    const doms = (j.domains || []).map(id => `<span class="jd">${esc(taxName("domains", id))}</span>`).join("");
    const pset = new Set(j.pref_skills || []);
    const sks = (j.skills || []).slice(0, 6).map(id =>
      `<span class="js${pset.has(id) ? " jp" : ""}">${esc(taxName("skills", id))}</span>`).join("");
    out.push(`<div class="job">
      <div class="row1">
        <span class="company">${esc(j.company)}</span>
        ${j.ownership ? `<span class="badge own">${esc(OWNERSHIP[j.ownership])}</span>` : ""}
        ${isNew ? '<span class="badge new">NEW</span>' : ""}
        ${j.stale_since ? `<span class="badge due" title="이 회사 수집이 실패해 이전 공고를 그대로 보여줍니다">수집 실패 · ${esc(j.stale_since)}부터 이전 자료</span>` : ""}
        ${dueSoon ? `<span class="badge due">마감 D-${daysTo(j.deadline)}</span>` : ""}
        ${daysTo(j.deadline) !== null && daysTo(j.deadline) < 0 ? '<span class="badge due">마감일 경과</span>' : ""}
        ${m ? `<span class="badge match ${m.level}">${LEVEL_NAMES[m.level]}</span>` : ""}
      </div>
      <h3><a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a></h3>
      <div class="meta">
        ${j.team ? `<span>${esc(j.team)}</span>` : ""}
        ${j.location ? `<span>📍 ${esc(j.location)}</span>` : ""}
        ${j.employment_type ? `<span>${esc(j.employment_type)}</span>` : ""}
        <span>${j.deadline === "채용시 마감" ? "채용 시 마감" : `마감 ${esc(j.deadline)}`}</span>
        <span>등록확인 ${esc(j.first_seen)}</span>
      </div>
      ${matchMarkup(j)}
      ${(doms || sks) ? `<div class="jtags">${doms}${sks}</div>` : ""}
      ${state.segment === "startup" ? MilitaryFilter.markup(j, esc) : ""}
      ${DegreeFilters.markup(j, esc)}
      <div class="actions">
        <button class="iconbtn save-job" data-job-id="${esc(j.id)}" aria-pressed="${savedJobs.has(j.id)}">${savedJobs.has(j.id) ? "관심 해제" : "관심 저장"}</button>
      </div>
    </div>`);
  }
  document.getElementById("jobList").innerHTML =
    out.join("") || '<div class="empty">조건에 맞는 공고가 없습니다.</div>';
}

function daysTo(d) { return JobInsights.daysTo(d); }
function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ------------------------------------------------------ skill matching -- */
const LEVEL_NAMES = { high: "잘 맞음", mid: "보통", low: "낮음" };
const SKILL_CHIPS = 18;   // the most requested skills; the rest open on request
let matcher = null, allSkills = false;
let profile = { tags: [], words: [], years: null };
try { profile = { ...profile, ...JSON.parse(localStorage.getItem("kjr_profile") || "{}") }; } catch (_) {}

/* The word index is only downloaded by visitors who use the matching. */
async function loadMatcher() {
  if (!matcher) {
    const response = await fetch("data/match.json");
    if (!response.ok) throw new Error(`match.json ${response.status}`);
    matcher = SkillMatch.create(jobs, await response.json());
  }
  return matcher;
}
function matchNote(text) { document.getElementById("matchNote").textContent = text; }
function hasProfile() { return profile.tags.length + profile.words.length > 0; }

function renderProfile() {
  const uses = {};
  for (const j of jobs) for (const id of j.skills || []) uses[id] = (uses[id] || 0) + 1;
  const skills = Object.keys(DATA.taxonomy.skills).sort((a, b) => (uses[b] || 0) - (uses[a] || 0));
  const shown = allSkills ? skills : skills.filter((id, i) => i < SKILL_CHIPS || profile.tags.includes(id));
  const chip = (id, name) => `<button class="chip${profile.tags.includes(id) ? " active" : ""}" data-tag="${id}" aria-pressed="${profile.tags.includes(id)}">${esc(name)}</button>`;
  document.getElementById("matchDomains").innerHTML = Object.entries(DATA.taxonomy.domains).map(([id, name]) => chip(id, name)).join("");
  document.getElementById("matchSkills").innerHTML = shown.map(id => chip(id, DATA.taxonomy.skills[id])).join("") +
    (shown.length < skills.length ? `<button class="chip more" data-more>${skills.length - shown.length}개 더 보기</button>` : "");
  const steps = [8, 5, 3, 1, 0];
  document.getElementById("matchYears").value = profile.years == null ? "" : String(steps.find(n => profile.years >= n));
  document.getElementById("matchWords").innerHTML = profile.words.map((w, i) =>
    `<button class="chip active" data-word="${i}" aria-label="${esc(w)} 빼기">${esc(w)} ×</button>`).join("");
}

/* Score every posting for the current profile and sort by fit. */
async function applyProfile(note = "") {
  localStorage.setItem("kjr_profile", JSON.stringify(profile));
  renderProfile();
  if (!hasProfile()) {
    matchScores = new Map();
    matchNote(note);
    document.getElementById("sortMatch").style.display = "none";
    setSort("recent");
    return;
  }
  try { await loadMatcher(); }
  catch (_) { matchNote("매칭 자료를 내려받지 못했습니다. 연결을 확인하고 다시 눌러 주세요."); return; }
  matchScores = matcher.score(profile);
  const count = segment => jobs.filter(j => (j.segment || "large") === segment && matchScores.get(j.id).level === "high").length;
  matchNote(`${note ? note + " " : ""}` + (profile.tags.length + profile.words.length === 1
    ? "하나만 고르면 정확히 가리기 어렵습니다. 2개 이상 골라 주세요."
    : `잘 맞는 공고: 국내 대기업 ${count("large")}건, 스타트업 ${count("startup")}건`));
  document.getElementById("sortMatch").style.display = "";
  setSort("match");
}

async function addWord() {
  const input = document.getElementById("matchWord");
  const word = input.value.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!word) return;
  try { await loadMatcher(); }
  catch (_) { matchNote("매칭 자료를 내려받지 못했습니다. 연결을 확인하고 다시 눌러 주세요."); return; }
  input.value = "";
  // A word the dictionary knows becomes its chip, so 파이썬 and Python count once.
  const known = matcher.tagsIn(word).filter(id => !profile.tags.includes(id));
  if (known.length) profile.tags.push(...known);
  else if (matcher.tagsIn(word).length || profile.words.includes(word)) return matchNote(`"${word}"은(는) 이미 선택되어 있습니다.`);
  else if (!matcher.postingsWith(word).size) return matchNote(`"${word}"이(가) 나오는 공고가 없습니다.`);
  else profile.words.push(word);
  applyProfile();
}

async function applyCv() {
  const text = document.getElementById("cvText").value.trim();
  if (!text) { alert("이력서 텍스트를 먼저 입력하세요."); return; }
  try { await loadMatcher(); }
  catch (_) { matchNote("매칭 자료를 내려받지 못했습니다. 연결을 확인하고 다시 눌러 주세요."); return; }
  const { tags: found, years } = matcher.readResume(text);
  if (!found.length) return matchNote("이력서에서 아는 기술을 찾지 못했습니다. 위에서 직접 골라 주세요.");
  profile.tags = found;
  profile.years = years;
  applyProfile(`이력서에서 ${found.length}개를 찾았습니다. 맞지 않는 것은 눌러서 빼세요.`);
}

function matchMarkup(job) {
  const m = matchScores.get(job.id);
  if (!m) return "";
  const names = ids => ids.map(id => esc(DATA.taxonomy.domains[id] || DATA.taxonomy.skills[id])).join(", ");
  const hits = [names(m.tags), m.words.map(esc).join(", ")].filter(Boolean).join(", ");
  if (!hits) return "";
  const years = m.tooFew ? `<div class="match-years-short">경력 ${job.min_years}년 이상을 찾는 공고입니다</div>` : "";
  return `<div class="match-why"><div><b>맞는 키워드</b> ${hits}</div>` + years +
    (m.missing.length ? `<div><b>공고에 있지만 선택하지 않은 기술</b> ${names(m.missing.slice(0, 6))}${m.missing.length > 6 ? ` 외 ${m.missing.length - 6}개` : ""}</div>` : "") + "</div>";
}

/* ------------------------------------------------------- file upload -- */
async function readCvFile(file) {
  if (file.name.toLowerCase().endsWith(".pdf")) {
    try {
      if (!window.pdfjsLib) await loadPdfJs();
      const buf = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
      let text = "";
      for (let p = 1; p <= pdf.numPages; p++) {
        const content = await (await pdf.getPage(p)).getTextContent();
        text += content.items.map(i => i.str).join(" ") + "\n";
      }
      return text;
    } catch (e) {
      alert("PDF 파싱 실패 (오프라인이거나 스캔본일 수 있음). 텍스트를 직접 붙여넣어주세요.");
      throw e;
    }
  }
  return file.text();
}

function loadPdfJs() {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      res();
    };
    s.onerror = rej;
    document.head.appendChild(s);
  });
}

/* --------------------------------------------------------- listeners -- */
function setSort(mode) {
  state.sort = mode;
  document.getElementById("sortDeadline").classList.toggle("active", mode === "deadline");
  document.getElementById("sortMatch").classList.toggle("active", mode === "match");
  render();
}

document.getElementById("search").addEventListener("input", e => { state.search = e.target.value; render(); });
document.getElementById("periodFilter").addEventListener("change", e => { state.period = e.target.value; render(); });
document.getElementById("deadlineFilter").addEventListener("change", e => { state.deadline = e.target.value; render(); });
document.getElementById("savedOnly").addEventListener("click", e => {
  state.savedOnly = !state.savedOnly;
  e.target.setAttribute("aria-pressed", state.savedOnly);
  e.target.classList.toggle("active", state.savedOnly); render();
});
document.getElementById("jobList").addEventListener("click", e => {
  const button = e.target.closest(".save-job");
  if (!button) return;
  const id = button.dataset.jobId;
  if (savedJobs.has(id)) savedJobs.delete(id); else savedJobs.add(id);
  localStorage.setItem("kjr_saved", JSON.stringify([...savedJobs])); render();
});
for (const [id, key] of [["degreeFilter", "degree"], ["degreeSection", "degreeSection"]]) {
  document.getElementById(id).addEventListener("change", event => {
    state[key] = event.target.value;
    render();
  });
}
document.getElementById("militaryFilter").addEventListener("change", event => {
  state.military = event.target.value;
  render();
});
document.getElementById("resetFilters").addEventListener("click", () => {
  state.sector = state.military = "all";
  document.getElementById("militaryFilter").value = "all";
  state.degree = state.degreeSection = "all";
  document.getElementById("degreeFilter").value = "all";
  document.getElementById("degreeSection").value = "all";
  Object.assign(state, {company: "all", newOnly: false, period: "all", deadline: "open", savedOnly: false, search: "", trendFilter: null});
  document.getElementById("search").value = "";
  document.getElementById("periodFilter").value = "all";
  document.getElementById("deadlineFilter").value = "open";
  document.getElementById("newOnly").classList.remove("active");
  document.getElementById("savedOnly").classList.remove("active");
  document.getElementById("savedOnly").setAttribute("aria-pressed", "false");
  renderChips(); setSort("recent");
});
document.getElementById("newOnly").addEventListener("click", e => {
  state.newOnly = !state.newOnly; e.target.classList.toggle("active", state.newOnly); render();
});
document.getElementById("sortDeadline").addEventListener("click", () =>
  setSort(state.sort === "deadline" ? "recent" : "deadline"));
document.getElementById("sortMatch").addEventListener("click", () =>
  setSort(state.sort === "match" ? "recent" : "match"));

document.querySelectorAll("#trend .seg button").forEach(b => b.addEventListener("click", () => {
  state.trendScope = b.dataset.scope;
  state.trendFilter = null;
  document.querySelectorAll("#trend .seg button").forEach(x => {
    x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b);
  });
  render();
}));

document.getElementById("cvPanel").addEventListener("click", e => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  if (chip.dataset.more !== undefined) { allSkills = true; return renderProfile(); }
  if (chip.dataset.word !== undefined) profile.words.splice(Number(chip.dataset.word), 1);
  else if (profile.tags.includes(chip.dataset.tag)) profile.tags = profile.tags.filter(id => id !== chip.dataset.tag);
  else profile.tags.push(chip.dataset.tag);
  applyProfile();
});
document.getElementById("matchYears").addEventListener("change", e => {
  profile.years = e.target.value === "" ? null : Number(e.target.value);
  applyProfile();
});
document.getElementById("matchAdd").addEventListener("submit", e => { e.preventDefault(); addWord(); });
document.getElementById("matchClear").addEventListener("click", () => {
  profile = { tags: [], words: [], years: null };
  document.getElementById("cvText").value = "";
  applyProfile();
});
document.getElementById("cvApply").addEventListener("click", applyCv);
document.getElementById("cvFileBtn").addEventListener("click", () => document.getElementById("cvFile").click());
document.getElementById("cvFile").addEventListener("change", async e => {
  if (!e.target.files[0]) return;
  try {
    document.getElementById("cvText").value = await readCvFile(e.target.files[0]);
    applyCv();
  } catch (err) { /* alert shown in readCvFile */ }
});

document.getElementById("themeToggle").addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "" : "dark";
  if (next) root.dataset.theme = next; else delete root.dataset.theme;
  localStorage.setItem("kjr_theme", next);
});
if (localStorage.getItem("kjr_theme") === "dark") document.documentElement.dataset.theme = "dark";

/* -------------------------------------------------------- issues tab -- */
/* Backend-free reporting: a submission opens a prefilled GitHub "new issue"
   page (uses the visitor's own GitHub session, no token needed); the list is
   read back from the public GitHub REST API and filtered by the [제보] title. */
const REPO = "jaeukmoon/kr-job-radar";
let issuesLoaded = false;

function switchView(view, segment) {
  if (segment) selectSegment(segment);
  document.querySelectorAll(".tab").forEach(t =>
    t.classList.toggle("active", t.dataset.view === view && t.dataset.segment === segment));
  document.getElementById("jobsView").hidden = view !== "jobs";
  document.getElementById("issuesView").hidden = view !== "issues";
  document.getElementById("updatesView").hidden = view !== "updates";
  const gv = document.getElementById("globalView");
  if (gv) gv.hidden = view !== "global";
  if (view === "issues" && !issuesLoaded) loadIssues();
  if (view === "updates") openUpdates();
  if (view === "global" && window.__globalInit) window.__globalInit();
}

function submitIssue() {
  const type = document.getElementById("issueType").value;
  const title = document.getElementById("issueTitle").value.trim();
  const ref = document.getElementById("issueRef").value.trim();
  const body = document.getElementById("issueBody").value.trim();
  if (!title) { alert("제목을 입력하세요."); return; }
  const fullTitle = `[제보] [${type}] ${title}`;
  const fullBody =
    `**유형**: ${type}\n` +
    (ref ? `**관련 회사/링크**: ${ref}\n` : "") +
    `\n${body || "(내용 없음)"}\n\n---\nKR Job Radar 제보 폼에서 작성됨`;
  const url = `https://github.com/${REPO}/issues/new` +
    `?title=${encodeURIComponent(fullTitle)}` +
    `&body=${encodeURIComponent(fullBody)}`;
  window.open(url, "_blank", "noopener");
}

async function loadIssues() {
  const box = document.getElementById("issueList");
  box.innerHTML = '<div class="empty">불러오는 중...</div>';
  try {
    const res = await fetch(
      `https://api.github.com/repos/${REPO}/issues?state=all&per_page=50&sort=created&direction=desc`,
      { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const all = await res.json();
    const reports = all.filter(i => !i.pull_request && (i.title || "").startsWith("[제보]"));
    issuesLoaded = true;
    if (!reports.length) {
      box.innerHTML = '<div class="empty">아직 접수된 제보가 없습니다. 첫 제보를 남겨주세요.</div>';
      return;
    }
    box.innerHTML = reports.map(i => {
      const open = i.state === "open";
      const date = (i.created_at || "").slice(0, 10);
      const title = i.title.replace(/^\[제보\]\s*/, "");
      return `<div class="issue">
        <div class="row1">
          <span class="badge ${open ? "st-open" : "st-closed"}">${open ? "접수" : "처리완료"}</span>
          <span class="issue-date">${esc(date)}</span>
          ${i.comments ? `<span class="issue-cmt">💬 ${i.comments}</span>` : ""}
        </div>
        <h3><a href="${esc(i.html_url)}" target="_blank" rel="noopener">${esc(title)}</a></h3>
        <div class="meta">by ${esc(i.user && i.user.login || "?")}</div>
      </div>`;
    }).join("");
  } catch (e) {
    box.innerHTML =
      `<div class="empty">제보 목록을 불러오지 못했습니다 (${esc(e.message)}).<br>` +
      `GitHub API 시간당 요청 한도(60회)일 수 있습니다. 잠시 후 새로고침하세요.</div>`;
  }
}

document.querySelectorAll(".tab").forEach(t =>
  t.addEventListener("click", () => switchView(t.dataset.view, t.dataset.segment)));
document.getElementById("issueSubmit").addEventListener("click", submitIssue);
document.getElementById("issueRefresh").addEventListener("click", () => { issuesLoaded = false; loadIssues(); });

init();
