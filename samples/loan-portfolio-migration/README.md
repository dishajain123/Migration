# Sample project: LoanServ → Unified Credit Platform

A realistic loan-portfolio migration for demonstrating every part of the Migration Intelligence Platform. The names, policies and
figures are invented. **Source:** LoanServ, a legacy loan servicing system on SQL Server. **Target:** UCP, a PostgreSQL credit platform.

## Create the project (Projects → New project)
| Step | Upload from this folder |
|---|---|
| 1. Project details | Name e.g. *Loan portfolio migration*; objectives: *Move the live loan book to UCP and convert asset-classification and accrual rules to UCP rule expressions.* |
| 2. Source (required) | System name **LoanServ**, type **SQL Server**. Files: `1-source/loanserv_source_schema.sql`, `1-source/loanserv_reference_tables.csv` |
| 3. Target (required) | System name **UCP**, type **PostgreSQL**. Files: `2-target/ucp_target_schema.sql`, `2-target/ucp_reference_tables.json`, `2-target/ucp_regulatory_schema.xml` |
| 4. Target syntax (optional) | `3-target-syntax-optional/*` (or skip it to see the "no syntax" behaviour) |

After creating, open the project (Projects → your project) and add, using the file manager:
| File | Category |
|---|---|
| `4-mapping-and-logic/source_to_target_mapping.csv` | Source-to-target mapping |
| `4-mapping-and-logic/usp_*.sql` (4 files) | Business rules / SQL |
| `4-mapping-and-logic/business_rules.csv` | Business rules / SQL |
| `4-mapping-and-logic/rule_export_template.csv` | Output template |
| `5-reference/data_dictionary.md` | Documentation |
| `5-reference/sample_loan_accounts.csv` | Sample data |

## What each part demonstrates
- **Data models in four formats**: SQL DDL (PK, FK, identity, defaults, check/unique), CSV table list (PK, nullability, descriptions), JSON schema and XML. Source and target stay separate. Foreign keys cross files (the DDL references lookup tables defined in the CSV/JSON).
- **Data Model / Lineage**: 6 source + 3 lookup tables, 6 target + 3 reference + 2 regulatory tables; relationships from declared FKs; lineage from the mapping file.
- **Mapping (Agent 4)**: `source_to_target_mapping.csv` documents direct, lookup, derived, many-to-one (`FirstName, LastName → display_name`), one-to-many (`TaxId → tax_identifier, tax_id_last4`) and NOT USED rows. Deliberately **unmapped** columns with differently named targets let Agent 4 suggest: `OutstandingPrincipal → principal_outstanding`, `AccruedInterest → interest_accrued`, `InterestRate → interest_rate_pct`, `PrincipalPaid/InterestPaid/PenaltyPaid → *_amount`, `ReceiptNo → receipt_reference`, `LienStatus → lien_state`, `MaxTermMonths → max_term_months`. UCP-only columns (`risk_rating`, `ifrs9_stage`, audit timestamps) correctly stay without a source.
- **SQL analysis (Agent 3)**: four procedures with parameters, CASE logic, joins, ISNULL/DATEDIFF/GETDATE and a derived-table aggregate (`usp_RefreshCustomerSegments`) that the target syntax says cannot be a single-row rule, so it should be flagged rather than converted.
- **Rule conversion (Agent 5)**: rules from the procedures and `business_rules.csv`. Rules touching mapped columns (days past due, asset class) convert cleanly; rules touching unmapped columns (accrual, repayment, lien) stay blocked until you approve the Agent 4 suggestions, then become convertible. With the syntax files the AI is restricted to the listed functions and `:as_of_date`; without them it states that no syntax was provided and leaves unsupported operations unresolved.
- **Export**: `rule_export_template.csv` sets the layout; `Reviewed By` and `Effective Date` cannot be filled from known data and are reported as empty.
- **Chatbot**: ask e.g. *"How is days past due calculated?"*, *"Which target column replaces LoanAccount.AssetClass?"*, *"What functions are allowed in UCP rules?"* (needs the syntax files). AI features also need "Allow AI" on the project and a provider in AI Settings.

Not included: an Excel workbook (binary). Any of the CSV files can be opened in Excel, saved as `.xlsx` and uploaded instead; each sheet becomes a file.
