version 16
args folder receipt
* 저장된 모형을 불러오지 않고 파일별 추정 결과 개수만 기록한다.
local files : dir "`folder'" files "*.ster", respectcase
if `"`files'"' == "" exit 601
tempname out
file open `out' using "`receipt'", write text
foreach f of local files {
    quietly estimates describe using "`folder'/`f'"
    local n = r(nestresults)
    file write `out' "`f'" _tab "`n'" _n
}
file close `out'

