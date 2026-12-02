# A scheduled period and a previous reading

A synthetic sensor is checked every two days. Its battery charge is 96%, 91% and 84% on days 2, 4 and 8. There was no check on day 6. The report needs both the change over two days and the change since the previous recorded check, in percentage points.

```stata
xtset sensor day, delta(2)
generate change_two_days = D.battery_pct
by sensor (day): generate change_since_check = battery_pct - battery_pct[_n-1]
```

On day 8 the two-day change is missing and the change since the previous check is −7 percentage points. The declaration establishes both the time step and the sort order. Reuse an existing declaration when it matches the requested period. A recorded check with missing battery charge is still the previous check. If only the day 8 result is reported, apply that display restriction after using the eligible history. Filling the gap would create a row for day 6 and change which row the subscript reads. [Stata panel settings](https://www.stata.com/manuals/xtxtset.pdf) and [gap filling](https://www.stata.com/manuals/tstsfill.pdf)
