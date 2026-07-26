Update the **Add Product Page** to make Vendor Association automatically populated based on vendor selections made within ingredient rows.

Objective:
Eliminate manual vendor selection by automatically syncing Vendor Association with vendors chosen for each ingredient.

---

UI Changes:

1. Keep the **Vendor Association section visible**, but make it:

• Read-only (no manual add/remove)
• Remove or disable vendor search input
• Display vendors as auto-generated chips

Update label:

"Auto-added vendors based on ingredient selection"

Helper text:

"Vendors are automatically added when selected for ingredients."

---

Behavior Logic:

1. Ingredient Row Structure (unchanged):

Ingredient | Qty | Unit | Vendor Dropdown

---

2. When user selects a vendor in an ingredient row:

• Add that vendor to Vendor Association (if not already added)
• Vendor chips should update instantly

---

3. Vendor Deduplication:

• If the same vendor is selected for multiple ingredients:
→ Show only one chip in Vendor Association

---

4. When vendor is changed in an ingredient:

• Update Vendor Association dynamically
• If previous vendor is no longer used in any ingredient:
→ Remove it from Vendor Association

---

5. When ingredient is removed:

• Check if its vendor is used in other ingredients
• If NOT used anywhere else:
→ Remove vendor from Vendor Association

---

6. Vendor Association = Derived State:

Vendor Association List = DISTINCT vendors selected across all ingredient rows

---

7. Edge Cases:

• If ingredient has no vendor selected:
→ Do NOT add anything to Vendor Association

• If all ingredient vendors are removed:
→ Vendor Association should be empty

---

8. UI Enhancements:

• Show count badge:
"2 vendors selected"

• Vendor chips:

* Read-only
* Tooltip: "Auto-added from ingredient selection"

• Add subtle animation when chips are added/removed

---

9. Validation Rules:

• Each ingredient MUST have a vendor selected
• Vendor Association should not be editable manually
• Form submission depends only on ingredient-level vendor selection

---

10. Optional UX Improvement:

• Add highlight effect when:

* Vendor is selected → briefly highlight Vendor Association section
* Improves visibility of auto-sync behavior

---

Goal:

Ensure Vendor Association is always consistent with ingredient-level vendor selection, removing manual errors while keeping user control at the ingredient level.
