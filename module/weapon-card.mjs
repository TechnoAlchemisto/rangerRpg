import { esc } from "./util.mjs";

/** A weapon's stats, tags and description as a chat card, from a gearRow() of the weapon. */
export function weaponCardHtml(row, { actorName = "" } = {}) {
  const stats = (row.stats ?? []).map(s => `<div><dt>${esc(s.name)}</dt><dd>${esc(s.value)}</dd></div>`).join("");
  const tags = (row.tags ?? []).map(t => `<span class="chip" title="${esc(t.effect ?? "")}">${esc(t.name)}</span>`).join(" ");
  const ammo = row.hasRounds && row.capMax != null ? `Rounds ${row.rounds ?? 0} / ${row.capMax}${row.capType ? ` ${esc(row.capType)}` : ""}` : "";
  const loaded = row.loadedAmmo?.name ? `${esc(row.loadedAmmo.name)}${row.loadedAmmo.effects ? ` (${esc(row.loadedAmmo.effects)})` : ""}` : "";
  const fitted = (row.attach?.rows ?? []).map(a => esc(a.name)).join(", ");
  return `<div class="ranger-card weapon-card">
    <h3>${esc(row.name)}</h3>
    ${actorName ? `<p class="hint">${esc(actorName)}${row.profile ? ` · profile ${row.profile.index} of ${row.profile.count}` : ""}</p>` : ""}
    ${ammo || loaded ? `<p><strong>${[ammo, loaded].filter(Boolean).join(" · ")}</strong></p>` : ""}
    ${stats ? `<dl class="stats">${stats}</dl>` : ""}
    ${tags ? `<div class="tagrow">${tags}</div>` : ""}
    ${fitted ? `<p class="hint">Attachments: ${fitted}</p>` : ""}
    ${row.desc ? `<p class="hint">${esc(row.desc).replace(/\n/g, "<br>")}</p>` : ""}
  </div>`;
}
