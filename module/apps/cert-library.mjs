import { certWho, libraryRows, certItemData } from "../certs.mjs";
import { unspentPoints } from "../rules.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

let promise;
/** The bundled certification library (data/certifications.json, parsed from the Certifications document). */
export function getCertLibrary() {
  promise ??= fetch(foundry.utils.getRoute("systems/ranger/data/certifications.json"))
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .catch(err => { console.error("RANGER | could not load the certification library", err); promise = undefined; return null; });
  return promise;
}

/** Browse the certification library and add certifications to a character. */
export class CertLibrary extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "ranger-library-window"],
    position: { width: 1000, height: 700 },
    window: { resizable: true },
    actions: { addCert: CertLibrary.#onAdd }
  };

  static PARTS = { main: { template: "systems/ranger/templates/cert-library.hbs" } };

  constructor(actor, { section = "combat", ...options } = {}) {
    super({ id: `ranger-certs-${actor.id}`, window: { title: `Certification library: ${actor.name}` }, ...options });
    this.actor = actor;
    this.section = section;
    this.ignore = false;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const entries = await getCertLibrary();
    if (!entries) return Object.assign(context, { empty: true });
    this.entries = entries;
    const rows = libraryRows(entries, certWho(this.actor)).map((r, index) => ({
      ...r, index, description: r.text, isCombat: r.section === "combat",
      text: `${r.name} ${r.text}`.toLowerCase()
    }));
    const d = this.actor.system.derived;
    return Object.assign(context, {
      rows, combat: this.section === "combat", ignore: this.ignore,
      unspentText: unspentPoints({ attrSpent: 0, attrBudget: 0, skillSpent: 0, skillBudget: 0, certUnspent: d.certUnspent, civilUnspent: d.civilUnspent }).map(p => `${p.text} unspent`).join(", ")
    });
  }

  /** Search, section and "ignore requirements" work on the rendered rows, so typing never loses focus. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const root = this.element;
    const search = root.querySelector("[data-filter=search]");
    if (!search) return;
    const section = root.querySelector("[data-filter=section]");
    const ignore = root.querySelector("[data-role=ignore]");
    const count = root.querySelector("[data-role=count]");
    const rows = [...root.querySelectorAll("tbody tr[data-text]")];
    const apply = () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const tr of rows) {
        const ok = tr.dataset.section === section.value && (ignore.checked || tr.dataset.qual === "1") && (!q || tr.dataset.text.includes(q));
        tr.hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = `${shown} listed`;
    };
    search.addEventListener("input", apply);
    section.addEventListener("change", () => { this.section = section.value; apply(); });
    ignore.addEventListener("change", () => { this.ignore = ignore.checked; apply(); });
    apply();
  }

  static async #onAdd(event, target) {
    const entry = this.entries?.[Number(target.dataset.index)];
    if (!entry) return;
    await this.actor.createEmbeddedDocuments("Item", [certItemData(entry)]);
    ui.notifications.info(`Added ${entry.name} to ${this.actor.name}.`);
    this.render();
  }
}
