/*
  Procedure   : dbo.usp_ClassifyAssets
  Description : Assigns the regulatory asset class from days past due and stamps the NPA date the first time a loan becomes non-performing.
  Author      : Credit Risk (M. Okafor)
  Created     : 2017-03-14
  Modified    : 2022-01-19  SMA band starts at 31 days (policy CR-12)
*/
CREATE PROCEDURE dbo.usp_ClassifyAssets
    @AsOfDate DATE
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE la
    SET la.AssetClass = CASE
            WHEN la.DaysPastDue > 90 THEN 'SUB'
            WHEN la.DaysPastDue > 30 THEN 'SMA'
            ELSE 'STD'
        END,
        la.NpaDate = CASE
            WHEN la.DaysPastDue > 90 AND la.NpaDate IS NULL THEN @AsOfDate
            WHEN la.DaysPastDue <= 90 THEN NULL
            ELSE la.NpaDate
        END
    FROM dbo.LoanAccount la
    WHERE la.Status = 'ACTIVE';
END
