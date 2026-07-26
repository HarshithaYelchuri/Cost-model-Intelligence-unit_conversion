erDiagram
    users ||--o{ vendors : creates
    users ||--o{ contracts : uploads
    users ||--o{ cost_models : uploads
    users ||--o{ products : creates
    users ||--o{ ingredients : creates
    users ||--o{ activity_logs : performs
    users ||--o{ notifications : receives
    users ||--o{ pending_actions : assigned_to

    vendors ||--o{ contracts : has
    vendors ||--o{ product_vendors : supplies
    vendors ||--o{ ingredient_vendor_sources : sources
    vendors ||--o{ vendor_risk_assessments : has
    vendors ||--o{ bom_items : sourced_in

    contracts ||--o{ contract_terms : contains
    contracts ||--o{ contract_extracted_ingredients : extracts
    contracts ||--o{ cost_models : references
    contracts ||--o{ contract_documents : has
    contracts ||--o{ ingredient_vendor_sources : referenced_in

    products ||--o{ product_vendors : has_vendors
    products ||--o{ bom_items : contains
    products ||--o{ cost_models : has

    ingredients ||--o{ bom_items : used_in
    ingredients ||--o{ ingredient_vendor_sources : sourced_from
    ingredients ||--o{ ingredient_line_items : priced_in
    ingredients ||--o{ contract_extracted_ingredients : matched_to
    ingredients ||--o{ ingredient_price_history : tracks
    ingredients ||--o{ unmapped_ingredients : references

    cost_models ||--o{ ingredient_line_items : contains
    cost_models ||--o{ manufacturing_line_items : contains
    cost_models ||--o{ freight_line_items : contains
    cost_models ||--o{ delivered_pricing_items : contains
    cost_models ||--o{ cost_model_line_items : contains
    cost_models ||--|| validation_reports : validated_by

    validation_reports ||--o{ validation_checks : contains

    contract_extracted_ingredients }o--o| ingredients : matched_to
    contract_extracted_ingredients }o--o| users : reviewed_by

    bom_items }o--|| products : belongs_to
    bom_items }o--|| ingredients : uses
    bom_items }o--|| vendors : sourced_from

    product_vendors }o--|| products : for_product
    product_vendors }o--|| vendors : from_vendor

    users {
        uuid id PK
        string email UK
        string name
        string avatar
        string role
        string department
        string phone
        string timezone
        jsonb preferences
        timestamp created_at
        timestamp last_login
    }

    vendors {
        uuid id PK
        string code UK
        string name
        string category
        string status "Active | Inactive | Pending"
        string contact_name
        string contact_email
        string phone
        text address
        string country
        integer contract_count
        decimal total_spend
        integer risk_score
        timestamp last_activity
        timestamp created_at
        uuid created_by FK
    }

    contracts {
        uuid id PK
        string title
        uuid vendor_id FK
        string vendor_name "denormalized"
        string type "Master Agreement | Purchase Order | Amendment | Renewal"
        string status "Active | Pending Review | Expired | Under Negotiation | AI Processing"
        date start_date
        date end_date
        decimal total_value
        integer product_count
        integer ai_confidence
        integer extracted_terms
        string file_path
        timestamp uploaded_at
        uuid uploaded_by FK
        string uploaded_by_name "denormalized"
        timestamp last_modified
    }

    contract_terms {
        uuid id PK
        uuid contract_id FK
        string clause
        string category "Pricing | Volume | Delivery | Quality | Payment | Penalty"
        text extracted_value
        integer confidence
        string page_ref
        string status "Verified | Needs Review | Disputed"
        timestamp extracted_at
        uuid verified_by FK
        timestamp verified_at
    }

    contract_documents {
        uuid id PK
        uuid contract_id FK
        string file_name
        string file_path
        string mime_type
        bigint file_size
        string version
        timestamp uploaded_at
        uuid uploaded_by FK
    }

    products {
        uuid id PK
        string sku UK
        string name
        string category
        uuid primary_vendor_id FK
        string primary_vendor_name "denormalized"
        string status "Active | Discontinued | Draft"
        decimal unit_cost
        decimal target_cost
        decimal margin
        integer ingredient_count
        timestamp last_updated
        timestamp created_at
        uuid created_by FK
    }

    product_vendors {
        uuid id PK
        uuid product_id FK
        uuid vendor_id FK
        string vendor_name "denormalized"
        boolean is_primary
        timestamp created_at
    }

    ingredients {
        uuid id PK
        string code UK
        string name
        string category
        string unit
        decimal current_price
        decimal previous_price
        decimal price_change
        string primary_vendor "denormalized vendor name"
        string origin
        string status "Available | Limited | Unavailable"
        timestamp last_updated
        timestamp created_at
        uuid created_by FK
    }

    ingredient_vendor_sources {
        uuid id PK
        uuid ingredient_id FK
        uuid vendor_id FK
        string vendor_name "denormalized"
        uuid contract_id FK
        string contract_ref "denormalized contract identifier"
        decimal price
        string unit
        boolean is_primary
        integer lead_time_days
        decimal moq
        string moq_unit
        string status "Active | Inactive | Pending"
        timestamp last_negotiated
        timestamp created_at
    }

    ingredient_price_history {
        uuid id PK
        uuid ingredient_id FK
        uuid vendor_id FK
        decimal price
        string unit
        date effective_date
        string source
        timestamp recorded_at
    }

    contract_extracted_ingredients {
        uuid id PK
        uuid contract_id FK
        string contract_title "denormalized"
        string vendor_name "denormalized"
        string extracted_name
        string extracted_code
        decimal extracted_price
        string extracted_unit
        integer confidence
        uuid matched_ingredient_id FK "nullable"
        string matched_ingredient_name "denormalized, nullable"
        integer match_score
        string status "Pending Review | Linked | Created New | Ignored"
        timestamp extracted_at
        uuid reviewed_by FK "nullable"
        timestamp reviewed_at "nullable"
        text review_notes
    }

    unmapped_ingredients {
        uuid id PK
        string name
        string code
        string category
        string unit
        decimal current_price
        uuid ingredient_id FK "nullable - ref to master ingredient"
        timestamp created_at
    }

    bom_items {
        uuid id PK
        uuid product_id FK
        string product_name "denormalized"
        uuid ingredient_id FK
        string ingredient_name "denormalized"
        uuid vendor_id FK
        string vendor_name "denormalized"
        decimal quantity
        string unit
        decimal percentage
        decimal cost
        string contract_ref
        timestamp created_at
        timestamp updated_at
    }

    cost_models {
        uuid id PK
        string name
        uuid vendor_id FK
        string vendor_name "denormalized"
        uuid product_id FK
        string product_name "denormalized"
        uuid contract_id FK
        string contract_ref "denormalized contract identifier"
        string version
        string status "Draft | Pending Validation | Validated | Rejected | Approved"
        decimal total_cost
        decimal variance
        integer line_items
        string region
        string target_period
        string period
        decimal ingredients_cost
        decimal total_fob_price
        date initiated_on
        timestamp uploaded_at
        uuid uploaded_by FK
        string uploaded_by_name "denormalized"
        timestamp validated_at "nullable"
        uuid validated_by FK "nullable"
    }

    ingredient_line_items {
        uuid id PK
        uuid cost_model_id FK
        uuid ingredient_id FK
        string ingredient_name "denormalized"
        decimal quantity
        decimal unit_cost
        integer units_per_case
        decimal total_cost
        decimal prior_cost
        decimal rate_of_change
        string allowable_change_frequency
        boolean within_acceptance
        text notes
        string status "Approved | Flagged | Pending"
        text agent_summary
        string contract_ref
        timestamp created_at
    }

    manufacturing_line_items {
        uuid id PK
        uuid cost_model_id FK
        string item
        decimal cost
        decimal prior_cost
        decimal rate_of_change
        string allowable_change_frequency
        boolean noted
        string status "Approved | Flagged | Pending"
        text agent_summary
        timestamp created_at
    }

    freight_line_items {
        uuid id PK
        uuid cost_model_id FK
        string freight_location
        decimal less_than_10000
        decimal twenty_thousand
        decimal ftl
        string target_order_bracket
        decimal freight_per_cs
        timestamp created_at
    }

    delivered_pricing_items {
        uuid id PK
        uuid cost_model_id FK
        string location
        decimal delivered_price_per_cs
        timestamp created_at
    }

    cost_model_line_items {
        uuid id PK
        uuid cost_model_id FK
        string component
        string category
        decimal vendor_price
        decimal market_price
        decimal variance
        string contract_ref
        string status "Match | Variance | Discrepancy"
        timestamp created_at
    }

    validation_reports {
        uuid id PK
        uuid cost_model_id FK
        string cost_model_name "denormalized"
        string vendor_name "denormalized"
        string status "Passed | Failed | Pending | In Progress"
        integer overall_score
        integer discrepancies
        integer total_checks
        integer passed_checks
        timestamp created_at
        timestamp completed_at "nullable"
        uuid reviewed_by FK "nullable"
    }

    validation_checks {
        uuid id PK
        uuid report_id FK
        string check_name
        string category
        string result "Pass | Fail | Warning"
        string expected
        string actual
        string variance
        text explanation
        string clause_ref
        timestamp created_at
    }

    vendor_risk_assessments {
        uuid id PK
        uuid vendor_id FK
        string vendor_name "denormalized"
        integer risk_score
        decimal cost_variance
        integer validation_score
        decimal annual_spend
        integer findings
        string risk_level "Critical | High | Medium | Low"
        jsonb risk_factors
        timestamp assessed_at
        uuid assessed_by FK
    }

    activity_logs {
        uuid id PK
        uuid user_id FK
        string user_name "denormalized"
        string user_avatar "denormalized initials"
        string action
        string entity_type
        uuid entity_id
        string activity_type "upload | approve | reject | validate | comment | create"
        jsonb metadata
        timestamp created_at
    }

    notifications {
        uuid id PK
        uuid user_id FK
        string type "success | warning | error | info"
        string title
        text message
        string entity_type
        uuid entity_id
        string path "UI navigation path"
        boolean is_read
        timestamp created_at
        timestamp read_at
    }

    pending_actions {
        uuid id PK
        string title
        string type "review | approve | upload | validate"
        string priority "high | medium | low"
        date due_date
        uuid assignee_id FK
        string assignee_name "denormalized"
        integer progress
        string status
        uuid entity_id
        string entity_type
        timestamp created_at
        timestamp completed_at
    }

    system_metrics {
        uuid id PK
        string metric_name
        decimal value
        decimal max_value
        string unit
        string status "healthy | warning | critical"
        timestamp recorded_at
    }

    system_alerts {
        uuid id PK
        string type "error | warning | info | success"
        string title
        text message
        string source
        boolean resolved
        timestamp created_at
        timestamp resolved_at "nullable"
        uuid resolved_by FK "nullable"
    }

    job_logs {
        uuid id PK
        string type "extraction | validation | sync | report | backup"
        string name
        string status "completed | running | failed | queued"
        timestamp start_time
        timestamp end_time "nullable"
        integer duration_seconds "nullable"
        string duration_display "nullable, formatted string"
        uuid triggered_by FK
        string triggered_by_name "denormalized"
        jsonb metadata
        text error_message
    }