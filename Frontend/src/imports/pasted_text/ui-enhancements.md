** UI Enhancements for Enterprise Procurement & Contract Management Application**

The current UI screens designed in Figma (v1.0) require improvements and functional refinements. The objective is to enhance usability, modernize the visual design, and introduce better interaction patterns while maintaining the existing layout foundations. Please implement the following changes.

---

### 1. Global Enhancements Across the Application

1. **Dark Mode Support**

   * Add a **Dark Theme toggle button** next to the Notification icon in the top navigation bar.
   * When enabled, the system should switch all screens to a consistent dark theme while maintaining readability and accessibility.

2. **View Mode Toggle**

   * Provide a **Card View / List View switch** on all pages where data is displayed.
   * This allows users to easily change between grid-based card layouts and tabular list views.

3. **Category-Based Filtering**

   * Introduce a **Filter / Categorization button** to enable filtering across entities such as:

     * Vendors
     * Products
     * Ingredients
   * The filter should allow users to categorize components based on relevant attributes (as reflected in the provided UI screenshots).

4. **Modern UI Enhancements**

   * Maintain the existing aesthetic but add **modern design elements**, such as:

     * subtle gradients
     * improved card shadows
     * cleaner typography
     * refined spacing

5. **Micro-Interactions and Animations**

   * Introduce smooth and subtle animations for better user experience:

     * page transitions
     * loading states
     * hover effects
     * interactive component feedback
   * The animations should make the system feel responsive and modern without affecting performance.

---

### 2. Product Screen Improvements

1. **Redesign the “Add Product” Screen**

   * The current layout appears outdated and should be **modernized with better spacing and component hierarchy**.

2. **Vendor and Ingredient Association**

   * When creating a product:

     * Users should be able to **associate one or multiple vendors**.
     * Users should also be able to **select ingredients from the existing ingredient list**.
   * Use searchable dropdowns or multi-select components for a better experience.

---

### 3. Analytics Screen Improvements

Replace the current **Cost Variance Heatmap** with more insightful visualizations such as:

* **Scatter Plot Chart**
* **Donut / Pie Chart**
* **Horizontal Bar Chart**

Additional improvements:

* Provide **interactive UI patterns**, including:

  * clickable filters or dropdowns in chart headers
  * hover tooltips for chart data points
  * small action buttons (e.g., **Download** or **Export**) near charts

These charts should support **dynamic data exploration and interaction**.

---

### 4. System Monitor Screen Enhancements

This section should behave like a **fully customizable monitoring dashboard**.

Requirements:

* Implement a **Drag-and-Drop Tile-Based Dashboard Layout**.
* Users should be able to:

  * rearrange tiles
  * resize tiles
  * customize layout according to preference
* Ensure smooth drag-and-drop interactions.

---

### 5. Contract Screen Improvements

1. **Back Button Fix**

   * In the contract upload workflow, the **Back button currently does not function before a PDF is uploaded**.
   * This issue should be resolved.

2. **Contract Validity Period**

   * During document upload, users must be able to define a **contract validity period** using:

     * **From Date**
     * **To Date**

3. **Table Sorting Fix**

   * Sorting functionality in the **Contracts Table** is currently not working and must be corrected.

4. **Human Review Option**

   * In the **Vendor Document Upload section**, add a checkbox:

     * **“Human Review Before Submission”**
   * If selected, users can review the parsed PDF results before final submission.

---

### 6. Ingredient Section Improvements

1. **Ingredient Filtering**

   * Enable filtering of ingredients based on:

     * Supplier
     * Origin
     * Status

2. **Ingredient Creation Update**

   * While adding an ingredient, **Supplier (Vendor) should not be mandatory**.

3. **Duplicate Ingredient Notification**

   * If an ingredient is already associated with another supplier:

     * Display a notification asking whether the user wants to:

       * **Replace the existing mapping**
       * **Create a new record**

4. **Ingredient Deletion**

   * Allow users to **remove ingredients** when required.

5. **Ingredient Supplier Mapping View**

   * When a user clicks on an ingredient:

     * Display all associated suppliers
     * Show the **line item cost offered by each supplier**.

---

### 7. Vendor Screen Improvements

1. **Delete Vendor Option**

   * Provide a **Delete Vendor** option on the Vendors page.
   * Deleting a vendor should:

     * remove the vendor record
     * **not delete associated products or ingredients**.

2. **Validation for Required Fields**

   * While adding a vendor, if required fields are left empty:

     * the system should display an alert indicating that **all required fields must be completed before submission**.

---

### Final Objective

The updated design should deliver a **modern, intuitive, and enterprise-grade user experience**, emphasizing:

* clean layout structure
* smooth interactions
* efficient data management
* improved visual clarity for analytics and monitoring

The goal is to elevate the UI from a basic functional design to a **polished, modern enterprise SaaS interface**.