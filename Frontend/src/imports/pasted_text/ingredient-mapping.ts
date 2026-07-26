Implement the ingredient creation and mapping logic for the page **/ingredients/new** with integration to **Master Ingredients** and **Unmapped Ingredients**.

The system must enforce the rule that an ingredient is uniquely identified by:

Ingredient Name + Category

Multiple vendors may be linked to the same ingredient.

Follow the logic below step by step.

---

STEP 1 — USER CLICKS "ADD INGREDIENT"

When the user submits the **Create Ingredient form**, collect the following fields:

Ingredient Name
Category
Vendor (optional)

Then perform the validation below.

---

STEP 2 — CHECK MASTER INGREDIENTS

Search the **Master Ingredients table** using:

Ingredient Name = input_ingredient_name
Category = input_category

Two possible results:

A) Ingredient exists
B) Ingredient does not exist

---

CASE 1
Ingredient Name + Category EXISTS in Master Ingredients
Vendor selected = **No Vendor Selected**

Action:

1. Do NOT create a new row in Master Ingredients.
2. Insert a record into **Unmapped Ingredients** with:

Ingredient Name
Category
Vendor = NULL
Status = Waiting for vendor mapping

3. Display this record in the **Unmapped Ingredients UI**.

Later behavior:

When the user selects a vendor in Unmapped Ingredients:

Check if the selected vendor is already linked to that ingredient in Master Ingredients.

If vendor already exists:

* Do NOT map again
* Simply DELETE the record from **Unmapped Ingredients**

If vendor does not exist:

* Add the vendor to the existing ingredient in Master Ingredients
* Then DELETE the record from **Unmapped Ingredients**

---

CASE 2
Ingredient Name + Category EXISTS in Master Ingredients
Vendor selected = Vendor X

Action:

Check whether Vendor X is already linked to that ingredient.

If Vendor X already exists for that ingredient:

* Do nothing
* Avoid duplicate vendor mapping

If Vendor X does NOT exist:

* Link Vendor X to that ingredient row in Master Ingredients

No entry should be created in Unmapped Ingredients.

---

CASE 3
Ingredient Name + Category does NOT exist in Master Ingredients
Vendor selected = No Vendor Selected

Action:

1. Create a NEW row in Master Ingredients with:

Ingredient Name
Category
Vendor = "---"

2. Also insert the same ingredient into **Unmapped Ingredients**.

Fields:

Ingredient Name
Category
Vendor = NULL
Status = Vendor not assigned

UI behavior:

Show the ingredient in **Unmapped Ingredients** with a vendor dropdown.

When the user selects a vendor:

1. Update the Vendor field in the Master Ingredients row.
2. Remove that record from Unmapped Ingredients.

---

CASE 4
Ingredient Name + Category does NOT exist in Master Ingredients
Vendor selected = Vendor X

Action:

1. Create a NEW row in Master Ingredients:

Ingredient Name
Category
Vendor = Vendor X

2. Do NOT insert anything into Unmapped Ingredients.

---

STEP 3 — UNMAPPED INGREDIENTS UI RULES

Unmapped Ingredients table should display:

Ingredient Name
Category
Vendor (Dropdown to select vendor)

When vendor is selected:

System should run the mapping logic:

Check Master Ingredients.

If vendor already exists → remove unmapped row only.

If vendor does not exist → update Master Ingredients vendor mapping then remove unmapped row.

---

STEP 4 — DATA INTEGRITY RULES

Ingredient uniqueness:

Ingredient Name + Category must never create duplicate rows.

Vendor mapping:

One ingredient may have multiple vendors.

Prevent duplicate vendor entries for the same ingredient.

---

STEP 5 — FINAL RESULT

Master Ingredients always contains unique ingredients.

Vendors are linked only once.

Unmapped Ingredients temporarily stores ingredients waiting for vendor selection.

---
