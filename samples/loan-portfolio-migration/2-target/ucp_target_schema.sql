-- Unified Credit Platform (UCP) - PostgreSQL 15
-- Core credit schema for the loan portfolio migration.

CREATE TABLE branch (
    branch_id      bigint        NOT NULL,
    branch_code    varchar(8)    NOT NULL,
    branch_name    varchar(100)  NOT NULL,
    region_code    char(1)       NOT NULL,
    opened_date    date,
    created_at     timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT pk_branch PRIMARY KEY (branch_id),
    CONSTRAINT uq_branch_code UNIQUE (branch_code)
);

CREATE TABLE party (
    party_id         bigint        NOT NULL,
    party_number     varchar(12)   NOT NULL,
    given_name       varchar(60)   NOT NULL,
    family_name      varchar(80)   NOT NULL,
    display_name     varchar(145)  NOT NULL,
    birth_date       date,
    tax_identifier   varchar(12),
    tax_id_last4     char(4),
    email_address    varchar(120),
    mobile_number    varchar(16),
    kyc_state        varchar(12)   NOT NULL,
    segment          varchar(12),
    risk_rating      smallint,
    home_branch_id   bigint        NOT NULL,
    onboarded_at     timestamp with time zone NOT NULL,
    active_flag      boolean       NOT NULL DEFAULT true,
    created_at       timestamp with time zone NOT NULL DEFAULT now(),
    updated_at       timestamp with time zone,
    CONSTRAINT pk_party PRIMARY KEY (party_id),
    CONSTRAINT uq_party_number UNIQUE (party_number),
    CONSTRAINT fk_party_branch FOREIGN KEY (home_branch_id) REFERENCES branch (branch_id)
);

CREATE TABLE product_catalog (
    product_id        bigint        NOT NULL,
    product_code      varchar(10)   NOT NULL,
    product_name      varchar(80)   NOT NULL,
    product_category  varchar(16)   NOT NULL,
    max_term_months   smallint,
    CONSTRAINT pk_product_catalog PRIMARY KEY (product_id)
);

CREATE TABLE credit_facility (
    facility_id           bigint         NOT NULL,
    facility_number       varchar(16)    NOT NULL,
    party_id              bigint         NOT NULL,
    product_id            bigint         NOT NULL,
    branch_id             bigint         NOT NULL,
    sanctioned_amount     numeric(18,2)  NOT NULL,
    principal_outstanding numeric(18,2)  NOT NULL,
    interest_accrued      numeric(18,2)  NOT NULL DEFAULT 0,
    interest_rate_pct     numeric(7,4)   NOT NULL,
    disbursed_on          date           NOT NULL,
    matures_on            date           NOT NULL,
    last_payment_on       date,
    next_due_on           date,
    days_past_due         integer        NOT NULL DEFAULT 0,
    asset_classification  varchar(20)    NOT NULL,
    npa_since             date,
    facility_status       varchar(12)    NOT NULL,
    currency_code         char(3)        NOT NULL,
    ifrs9_stage           smallint,
    created_at            timestamp with time zone NOT NULL DEFAULT now(),
    updated_at            timestamp with time zone,
    CONSTRAINT pk_credit_facility PRIMARY KEY (facility_id),
    CONSTRAINT uq_facility_number UNIQUE (facility_number),
    CONSTRAINT fk_facility_party FOREIGN KEY (party_id) REFERENCES party (party_id),
    CONSTRAINT fk_facility_product FOREIGN KEY (product_id) REFERENCES product_catalog (product_id),
    CONSTRAINT fk_facility_branch FOREIGN KEY (branch_id) REFERENCES branch (branch_id),
    CONSTRAINT fk_facility_asset_class FOREIGN KEY (asset_classification) REFERENCES asset_class_ref (class_code),
    CONSTRAINT fk_facility_currency FOREIGN KEY (currency_code) REFERENCES currency_ref (currency_code)
);

CREATE TABLE repayment_event (
    event_id           bigint         NOT NULL,
    facility_id        bigint         NOT NULL,
    paid_on            date           NOT NULL,
    principal_amount   numeric(18,2)  NOT NULL DEFAULT 0,
    interest_amount    numeric(18,2)  NOT NULL DEFAULT 0,
    penalty_amount     numeric(18,2)  NOT NULL DEFAULT 0,
    payment_channel    varchar(12)    NOT NULL,
    receipt_reference  varchar(20),
    created_at         timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT pk_repayment_event PRIMARY KEY (event_id),
    CONSTRAINT fk_repayment_facility FOREIGN KEY (facility_id) REFERENCES credit_facility (facility_id)
);

CREATE TABLE collateral_asset (
    asset_id      bigint         NOT NULL,
    facility_id   bigint         NOT NULL,
    asset_type    varchar(16)    NOT NULL,
    market_value  numeric(18,2)  NOT NULL,
    valued_on     date           NOT NULL,
    lien_state    varchar(12)    NOT NULL,
    CONSTRAINT pk_collateral_asset PRIMARY KEY (asset_id),
    CONSTRAINT fk_collateral_facility FOREIGN KEY (facility_id) REFERENCES credit_facility (facility_id)
);
