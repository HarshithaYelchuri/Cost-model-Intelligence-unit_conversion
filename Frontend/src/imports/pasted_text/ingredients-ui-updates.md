Modify the Ingredients module UI in the existing project. Do not regenerate the project. Only update the layouts and components according to the following requirements.

1. Remove Vendor Text Under Ingredient Name

In the Master Ingredients table under the "Ingredient Name" column there is currently a second line showing:

Vendor: [vendor name]

Remove this line completely. The Ingredient Name column should display only the ingredient name without any vendor text beneath it.

Example:

Current:
Organic Cane Sugar
Vendor: Florida Crystals Corp.

Updated:
Organic Cane Sugar

2. Improve View Toggle Buttons

The view toggle (list view / card view) at the top right should be improved.

Requirements:

* Display three toggle buttons for views
* Buttons should appear as a segmented control (single horizontal group)
* Only one button can be active at a time
* Buttons should have equal width
* Use the same height and spacing as other toolbar controls

Suggested views:
Table View
Row Card View
Grid Card View

The buttons must look consistent and aligned with the search/filter toolbar.

3. Vendor Conflicts – Equal Width Action Buttons

In the Vendor Conflicts card view each card currently has three buttons:

Replace
Keep Both
Cancel

Update these buttons so that:

* All three buttons have equal width
* They appear in a single horizontal row
* Spacing between buttons is consistent
* The buttons span the full width of the card container

Example layout:

[ Replace ]   [ Keep Both ]   [ Cancel ]

Each button should occupy one-third of the available width.

4. Vendor Mapping Card View Layout

In Vendor Mapping card view, currently the layout shows:

Ingredient Name
Unmapped
Vendor Name

Update this layout so that:

* The "Unmapped" badge appears on the same line as the ingredient name
* Do not place "Unmapped" on a separate line
* Remove the vendor name shown after the Unmapped badge

Example:

Current:

Organic Cane Sugar
Unmapped Florida Crystals Corp.

Updated:

Organic Cane Sugar   [Unmapped]

The ingredient name and the Unmapped badge should appear inline.

5. Vendor Mapping Action Buttons

In the Vendor Mapping card view there are currently two buttons:

Proceed
Cancel

Update these buttons so that:

* Both buttons have equal width
* They appear side-by-side
* They fill the width of the card container
* Spacing between them is consistent

Example layout:

[ Proceed ]   [ Cancel ]

Each button should take half of the available width.

6. Consistency

Ensure the following across all updated components:

* consistent spacing
* consistent button sizes
* alignment with existing design system
* no unnecessary text under ingredient names
* badges aligned inline with titles
* action buttons visually balanced

Apply these changes to both table view and card/grid views where applicable.
