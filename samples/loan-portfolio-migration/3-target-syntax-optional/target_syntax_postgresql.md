# UCP rule expressions - target syntax (PostgreSQL 15)

Business rules in the Unified Credit Platform are stored as single PostgreSQL scalar expressions. The platform evaluates them
per row of the table named in the rule, after the nightly load.

Functions: COALESCE, NULLIF, GREATEST, LEAST, ROUND, ABS, CEIL, FLOOR, UPPER, LOWER, TRIM, LENGTH, SUBSTR, CAST, DATE_PART, AGE

## Column and parameter references
- Reference columns as `table.column`, for example `credit_facility.next_due_on`. Do not use aliases or schema prefixes.
- The run date is the bound parameter `:as_of_date` (a `date`). No other parameters exist. Do not call `CURRENT_DATE` or `now()` in a rule: results must be repeatable for a given `:as_of_date`.

## Conditions
- Use `CASE WHEN <condition> THEN <value> ... ELSE <value> END`. Nested CASE is allowed.
- Comparison operators: `=`, `<>`, `<`, `<=`, `>`, `>=`. Combine with `AND`, `OR`, `NOT`.
- NULL tests use `IS NULL` / `IS NOT NULL`. Never compare with `= NULL`.

## Dates
- Subtracting two `date` values gives whole days as an integer: `(:as_of_date - credit_facility.next_due_on)`.
- Day arithmetic: `credit_facility.next_due_on + 30`.
- Other parts of a date: `DATE_PART('month', credit_facility.matures_on)`.

## Numbers and text
- Round money with `ROUND(value, 2)`. Integer division truncates; cast to `numeric` first when a fraction is needed.
- Concatenate with `||`. Convert booleans with `CAST(x AS boolean)`; the platform stores flags as `boolean`, not as 0/1.

## Not supported
- Sub-queries, aggregates (`SUM`, `COUNT`, ...) and window functions inside a rule. A rule that needs a value from another row must be
  implemented as a derived column in the load, not as a rule expression.
- Procedural code, variables and user-defined functions.
- Reading other tables than the one the rule belongs to, except through the declared foreign keys (`party`, `product_catalog`, `branch`
  are readable from `credit_facility` as `party.kyc_state`, etc.).

## Examples
| Intent | Expression |
|---|---|
| Days overdue, never negative | `CASE WHEN credit_facility.next_due_on IS NULL THEN 0 WHEN credit_facility.next_due_on >= :as_of_date THEN 0 ELSE (:as_of_date - credit_facility.next_due_on) END` |
| Default a missing value | `COALESCE(credit_facility.interest_accrued, 0)` |
| Classify by days past due | `CASE WHEN credit_facility.days_past_due > 90 THEN 'NON_PERFORMING' WHEN credit_facility.days_past_due > 30 THEN 'SPECIAL_MENTION' ELSE 'STANDARD' END` |
