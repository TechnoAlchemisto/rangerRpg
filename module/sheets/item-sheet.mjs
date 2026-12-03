const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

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
    return Object.assign(context, {
      item: this.document,
      system: this.document.system,
      editable: this.isEditable,
      isCert: type === "certification",
      isWeapon: type === "weapon",
      isArmor: type === "armor",
      isShield: type === "shield",
      hasGear: type !== "certification"
    });
  }
}
