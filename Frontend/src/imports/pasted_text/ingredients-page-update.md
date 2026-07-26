Modify the existing "Ingredients" page in the current project. Do NOT regenerate the entire project. Only update the Ingredients module according to the following requirements.

1. Tab Navigation Changes
   Remove the "Bill of Materials" tab completely.

The tab navigation should now contain exactly three tabs:

Master Ingredients
Unmapped Suppliers
Supplier Conflicts

Place these tabs directly below the page title "Ingredients".

Add badge counters to the last two tabs to indicate pending actions:

Unmapped Suppliers (number of unmapped supplier records)
Supplier Conflicts (number of conflict records)

2. Master Ingredients Tab
   Keep the current ingredients table and layout exactly as it is, but modify the Actions column.

The Actions column must contain only two icons:

Edit
Delete

Remove any extra icon that currently appears beside the delete icon.

All other table columns and filters should remain unchanged.

3. Unmapped Suppliers Tab
   Create a new tab called "Unmapped Suppliers".

This tab must display a table with the following columns:

Ingredient Name
Supplier Match
Action

Column behavior:

Ingredient Name
Displays the ingredient that currently has a supplier not mapped to any supplier in the system.

Supplier Match
Display a dropdown selector. Initially it should be empty and display a placeholder such as "Select Supplier".

The dropdown should list suppliers that already exist in the system.

Action
Display two buttons:

Proceed
Cancel

Interaction behavior:

When the user selects a supplier from the dropdown and clicks "Proceed":

* Map the selected supplier to that ingredient.
* Remove that row from the table.
* Display a toast notification saying "Supplier successfully mapped."

When the user clicks "Cancel":

* No action occurs.
* The row remains unchanged.

If there are no unmapped supplier records, display an empty state message:
"All suppliers are mapped. No pending supplier mappings."

4. Supplier Conflicts Tab
   Create another tab called "Supplier Conflicts".

This tab must display a table with the following columns:

Ingredient Name
Incoming Supplier
Current Supplier
Action

Column behavior:

Ingredient Name
Displays the ingredient that has a supplier conflict.

Incoming Supplier
Displays the newly detected supplier.

Current Supplier
Display a dropdown selector.

If the ingredient currently has one supplier, show that supplier in the dropdown.

If the ingredient has multiple suppliers, list all suppliers in the dropdown so the user can choose which one to replace.

Action
Display two buttons:

Replace
Keep Separate

Interaction behavior:

Replace
Replace the selected current supplier with the incoming supplier.

Keep Separate
Add the incoming supplier as an additional supplier for the ingredient.

Important behavior:

After either action (Replace or Keep Separate):

* Remove the corresponding row from the conflicts table.
* Display a toast notification.

Example messages:

"Supplier replaced successfully."
or
"New supplier added successfully."

If there are no supplier conflicts remaining, display the empty state message:
"No supplier conflicts detected."

5. Design Consistency
   Ensure the new tabs and tables follow the same design system used in the existing Ingredients page:

* same typography
* same table style
* same spacing
* same button styling
* same filter and search styling

Do not introduce unnecessary extra sections or vertical spacing.

Only modify the Ingredients page while keeping the rest of the project unchanged.
