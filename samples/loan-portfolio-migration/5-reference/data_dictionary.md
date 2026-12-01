# Loan portfolio - data dictionary and business policy notes

Prepared for the LoanServ to Unified Credit Platform (UCP) migration. LoanServ is the legacy loan servicing system (SQL Server 2016).
UCP is the group credit platform (PostgreSQL 15). Both hold the same lending business; the migration moves the live loan book.

## Glossary
- **Days past due (DPD)**: whole days between the next unpaid instalment due date and the run date. Zero when nothing is overdue or no instalment is scheduled.
- **Asset class**: regulatory classification of a loan from its DPD. LoanServ codes: STD (standard), SMA (special mention account, 31-90 days), SUB (substandard, over 90 days), DBT (doubtful), LSS (loss). UCP uses the long names STANDARD, SPECIAL_MENTION, SUB_STANDARD, DOUBTFUL, LOSS (one-to-one translation).
- **NPA date**: the first run date on which a loan became non-performing (DPD above 90). It is cleared when the loan returns to 90 days or less.
- **Accrued interest**: interest earned but not yet paid: principal x annual rate / 365 x days since the last payment (or disbursement when nothing was paid).
- **Segment**: RETAIL, SME or CORPORATE, derived from total active exposure per customer; PRIVATE is assigned manually and must not be overwritten.
- **Lien status**: whether collateral is currently pledged. Only collateral under an active lien counts towards cover.

## Entities
| LoanServ | UCP | Notes |
|---|---|---|
| Branch | branch | Region name becomes a one-letter region code |
| Customer | party | One person or company per row; KYC and segment are reference-coded |
| Product | product_catalog | |
| LoanAccount | credit_facility | Central entity; balances, dates, DPD and classification |
| Repayment | repayment_event | One row per payment, split into principal, interest and penalty |
| Collateral | collateral_asset | Pledged security for a loan |
| LookupAssetClass / LookupCurrency / LookupKycStatus | asset_class_ref / currency_ref / kyc_state_ref | Reference tables |

## Migration notes
- Identity values (CustomerId, LoanAccountId, ...) are preserved so relationships stay intact.
- UCP-only columns have no LoanServ source and are loaded explicitly: audit timestamps and risk_rating are constants (load time or NULL), ifrs9_stage is derived from days past due (stage 1 up to 30, stage 2 for 31 to 90, stage 3 above 90).
- The UCP regulatory tables (provision_schedule, npa_register) receive opening rows from the migration at cut-over: one provision row per loan (1% / 10% / 50% of exposure by stage, policy FIN-IFRS-4) and one NPA register row per loan that has an NPA date. The platform maintains them afterwards.
- Every LoanServ column is accounted for: migrated, or marked NOT USED (LegacyFlag1, LegacyRefNo).
- LegacyFlag1 and LegacyRefNo are obsolete and are not migrated.
- Cut-over rule: DPD, asset class and accrued interest are recalculated in LoanServ as of the cut-over date, then extracted, so the first UCP nightly run does not change them.

## Policy extracts
- CR-12: a loan with 31 to 90 days past due is Special Mention; above 90 days it is Non-performing.
- CR-31: customers with total active exposure of 5,000,000 or more are Corporate; 250,000 or more are SME; otherwise Retail.
- KYC 4.2: a loan may only be active for a customer whose KYC status is VERIFIED or IN_REVIEW.
- FIN-2031: interest accrues on an Actual/365 basis.
