/* Skill matching inside the browser.
   A profile is {tags: [dictionary ids], words: [typed keywords], years: number of years worked or null}. */
(function (root) {
  "use strict";
  // One keyword alone is never called a good match.
  const LEVELS = [[0.45, "high"], [0.28, "mid"], [0, "low"]];
  const WORD = /[a-z0-9][a-z0-9+#.\-]*[a-z0-9+#]|[가-힣]{2,}/g;   // same as WORD in match_index.py

  function create(jobs, index) {
    const terms = Object.entries(index.terms).map(([id, [substrings, whole]]) => ({id, substrings,
      whole: whole.map(w => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`))}));
    // Same rule as extract() in fetch_details.py.
    function tagsIn(text) {
      const hay = " " + text.toLowerCase().replace(/\s+/g, " ") + " ";
      return terms.filter(t => t.substrings.some(s => hay.includes(s)) || t.whole.some(w => w.test(hay))).map(t => t.id);
    }
    const titleTags = new Map(jobs.map(j => [j.id, tagsIn(j.title)]));
    const tags = new Map(jobs.map(j => [j.id, new Set([...(j.domains || []), ...(j.skills || []), ...titleTags.get(j.id)])]));
    const uses = new Map();
    for (const set of tags.values()) for (const id of set) uses.set(id, (uses.get(id) || 0) + 1);
    // A skill few postings ask for says more about fit than one most of them list.
    const rarity = count => Math.log(1 + jobs.length / Math.max(count, 1));
    const weight = id => rarity(uses.get(id) || 0);
    // What the title names is the job itself; what the body names may be one line of it.
    const weightIn = (job, id) => weight(id) * (titleTags.get(job.id).includes(id) ? 2 : 1);
    const isIntern = job => /인턴|\bintern/i.test(job.title);

    // Skills and years from a pasted resume.
    function readResume(text) {
      const own = text.replace(/\S+[와과]\s*(긴밀히\s*|긴밀하게\s*)?(협업|소통)/g, " ");   // "PO와 협업" is not a PO
      const worked = [...text.matchAll(/(\d{1,2})\s*년\s*차|(?:경력|개발자|엔지니어|분석가|연구원|기획|PM|커머스|스타트업)[^\n\d]{0,12}(\d{1,2})\s*년|(\d{1,2})\+?\s*(?:years?|yrs)\b/gi)]
        .map(m => Number(m[1] || m[2] || m[3])).filter(n => n <= 40);
      const years = worked.length ? Math.max(...worked) : /신입|졸업\s*예정|재학|학부생/.test(text) ? 0 : null;
      return {tags: tagsIn(own), years};
    }

    // Postings that contain every part of a typed keyword. Hangul also matches inside a longer word,
    // because particles and compounds are written together (매니퓰레이터를).
    function postingsWith(keyword) {
      const parts = keyword.toLowerCase().match(WORD) || [];
      const found = parts.map(part => {
        const hits = new Set();
        const lists = /[가-힣]/.test(part) ? Object.keys(index.words).filter(w => w.includes(part)) : Object.hasOwn(index.words, part) ? [part] : [];
        for (const word of lists) index.words[word].reduce((n, gap) => { hits.add(index.ids[n + gap]); return n + gap; }, 0);
        return hits;
      });
      return found.length ? new Set([...found[0]].filter(id => found.every(f => f.has(id)))) : new Set();
    }

    function score(profile) {
      const words = profile.words.map(w => { const ids = postingsWith(w); return {name: w, ids, weight: rarity(ids.size)}; }).filter(w => w.ids.size);
      const wanted = profile.tags.reduce((sum, id) => sum + weight(id), 0) + words.reduce((sum, w) => sum + w.weight, 0);
      const result = new Map();
      for (const job of jobs) {
        const own = tags.get(job.id);
        const hits = profile.tags.filter(id => own.has(id)), wordHits = words.filter(w => w.ids.has(job.id));
        const extra = wordHits.reduce((sum, w) => sum + w.weight, 0);
        const matched = hits.reduce((sum, id) => sum + weightIn(job, id), 0) + extra;
        const asked = [...own].reduce((sum, id) => sum + weightIn(job, id), 0) + extra;
        // Shared part relative to both sides; +3 keeps postings with one or two known skills from topping the list.
        let fit = matched ? Math.min(1, matched / Math.sqrt(wanted * (asked + 3))) : 0;
        const chosen = profile.tags.length + profile.words.length;
        if (chosen > 2 && hits.length + wordHits.length < 2) fit /= 2;
        // One year short is worth a try; more is not, and neither is an internship after years of work.
        const tooFew = profile.years != null && job.min_years > profile.years + 1;
        if (tooFew || (profile.years >= 3 && isIntern(job))) fit *= 0.4;   // below "high" even for a full match
        result.set(job.id, {fit, level: LEVELS.find(([least, name]) => fit >= least && !(chosen === 1 && name === "high"))[1], tooFew, tags: hits, words: wordHits.map(w => w.name),
          missing: (job.skills || []).filter(id => !profile.tags.includes(id)).sort((a, b) => weight(b) - weight(a))});
      }
      return result;
    }
    return {tagsIn, readResume, postingsWith, score};
  }
  const api = {create};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SkillMatch = api;
})(typeof window !== "undefined" ? window : globalThis);
