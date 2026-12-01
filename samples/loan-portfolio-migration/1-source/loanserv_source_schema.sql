-- LoanServ 7.4 - legacy loan servicing database (SQL Server 2016)
-- Schema extract for the loan portfolio migration. Core tables only; reporting views and audit tables are out of scope.

CREATE TABLE dbo.Branch (
    BranchId        INT            NOT NULL,
    BranchCode      VARCHAR(8)     NOT NULL,
    BranchName      NVARCHAR(100)  NOT NULL,
    Region          VARCHAR(20)    NOT NULL,
    OpenedOn        DATE           NULL,
    CONSTRAINT PK_Branch PRIMARY KEY CLUSTERED (BranchId),
    CONSTRAINT UQ_Branch_Code UNIQUE (BranchCode)
);

CREATE TABLE dbo.Customer (
    CustomerId      INT            IDENTITY(1,1) NOT NULL,
    CustomerNo      VARCHAR(12)    NOT NULL,
    FirstName       NVARCHAR(60)   NOT NULL,
    LastName        NVARCHAR(80)   NOT NULL,
    DateOfBirth     DATE           NULL,
    TaxId           VARCHAR(12)    NULL,
    Email           VARCHAR(120)   NULL,
    MobilePhone     VARCHAR(20)    NULL,
    KycStatus       VARCHAR(10)    NOT NULL,
    SegmentCode     VARCHAR(10)    NULL,
    BranchId        INT            NOT NULL,
    CreatedOn       DATETIME       NOT NULL,
    IsActive        BIT            NOT NULL DEFAULT 1,
    LegacyFlag1     CHAR(1)        NULL,
    CONSTRAINT PK_Customer PRIMARY KEY CLUSTERED (CustomerId),
    CONSTRAINT UQ_Customer_No UNIQUE (CustomerNo),
    CONSTRAINT FK_Customer_Branch FOREIGN KEY (BranchId) REFERENCES dbo.Branch (BranchId),
    CONSTRAINT FK_Customer_Kyc FOREIGN KEY (KycStatus) REFERENCES dbo.LookupKycStatus (KycStatusCode)
);

CREATE TABLE dbo.Product (
    ProductId       INT            NOT NULL,
    ProductCode     VARCHAR(10)    NOT NULL,
    ProductName     NVARCHAR(80)   NOT NULL,
    ProductType     VARCHAR(12)    NOT NULL,
    MaxTermMonths   SMALLINT       NULL,
    CONSTRAINT PK_Product PRIMARY KEY CLUSTERED (ProductId)
);

CREATE TABLE dbo.LoanAccount (
    LoanAccountId         INT            IDENTITY(1,1) NOT NULL,
    AccountNo             VARCHAR(16)    NOT NULL,
    CustomerId            INT            NOT NULL,
    ProductId             INT            NOT NULL,
    BranchId              INT            NOT NULL,
    SanctionAmount        DECIMAL(18,2)  NOT NULL,
    OutstandingPrincipal  DECIMAL(18,2)  NOT NULL,
    AccruedInterest       DECIMAL(18,2)  NULL,
    InterestRate          DECIMAL(7,4)   NOT NULL,
    DisbursementDate      DATE           NOT NULL,
    MaturityDate          DATE           NOT NULL,
    LastPaymentDate       DATE           NULL,
    NextDueDate           DATE           NULL,
    DaysPastDue           INT            NOT NULL DEFAULT 0,
    AssetClass            VARCHAR(10)    NOT NULL,
    NpaDate               DATE           NULL,
    Status                VARCHAR(10)    NOT NULL,
    CurrencyCode          CHAR(3)        NOT NULL,
    LegacyRefNo           VARCHAR(20)    NULL,
    CONSTRAINT PK_LoanAccount PRIMARY KEY CLUSTERED (LoanAccountId),
    CONSTRAINT UQ_LoanAccount_No UNIQUE (AccountNo),
    CONSTRAINT CK_LoanAccount_Principal CHECK (OutstandingPrincipal <= SanctionAmount),
    CONSTRAINT FK_LoanAccount_Customer FOREIGN KEY (CustomerId) REFERENCES dbo.Customer (CustomerId),
    CONSTRAINT FK_LoanAccount_Product FOREIGN KEY (ProductId) REFERENCES dbo.Product (ProductId),
    CONSTRAINT FK_LoanAccount_Branch FOREIGN KEY (BranchId) REFERENCES dbo.Branch (BranchId),
    CONSTRAINT FK_LoanAccount_AssetClass FOREIGN KEY (AssetClass) REFERENCES dbo.LookupAssetClass (AssetClassCode),
    CONSTRAINT FK_LoanAccount_Currency FOREIGN KEY (CurrencyCode) REFERENCES dbo.LookupCurrency (CurrencyCode)
);

CREATE TABLE dbo.Repayment (
    RepaymentId     BIGINT         IDENTITY(1,1) NOT NULL,
    LoanAccountId   INT            NOT NULL,
    PaymentDate     DATE           NOT NULL,
    PrincipalPaid   DECIMAL(18,2)  NOT NULL DEFAULT 0,
    InterestPaid    DECIMAL(18,2)  NOT NULL DEFAULT 0,
    PenaltyPaid     DECIMAL(18,2)  NOT NULL DEFAULT 0,
    PaymentMode     VARCHAR(10)    NOT NULL,
    ReceiptNo       VARCHAR(20)    NULL,
    CONSTRAINT PK_Repayment PRIMARY KEY CLUSTERED (RepaymentId),
    CONSTRAINT FK_Repayment_Loan FOREIGN KEY (LoanAccountId) REFERENCES dbo.LoanAccount (LoanAccountId)
);

CREATE TABLE dbo.Collateral (
    CollateralId    INT            IDENTITY(1,1) NOT NULL,
    LoanAccountId   INT            NOT NULL,
    CollateralType  VARCHAR(12)    NOT NULL,
    MarketValue     DECIMAL(18,2)  NOT NULL,
    ValuationDate   DATE           NOT NULL,
    LienStatus      VARCHAR(10)    NOT NULL,
    CONSTRAINT PK_Collateral PRIMARY KEY CLUSTERED (CollateralId),
    CONSTRAINT FK_Collateral_Loan FOREIGN KEY (LoanAccountId) REFERENCES dbo.LoanAccount (LoanAccountId)
);
