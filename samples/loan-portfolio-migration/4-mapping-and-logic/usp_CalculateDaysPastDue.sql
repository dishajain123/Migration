/*
  Procedure   : dbo.usp_CalculateDaysPastDue
  Description : Recomputes days past due for every active loan from its next due date.
  Author      : Credit Operations (T. Alvarez)
  Created     : 2017-03-14
  Modified    : 2021-08-02  Never return a negative value (INC-44817)
*/
CREATE PROCEDURE dbo.usp_CalculateDaysPastDue
    @AsOfDate DATE
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE la
    SET la.DaysPastDue = CASE
            WHEN la.NextDueDate IS NULL THEN 0
            WHEN la.NextDueDate >= @AsOfDate THEN 0
            ELSE DATEDIFF(DAY, la.NextDueDate, @AsOfDate)
        END
    FROM dbo.LoanAccount la
    WHERE la.Status = 'ACTIVE';
END
