version 18.0
clear all
set more off

global data_dir "data"
global ster_dir "estimates"
global table_dir "tables"
global figure_dir "figures"
global outcomes "ln_wage hours"

capture mkdir "$data_dir"
capture mkdir "$ster_dir"
capture mkdir "$table_dir"
capture mkdir "$figure_dir"

do "prepare_data.do"
do "estimate_models.do"
do "plot_union.do"
