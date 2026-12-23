"use strict";
// Only the WebAuthn PRF result can unwrap the snapshot password on this device.
const DashboardPasskey = (() => {
  const storageKey = "kr-job-radar.dashboard-passkey.v1";
  const random = length => crypto.getRandomValues(new Uint8Array(length));
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const unsupported = () => new Error("이 기기의 패스키는 암호화 키 생성을 지원하지 않습니다. 비밀번호로 열어 주세요.");

  async function available() {
    try {
      return window.isSecureContext && !!window.PublicKeyCredential &&
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch { return false; }
  }
  async function requestSecret(id, salt) {
    const credential = await navigator.credentials.get({publicKey: {
      challenge: random(32), userVerification: "required",
      allowCredentials: [{type: "public-key", id, transports: ["internal"]}],
      extensions: {prf: {eval: {first: salt}}}
    }});
    const secret = credential?.getClientExtensionResults().prf?.results?.first;
    if (!secret || secret.byteLength !== 32) throw unsupported();
    return secret;
  }
  async function keyFor(secret, usage) {
    return crypto.subtle.importKey("raw", secret, "AES-GCM", false, [usage]);
  }
  async function enroll(pass) {
    const salt = random(32);
    const credential = await navigator.credentials.create({publicKey: {
      challenge: random(32), rp: {name: "Job Monitor"},
      user: {id: random(32), name: "job-monitor", displayName: "Job Monitor 개인페이지"},
      pubKeyCredParams: [{type: "public-key", alg: -7}, {type: "public-key", alg: -257}],
      authenticatorSelection: {authenticatorAttachment: "platform", residentKey: "required", userVerification: "required"},
      extensions: {prf: {eval: {first: salt}}}
    }});
    const prf = credential?.getClientExtensionResults().prf;
    if (!prf?.enabled) throw unsupported();
    const secret = prf.results?.first || await requestSecret(credential.rawId, salt);
    const iv = random(12);
    const cipher = await crypto.subtle.encrypt({name: "AES-GCM", iv}, await keyFor(secret, "encrypt"), new TextEncoder().encode(pass));
    localStorage.setItem(storageKey, JSON.stringify({id: encode(credential.rawId), salt: encode(salt), iv: encode(iv), cipher: encode(cipher)}));
  }
  async function unlock() {
    const record = JSON.parse(localStorage.getItem(storageKey));
    const secret = await requestSecret(decode(record.id), decode(record.salt));
    const plain = await crypto.subtle.decrypt({name: "AES-GCM", iv: decode(record.iv)}, await keyFor(secret, "decrypt"), decode(record.cipher));
    return new TextDecoder().decode(plain);
  }
  return {available, enroll, unlock, registered: () => !!localStorage.getItem(storageKey)};
})();
