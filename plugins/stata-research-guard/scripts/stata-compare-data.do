* Compare the contents Stata reads, independent of the .dta version or save time.
program define srg_compare_data
    args before after stem
    foreach side in before after {
        quietly use "``side''", clear
        local sorted_by : sortedby
        local dataset_label : data label
        quietly label dir
        local value_labels `r(names)'
        mata: srg_write_schema(st_local("stem") + "-" + st_local("side") + ".meta")
    }

    local rc 0
    if c(k) > 0 & c(N) > 0 {
        capture noisily cf _all using "`before'"
        local rc = _rc
    }
    tempname result
    file open `result' using "`stem'.rc", write text
    file write `result' "`rc'" _n
    file close `result'
end

mata:
void srg_write_chars(real scalar file, string scalar owner)
{
    string colvector names
    real scalar i

    names = sort(st_dir("char", owner, "*"), 1)
    fputmatrix(file, names)
    for (i = 1; i <= rows(names); i++) {
        fputmatrix(file, st_global(owner + "[" + names[i] + "]"))
    }
}

void srg_write_schema(string scalar filename)
{
    real scalar file, i
    string scalar name
    string colvector labels, text
    real colvector codes

    file = fopen(filename, "w")
    fputmatrix(file, (st_nobs(), st_nvar()))
    fputmatrix(file, (st_local("sorted_by"), st_local("dataset_label")))
    srg_write_chars(file, "_dta")
    for (i = 1; i <= st_nvar(); i++) {
        name = st_varname(i)
        fputmatrix(file, (name, st_vartype(i), st_varformat(i), st_varlabel(i), st_varvaluelabel(i)))
        srg_write_chars(file, name)
    }

    labels = sort(tokens(st_local("value_labels"))', 1)
    fputmatrix(file, labels)
    for (i = 1; i <= rows(labels); i++) {
        st_vlload(labels[i], codes, text)
        fputmatrix(file, codes)
        fputmatrix(file, text)
    }
    fclose(file)
}
end
