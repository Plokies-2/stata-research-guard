version 18.0

* The bundled NLSW 1988 extract contains only women.
sysuse nlsw88, clear
display as text "Source observations: " as result _N

* Report sequential exclusions. Missing values are counted in the complete-case step.
local before = _N
drop if wage <= 0
display as text "Removed for nonpositive hourly wage: " as result `before' - _N

local before = _N
drop if hours <= 0
display as text "Removed for nonpositive usual hours: " as result `before' - _N

local before = _N
drop if missing(wage, hours, union, age, grade, ttl_exp, tenure, race, ///
    south, smsa, c_city, industry, occupation, married, never_married, collgrad)
display as text "Removed for missing analysis or sample variables: " as result `before' - _N
display as text "Complete-case analysis observations: " as result _N

generate double ln_wage = ln(wage)
label variable ln_wage "Log hourly wage"
generate int age_sq = age^2
label variable age_sq "Age squared"
generate double tenure_sq = tenure^2
label variable tenure_sq "Job tenure squared"

isid idcode
assert inlist(union, 0, 1)
assert inlist(married, 0, 1) & inlist(never_married, 0, 1) & married + never_married <= 1
tabulate married never_married
save "$data_dir/nlsw88_analysis.dta", replace
