/* Conditions shared by the dashboard and the e-mail alerts, so both select the same postings. */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const insights = node ? require("./insights.js") : JobInsights;
  const degrees = node ? require("./degree_filters.js") : root.DegreeFilters;
  const military = node ? require("./military_filter.js") : root.MilitaryFilter;

  const SEGMENTS = {large: "국내 대기업", startup: "스타트업"};
  const SECTORS = {robotics: "로보틱스·자율주행", llm: "LLM·AI 소프트웨어", infra: "AI 반도체·인프라",
    finance: "퀀트·핀테크", bio: "바이오", health: "헬스케어", platform: "플랫폼·서비스"};
  const MILITARY = {any: "가능 전체", new: "신규 편입", transfer: "전직", unstated: "가능, 방식 안 적힘"};
  const DEGREES = {graduate: "석사 또는 박사", masters: "석사", phd: "박사"};
  const SECTIONS = {required: "기본 자격", preferred: "우대사항", unclassified: "본문·구분 미확인"};

  function name(taxonomy, axis, id) { return taxonomy?.[axis]?.[id] || id; }

  // Everything except the trend keyword: the trend panel is computed over this pool.
  function matches(job, c, taxonomy) {
    const words = c.search.toLowerCase();
    return (job.segment || "large") === c.segment &&
      (c.sector === "all" || job.sector === c.sector) &&
      military.matches(job, c.military) &&
      (c.company === "all" || job.company === c.company) &&
      degrees.matches(job, c.degree, c.degreeSection) &&
      (!words || [job.title, job.company, job.location, job.team, ...(job.tags || []),
        ...(job.domains || []).map(id => name(taxonomy, "domains", id)),
        ...(job.skills || []).map(id => name(taxonomy, "skills", id))].join(" ").toLowerCase().includes(words));
  }
  function matchesTrend(job, filter, scope) {
    return !!(scope === "pref" ? job.detail_quality?.preferred : job.detail_quality?.full)
      && insights.matches(job, filter, scope);
  }
  function describe(c, taxonomy) {
    const parts = [SEGMENTS[c.segment]];
    if (c.sector !== "all") parts.push(SECTORS[c.sector]);
    if (c.company !== "all") parts.push(c.company);
    if (c.military !== "all") parts.push("전문연구요원 " + MILITARY[c.military]);
    if (c.degree !== "all" || c.degreeSection !== "all")
      parts.push([DEGREES[c.degree] || "학위", "언급", SECTIONS[c.degreeSection] && `(${SECTIONS[c.degreeSection]})`].filter(Boolean).join(" "));
    if (c.trendFilter) parts.push(name(taxonomy, c.trendFilter.type === "domain" ? "domains" : "skills", c.trendFilter.id) +
      (c.trendScope === "pref" ? " (우대사항)" : " (본문)"));
    if (c.search) parts.push(`"${c.search}" 검색`);
    return parts.join(" · ");
  }
  const api = {SEGMENTS, SECTORS, MILITARY, DEGREES, SECTIONS, matches, matchesTrend, describe};
  if (node) module.exports = api;
  root.JobFilter = api;
})(typeof window !== "undefined" ? window : globalThis);
