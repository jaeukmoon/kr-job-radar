/* "새 소식" tab: what changed on the site. Add new entries at the top. */
(function (root) {
  "use strict";
  const UPDATES = [
    {id: "skill-match", date: "2026-12-24", title: "나와 맞는 공고 찾기",
      text: "내 분야와 기술을 고르거나 이력서를 붙여넣으면 잘 맞는 공고부터 보여드립니다. 이력서는 어디에도 전송하거나 저장하지 않습니다.",
      go: {label: "맞는 공고 찾기", view: "jobs", segment: "startup", panel: "matchBox"}},
    // Listed only once the alert button is live (see ENDPOINT in alerts.js).
    {id: "email-alerts", date: "2026-12-24", title: "메일 알림", needs: "alertOpen",
      text: "원하는 필터를 고르고 '이 조건으로 메일 알림'을 누르면, 조건에 맞는 새 공고가 올라온 날 메일로 알려드립니다.",
      go: {label: "조건 고르러 가기", view: "jobs", segment: "startup"}},
    {id: "startup-tab", date: "2026-12-24", title: "스타트업 탭",
      text: "로보틱스, LLM, AI 반도체, 핀테크, 바이오, 헬스케어 스타트업의 AI·데이터·로봇 공고를 매일 모아 보여드립니다. 분야별로 골라 볼 수 있습니다.",
      go: {label: "스타트업 공고 보기", view: "jobs", segment: "startup"}},
    {id: "military-filter", date: "2026-12-24", title: "전문연구요원 필터",
      text: "스타트업 탭에서 전문연구요원이 가능한 공고만 볼 수 있고, 신규 편입과 전직도 구분할 수 있습니다.",
      go: {label: "전문연구요원 공고 보기", view: "jobs", segment: "startup", military: "any"}},
  ];
  const NEW_DAYS = 30;   // a first-time visitor should not see months of old news marked NEW

  function unseen(updates, seen, daysTo) {
    return updates.filter(u => !seen.includes(u.id) && daysTo(u.date) > -NEW_DAYS).map(u => u.id);
  }
  if (typeof module !== "undefined" && module.exports) { module.exports = {UPDATES, unseen}; return; }

  const KEY = "kjr_updates_seen";
  const el = id => document.getElementById(id);
  const listed = UPDATES.filter(u => !u.needs || !el(u.needs).hidden);
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (_) {}
  const fresh = unseen(listed, seen, JobInsights.daysTo);

  el("updatesNew").hidden = !fresh.length;
  el("updateList").innerHTML = listed.map((u, i) => `<div class="issue">
      <div class="row1">${fresh.includes(u.id) ? '<span class="badge new">NEW</span>' : ""}<span class="issue-date">${esc(u.date)}</span></div>
      <h3>${esc(u.title)}</h3>
      <p class="hint">${esc(u.text)}</p>
      <button class="iconbtn" data-update="${i}">${esc(u.go.label)}</button>
    </div>`).join("");
  el("updateList").addEventListener("click", event => {
    const button = event.target.closest("[data-update]");
    if (!button) return;
    const {view, segment, military, panel} = listed[button.dataset.update].go;
    switchView(view, segment);
    if (military) {
      el("militaryFilter").value = military;
      el("militaryFilter").dispatchEvent(new Event("change"));
    }
    if (panel) {
      el(panel).open = true;
      el(panel).scrollIntoView({block: "center"});
    }
  });
  root.openUpdates = () => {
    el("updatesNew").hidden = true;
    localStorage.setItem(KEY, JSON.stringify(UPDATES.filter(u => listed.includes(u) || seen.includes(u.id)).map(u => u.id)));
  };
})(typeof window !== "undefined" ? window : globalThis);
