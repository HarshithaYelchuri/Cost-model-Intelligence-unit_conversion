Update the **Add Product Page** with a new conditional workflow for vendor and ingredient association based on contract mapping.

Objective:
Allow users to specify whether a product is **not mapped to any contract** before selecting vendors and ingredients.

UI Changes:

1. Add a new checkbox at the top of the **Vendor Association section**.

Checkbox Label:
"Product is NOT associated with any contract"

Helper Text:
"If enabled, the product can be created without vendor mapping. Ingredients can be added independently."

Behavior Logic:

CASE 1 — Checkbox Enabled (Product NOT Contract Mapped)

• Hide or disable the **Vendor Association section**
• Allow users to directly select **Ingredients** from the ingredient list
• Ingredients can be added without any vendor restrictions
• Ingredient rows should not require vendor mapping

UI Behavior:

* Vendor search input should be disabled or hidden
* Ingredient selection should work normally

CASE 2 — Checkbox Disabled (Default Behavior)

• Vendor association becomes **mandatory**
• Ingredient selection must follow vendor supply constraints

Workflow:

1. User selects one or more **ingredients**
2. For each ingredient selected:

   * Display only vendors that **supply that ingredient**
   * Vendors list should dynamically filter based on ingredient supply data

UI Implementation:

Ingredient Row Layout:
Ingredient Name | Quantity | Unit | Vendor Dropdown

Vendor Dropdown Rules:

* Show only vendors that supply the selected ingredient
* If no vendor supplies the ingredient, show message:
  "No vendors available for this ingredient"

Filtering Logic:

Vendor List = Vendors where
Vendor.suppliedIngredients includes selectedIngredient

Interaction Flow:

Default Page Order:

Product Details
→ Contract Association Checkbox
→ Vendor Association
→ Ingredients

Dynamic UI Behavior:

If checkbox = TRUE
Hide Vendor Association
Allow ingredient selection without vendor

If checkbox = FALSE
Show Vendor Association
Ingredient rows require vendor selection
Vendor dropdown filtered by ingredient supply

Validation Rules:

• If checkbox is unchecked:
- At least one vendor must be mapped
- Each ingredient must have a vendor assigned

• If checkbox is checked:
- Vendor association validation is skipped

Visual Indicators:

Add status tag near checkbox:

When checked → "Contract Unmapped Product"
When unchecked → "Contract Linked Product"

Optional UX Enhancement:

Show a small info tooltip near checkbox explaining:

"Products not associated with contracts allow flexible ingredient sourcing without vendor restrictions."

Goal:

Ensure that ingredient-to-vendor relationships are enforced only when the product is contract linked, while allowing flexible ingredient-only products when not mapped to a contract.
