import { clearComplication, vehicleDamage, vehicleView } from "../vehicle-actions.mjs";
import { splitChunks } from "../vehicles.mjs";
import { vehicleSystemFromCatalog } from "../data/actor-vehicle.mjs";
import { getCatalog } from "../gear/catalog.mjs";
import { esc } from "../util.mjs";

const { HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

/** A standalone vehicle: speed, armor rating, chunked Armor HP, complications and a Take damage button. Load one from the catalog or type your own. */
export class VehicleSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "sheet", "actor", "vehicle"],
    position: { width: 520, height: 620 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      vehicleDamage: VehicleSheet.#onDamage,
      clearComplication: VehicleSheet.#onClear,
      loadVehicle: VehicleSheet.#onLoad
    }
  };

  static PARTS = { sheet: { template: "systems/ranger/templates/actor/vehicle-sheet.hbs", scrollable: [".sheet-body"] } };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return Object.assign(context, { actor: this.document, system: this.document.system, v: vehicleView(this.document) });
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // typing a total spreads it over the three chunks
    this.element.querySelector("[data-total-hp]")?.addEventListener("change", ev => this.document.update({ "system.chunks": splitChunks(ev.currentTarget.value) }));
  }

  static async #onDamage() { await vehicleDamage(this.document, this.document); }

  static async #onClear(event, target) { await clearComplication(this.document, this.document, target.dataset.key); }

  /** Fill this vehicle from a catalog vehicle (its speed, armor, Armor HP, tags, description). */
  static async #onLoad() {
    const catalog = await getCatalog();
    const items = catalog.table("vehicles")?.items ?? [];
    if (!items.length) return ui.notifications.warn("The gear catalog has no vehicles.");
    const options = items.map(i => `<option value="${esc(i.id)}">${esc(i.name)} (Speed ${esc(i.fields?.Speed ?? "?")}, Armor ${esc(i.fields?.["Armor Rating"] ?? "?")}, ${esc(i.fields?.ArmorHP ?? "?")} HP)</option>`).join("");
    const id = await DialogV2.wait({
      window: { title: "Load a vehicle from the catalog" }, classes: ["ranger-roll"], rejectClose: false,
      content: `<div class="roll-prompt"><label>Vehicle <select name="vehicle">${options}</select></label>
        <p class="hint">This replaces this vehicle's name, stats, Armor HP and description, and clears its complications.</p></div>`,
      buttons: [
        { action: "load", label: "Load", default: true, callback: (ev, b) => b.form.elements.vehicle.value },
        { action: "cancel", label: "Cancel", callback: () => null }
      ]
    });
    const item = id && catalog.findItem(id);
    if (!item) return;
    await this.document.update({ name: item.name, system: vehicleSystemFromCatalog(item) });
  }
}
