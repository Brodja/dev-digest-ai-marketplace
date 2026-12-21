#!/usr/bin/env bash
# Append one insight to <folder>/INSIGHTS.md. Append-only: existing bytes are never rewritten.
# Usage: append-insight.sh <folder> <category> "<insight>" "<path:line>[, <path:line>...]"
#   <folder>    any folder of the repository that has an INSIGHTS.md; `.` for the root
#   <category>  dependency | fix | measured | oddity
#   <path>      relative to the root of the repository, with a line or a range (path:12-30)
# Exit 0 = appended · 2 = refused, nothing written · 3 = this evidence is already in the log (INSIGHT_ALLOW_SAME_REF=1
# appends anyway, for a different insight about the same lines)
set -euo pipefail

refuse() { echo "append-insight: $1" >&2; exit "${2:-2}"; }

[[ $# -eq 4 ]] || refuse 'usage: append-insight.sh <folder> <category> "<insight>" "<path:line>[, <path:line>...]"'
folder=$1; category=$2; text=$3; refs=$4
root=$(git rev-parse --show-toplevel 2>/dev/null) || refuse 'not a git repository'

# A path of the project: relative, with forward slashes and without `..`.
inside() { [[ $1 != /* && $1 != [A-Za-z]:* && $1 != '~'* && "/$1/" != */../* ]]; }

folder=${folder//\\//}
while [[ $folder == ./* ]]; do folder=${folder#./}; done
while [[ $folder == */ && $folder != / ]]; do folder=${folder%/}; done
[[ -n $folder ]] || folder=.
inside "$folder" || refuse "'$folder' is outside the repository"
if [[ $folder == . ]]; then name=INSIGHTS.md; else name=$folder/INSIGHTS.md; fi
log=$root/$name

case $category in dependency|fix|measured|oddity) ;; *) refuse "unknown category: $category (dependency|fix|measured|oddity)" ;; esac
[[ -f $log ]] || refuse "no $name"
[[ $text != *$'\n'* && $text != *$'\r'* && $text != *' · '* ]] || refuse "the insight must be one line without ' · '"
[[ $text =~ [^[:space:]] ]] || refuse 'the insight is empty'

# Evidence gate: every path:line must point into an existing file.
[[ $refs != *$'\n'* && $refs =~ [^[:space:],] ]] || refuse 'no path:line evidence'
IFS=',' read -ra items <<< "$refs"
for ref in "${items[@]}"; do
  ref=${ref#"${ref%%[![:space:]]*}"}; ref=${ref%"${ref##*[![:space:]]}"}
  path=${ref%:*}; lines=${ref##*:}
  [[ $ref == *:* && $lines =~ ^[0-9]{1,9}(-[0-9]{1,9})?$ ]] || refuse "bad evidence '$ref' (want path:line or path:a-b)"
  [[ $path != *\\* ]] || refuse "write the evidence with forward slashes: $path"
  inside "$path" || refuse "evidence is outside the repository: $path"
  [[ -f $root/$path ]] || refuse "evidence file not found: $path"
  first=$((10#${lines%-*})); last=$((10#${lines#*-})); total=$(wc -l < "$root/$path")
  (( first <= last )) || refuse "the range is reversed: $ref"
  (( first >= 1 && last <= total + 1 )) || refuse "$path has $((total)) lines, got $lines"
done

# The same evidence is already logged → probably a duplicate; the agent must re-read the log and decide.
if [[ -z ${INSIGHT_ALLOW_SAME_REF:-} ]]; then
  while IFS= read -r line || [[ -n $line ]]; do
    [[ ${line%$'\r'} != *"· $refs" ]] || refuse "$name already cites $refs — re-read it; set INSIGHT_ALLOW_SAME_REF=1 only for a different insight" 3
  done < "$log"
fi

# Last bytes as hex: `$(…)` would drop a newline, and some tools hide the CR.
tail_hex() { tail -c "$1" "$log" | od -An -v -tx1 | tr -d ' \r\n'; }
eol=$'\n'
if [[ $(tail_hex 2) == 0d0a ]] || { [[ $(tail_hex 1) != 0a ]] && head -n1 "$log" | od -An -v -tx1 | tr -d ' \r\n' | grep -q '0d0a$'; }; then eol=$'\r\n'; fi

entry="- $(date +%F) · $category · $text · $refs"
last=$(tail -n1 "$log" | tr -d '\r')
add=''
[[ ! -s $log || $(tail_hex 1) == 0a ]] || add=$eol   # the file must end with a newline
[[ -z $last || $last == '- '* ]] || add=$add$eol     # blank line between the header and the first entry
printf '%s%s%s' "$add" "$entry" "$eol" >> "$log"
echo "appended to $name: $entry"
