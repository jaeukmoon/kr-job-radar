/* Postings that themselves mention 전문연구요원; no mention is not a refusal. */
(function (root) {
  "use strict";
  const kinds = {new: "신규 편입", transfer: "전직"};
  function matches(job, wanted = "all") {
    const found = job.military || {};
    if (wanted === "all") return true;
    if (wanted === "any") return found.status === "open" || found.status === "unspecified";
    if (wanted === "unstated") return found.status === "unspecified" || (found.status === "open" && !(found.kinds || []).length);
    return found.status === "open" && (found.kinds || []).includes(wanted);
  }
  function markup(job, escape) {
    const found = job.military || {};
    if (!found.status) return "";
    const label = found.status === "closed" ? "전문연구요원 불가로 표기"
      : found.status === "unspecified" ? "병역특례 (종류 미표기)"
      : "전문연구요원" + ((found.kinds || []).length ? " · " + found.kinds.map(k => kinds[k]).join(" · ") : " 가능 (신규·전직 구분 안 적힘)");
    return `<details class="degree-evidence military ${found.status}"><summary>${escape(label)}</summary><p>${escape(found.text)}</p></details>`;
  }
  const api = {matches, markup};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MilitaryFilter = api;
})(typeof window !== "undefined" ? window : globalThis);
