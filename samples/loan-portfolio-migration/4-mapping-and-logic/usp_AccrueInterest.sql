/*
  Procedure   : dbo.usp_AccrueInterest
  Description : Adds simple daily interest since the last payment (or disbursement) to the accrued interest balance.
  Author      : Finance Systems (R. Lindqvist)
  Created     : 2018-06-01
  Modified    : 2020-11-23  Actual/365 day count (FIN-2031)
*/
CREATE PROCEDURE dbo.usp_AccrueInterest
    @AsOfDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;

    IF @AsOfDate IS NULL
        SET @AsOfDate = CAST(GETDATE() AS DATE);

    UPDATE la
    SET la.AccruedInterest = ISNULL(la.AccruedInterest, 0)
        + ROUND(la.OutstandingPrincipal * la.InterestRate / 100.0 / 365.0
                * DATEDIFF(DAY, ISNULL(la.LastPaymentDate, la.DisbursementDate), @AsOfDate), 2)
    FROM dbo.LoanAccount la
    WHERE la.Status = 'ACTIVE'
      AND la.OutstandingPrincipal > 0;
END
