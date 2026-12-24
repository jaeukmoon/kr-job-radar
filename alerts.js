/* E-mail alerts for the current filters. The server is email_alerts/ in Google Apps Script. */
(function () {
  "use strict";
  const ENDPOINT = "";   // web app URL of the deployed script; the button stays hidden without it
  const el = id => document.getElementById(id);
  const dialog = el("alertDialog"), status = el("alertStatus");
  let run = null;        // what the main button does

  async function send(request) {
    // text/plain keeps this a simple request: Apps Script cannot answer a CORS preflight.
    const response = await fetch(ENDPOINT, {method: "POST", body: JSON.stringify(request)});
    return response.json();
  }
  async function submit(request) {
    el("alertSubmit").disabled = el("alertAll").disabled = true;
    status.textContent = "처리 중입니다...";
    let reply;
    try { reply = await send(request); }
    catch (_) { reply = {ok: false, message: "알림 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요."}; }
    status.textContent = reply.message;
    el("alertSubmit").disabled = el("alertAll").disabled = false;
    if (reply.ok) el("alertSubmit").hidden = el("alertAll").hidden = el("alertForm").hidden = true;
  }
  function open({title, text, button, form = false, all = null, action}) {
    el("alertTitle").textContent = title;
    el("alertText").textContent = text;
    el("alertSubmit").textContent = button;
    el("alertSubmit").hidden = false;
    el("alertForm").hidden = !form;
    el("alertAll").hidden = !all;
    el("alertAll").onclick = all;
    status.textContent = "";
    run = action;
    dialog.showModal();
  }

  function openSignup() {
    const {segment, sector, military, company, degree, degreeSection, search, trendFilter, trendScope} = state;
    const conditions = {segment, sector, military, company, degree, degreeSection, search: search.trim(), trendFilter, trendScope};
    open({
      title: "이 조건으로 메일 알림 받기", form: true, button: "확인 메일 받기",
      text: JobFilter.describe(conditions, DATA.taxonomy),
      action: () => {
        if (!el("alertEmail").reportValidity() || !el("alertConsent").reportValidity()) return;
        submit({action: "subscribe", email: el("alertEmail").value, consent: el("alertConsent").checked,
          website: el("alertWebsite").value, conditions});
      },
    });
  }

  // Links in the mails end in #alert=confirm:<token>. A click is still needed, because mail scanners open links.
  function openFromLink() {
    const [, action, token] = location.hash.match(/^#alert=(confirm|unsubscribe):([\w-]+)$/) || [];
    if (!action) return;
    history.replaceState(null, "", location.pathname + location.search);
    if (action === "confirm") open({title: "공고 알림 시작", text: "아래 버튼을 누르면 알림이 시작됩니다.", button: "알림 시작하기",
      action: () => submit({action, token})});
    else open({title: "공고 알림 해지", text: "해지하면 저장된 이메일과 조건을 바로 삭제합니다.", button: "이 조건만 해지",
      action: () => submit({action, token}), all: () => submit({action, token, all: true})});
  }

  if (!ENDPOINT) return;
  el("alertOpen").hidden = false;
  el("alertOpen").addEventListener("click", openSignup);
  el("alertSubmit").addEventListener("click", () => run());
  el("alertClose").addEventListener("click", () => dialog.close());
  window.addEventListener("hashchange", openFromLink);
  openFromLink();
})();
