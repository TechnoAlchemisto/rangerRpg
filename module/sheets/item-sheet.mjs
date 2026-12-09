const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
import { getCatalog } from "../gear/catalog.mjs";
import { statRows, tagList, descOf } from "../gear/display.mjs";

export class RangerItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "sheet", "item"],
    position: { width: 480, height: 540 },
    window: { resizable: true },
    form: { submitOnChange: true }
  };

  static PARTS = { sheet: { template: "systems/ranger/templates/item/item-sheet.hbs" } };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const type = this.document.type;
    const catalog = await getCatalog();
    const stats = this.document.system.stats;
    return Object.assign(context, {
      item: this.document,
      system: this.document.system,
      editable: this.isEditable,
      isCert: type === "certification",
      civil: type === "certification" && this.document.system.section === "civil",
      isAmmo: type === "ammo",
      isWeapon: type === "weapon",
      showQty: type !== "ammo" && type !== "weapon" && type !== "armor" && type !== "shield",
      hasGear: type !== "certification",
      statRows: statRows(stats),
      tags: tagList(stats, catalog),
      catalogDesc: descOf(stats)
    });
  }
}
