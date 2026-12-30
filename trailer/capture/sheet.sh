#!/bin/sh
# sheet.sh out.jpg columns width files… : several pictures in one
out=$1; cols=$2; w=$3; shift 3; n=$#
args=""; for f in "$@"; do args="$args -i $f"; done
f=""; l=""; i=0
while [ $i -lt $n ]; do f="$f[$i]scale=$w:-2[v$i];"; i=$((i+1)); done
i=0; while [ $i -lt $n ]; do f="$f[v$i]"; l="$l$( [ $i -gt 0 ] && echo '|' )$(( (i%cols)*w ))_$(( (i/cols)*w*9/16 ))"; i=$((i+1)); done
ffmpeg -v error -y $args -filter_complex "${f}xstack=inputs=$n:layout=$l:fill=black" -frames:v 1 -q:v 3 "$out"
