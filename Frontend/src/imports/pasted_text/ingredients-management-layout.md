You are editing an existing Figma design for an Ingredients Management page.

The page currently contains:

* Tabs: Master Ingredients, Unmapped Suppliers, Supplier Conflicts
* Search bar and filters
* Ingredient list/table
* List/Grid toggle buttons

I want to restructure the layout and add interaction behavior while keeping the existing design style.

---

## LAYOUT CHANGES

1. Locate the row that contains the tabs:

   * Master Ingredients
   * Unmapped Suppliers
   * Supplier Conflicts

2. Convert this entire row into an **Auto Layout (Horizontal)** container.

3. Keep the tabs **left aligned**.

4. Move the **List View and Grid View toggle buttons** into this same row.

5. Place these toggle buttons **on the far right side of the row**.

6. Apply **space-between alignment** so the layout becomes:

Left side:
Master Ingredients | Unmapped Suppliers | Supplier Conflicts

Right side:
[List View Button] [Grid View Button]

7. Ensure the toggle buttons remain visible for **all three tabs**.

8. The toggle buttons should control the ingredient display mode:

   * List view → table layout
   * Grid view → card layout

9. Keep spacing consistent with the design system:

   * 24px spacing between major groups
   * 12–16px spacing between buttons

---

## FILTER ROW (NO CHANGE)

Below the tab row keep the existing filter row:

Search Ingredients
Status Filter
Supplier Filter
Origin Filter

Ensure the filters remain aligned and responsive.

---

## INTERACTION FLOW

Add interaction behavior for ingredient details.

When a user clicks on the **Ingredient Name** inside the Master Ingredients table:

Open a **Modal Component** that displays the complete ingredient information.

---

## INGREDIENT DETAILS MODAL

Create a reusable modal component named:

Ingredient Details Modal

Modal structure:

Header Section

* Ingredient Name
* Close button

Information Section
Display the following fields:

Ingredient Name
Vendor / Supplier
Origin
Status
Last Updated

Product Usage Section

Create a table showing where this ingredient is used:

Columns:
Product Name
Quantity Used
Unit
Status

Each ingredient can be used in **multiple products**.

---

## MODAL LAYOUT

Use a clean two-section layout:

Top:
Ingredient summary information

Bottom:
Table showing products that use the ingredient

Use Auto Layout so the modal adjusts dynamically for multiple products.

---

## COMPONENT STRUCTURE

Create reusable components:

Ingredient Row Component
Ingredient Card Component (for grid view)
View Toggle Component
Ingredient Details Modal

---

## INTERACTION CONNECTIONS

Ingredient Name → On Click → Open Ingredient Details Modal

List Toggle → Switch to Table Layout
Grid Toggle → Switch to Card Layout

---

## DESIGN CONSISTENCY

Keep existing:

* typography
* colors
* spacing system
* button styles
* icon style

The new layout must integrate smoothly with the current design without changing the visual theme.
