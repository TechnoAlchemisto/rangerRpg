/**
 * The ⋮ ("meatball") menu on a gear row. Each entry is { label, run }; more advanced features go here.
 * It is a plain popup under the button that closes when you click elsewhere or press Escape.
 */
let open = null;

export function closeItemMenu() {
  if (!open) return;
  open.menu.remove();
  document.removeEventListener("pointerdown", open.away, true);
  document.removeEventListener("keydown", open.key, true);
  open = null;
}

export function openItemMenu(anchor, entries) {
  closeItemMenu();
  const menu = document.createElement("ul");
  menu.className = "ranger-menu";
  menu.setAttribute("role", "menu");
  for (const e of entries) {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "menuitem"); b.textContent = e.label;
    b.addEventListener("click", ev => { ev.preventDefault(); closeItemMenu(); e.run(); });
    li.append(b); menu.append(li);
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${Math.round(r.bottom + 2)}px`;
  menu.style.left = `${Math.max(4, Math.round(r.right - menu.offsetWidth))}px`;
  const away = ev => { if (!menu.contains(ev.target)) closeItemMenu(); };
  const key = ev => { if (ev.key === "Escape") { ev.stopPropagation(); closeItemMenu(); } };
  document.addEventListener("pointerdown", away, true);
  document.addEventListener("keydown", key, true);
  open = { menu, away, key };
  menu.querySelector("button")?.focus();
  return menu;
}
