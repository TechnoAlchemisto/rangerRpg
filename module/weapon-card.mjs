import { esc } from "./util.mjs";

/** Short labels for the stats a weapon card shows; everything else on the row (names, ammo, type, cost) is left out or said elsewhere. */
const SHORT = { auto: "Auto", capacity: "Cap", accuracy: "Acc", recoil: "Rec", range: "Rng", damage: "Dmg", penetration: "Pen" };
const SKIP = /^(standard ammo|condition|type|rarity|ld|load|cost|value|name)$/i;

/** A weapon's key stats, tags and description as a small chat card, from a gearRow() of the weapon. */
export function weaponCardHtml(row, { actorName = "" } = {}) {
  const stats = (row.stats ?? []).filter(s => !SKIP.test(s.name))
    .map(s => `<span class="wc-stat"><i>${esc(SHORT[s.name.toLowerCase()] ?? s.name)}</i> ${esc(String(s.value).replace(/\s*\n\s*/g, " / "))}</span>`).join("");
  const tags = (row.tags ?? []).map(t => `<span class="chip" title="${esc(t.effect ?? "")}">${esc(t.name)}</span>`).join(" ");
  const ammo = row.hasRounds && row.capMax != null ? `${row.rounds ?? 0}/${row.capMax}${row.capType ? ` ${esc(row.capType)}` : ""}` : "";
  const loaded = row.loadedAmmo?.name ? `${esc(row.loadedAmmo.name)}${row.loadedAmmo.effects ? ` (${esc(row.loadedAmmo.effects)})` : ""}` : "";
  const fitted = (row.attach?.rows ?? []).map(a => esc(a.name)).join(", ");
  const sub = [actorName ? esc(actorName) : "", row.profile ? `profile ${row.profile.index} of ${row.profile.count}` : "", ammo ? `rounds ${ammo}` : "", loaded].filter(Boolean).join(" · ");
  return `<div class="ranger-card weapon-card">
    <div class="wc-head"><strong>${esc(row.name)}</strong>${sub ? ` <span class="hint">${sub}</span>` : ""}</div>
    ${stats ? `<div class="wc-stats">${stats}</div>` : ""}
    ${tags ? `<div class="wc-tags">${tags}</div>` : ""}
    ${fitted ? `<div class="hint">Attachments: ${fitted}</div>` : ""}
    ${row.desc ? `<div class="hint wc-desc">${esc(row.desc).replace(/\n/g, "<br>")}</div>` : ""}
  </div>`;
}
