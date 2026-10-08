#!/usr/bin/env bash
# ==============================================================================
# Poetics Platform | Merge Conflict Marker Detection
# Uses git grep with binary exclusion (-I) and untracked file scanning (--untracked)
# Specifically flags <<<<<<< and >>>>>>> conflict boundaries, avoiding false
# positives on Markdown Setext headings (e.g., =======).
# ==============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${REPO_ROOT}"

# Scan tracked and untracked source files
CONFLICTS=$(git grep -I --untracked -n -E '^(<<<<<<< |>>>>>>> )' -- 'apps/' 'packages/' 'supabase/' 'scripts/' 'docs/' 2>/dev/null || true)

if [ -n "${CONFLICTS}" ]; then
    echo "❌ Leftover merge conflict markers detected:"
    echo "${CONFLICTS}"
    exit 1
fi

# Also check for ======= when in the same file as any conflict markers
EQUALS=$(git grep -I --untracked -n -E '^=======$' -- 'apps/' 'packages/' 'supabase/' 'scripts/' 'docs/' 2>/dev/null || true)
if [ -n "${EQUALS}" ]; then
    FILES_WITH_EQUALS=$(echo "${EQUALS}" | cut -d: -f1 | sort -u)
    FOUND_PAIR=0
    for f in ${FILES_WITH_EQUALS}; do
        if git grep -I -q -E '^<<<<<<<' -- "${f}" 2>/dev/null; then
            echo "❌ Conflict separator '=======' found in file with conflict header: ${f}"
            FOUND_PAIR=1
        fi
    done
    if [ ${FOUND_PAIR} -eq 1 ]; then
        exit 1
    fi
fi

exit 0
