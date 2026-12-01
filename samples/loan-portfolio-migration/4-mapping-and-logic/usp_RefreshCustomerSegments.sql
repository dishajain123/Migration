/*
  Procedure   : dbo.usp_RefreshCustomerSegments
  Description : Re-segments customers by their total outstanding exposure across all active loans.
  Author      : Credit Risk (M. Okafor)
  Created     : 2019-02-11
  Modified    : 2023-05-09  Corporate threshold raised to 5,000,000 (policy CR-31)
  Note        : Depends on an aggregate over several loan rows - the target rule language cannot express this as a single-row rule.
*/
CREATE PROCEDURE dbo.usp_RefreshCustomerSegments
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE c
    SET c.SegmentCode = CASE
            WHEN t.TotalExposure >= 5000000 THEN 'CORPORATE'
            WHEN t.TotalExposure >= 250000 THEN 'SME'
            ELSE 'RETAIL'
        END
    FROM dbo.Customer c
    INNER JOIN (
        SELECT CustomerId, SUM(OutstandingPrincipal) AS TotalExposure
        FROM dbo.LoanAccount
        WHERE Status = 'ACTIVE'
        GROUP BY CustomerId
    ) t ON t.CustomerId = c.CustomerId
    WHERE c.IsActive = 1 AND c.SegmentCode <> 'PRIV';
END
