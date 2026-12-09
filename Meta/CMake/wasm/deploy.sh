#!/usr/bin/env bash
#
# Publishes the page of the WebAssembly build to the GitHub Pages of the repository.
#
#     Meta/CMake/wasm/deploy.sh <directory-with-the-page> [repository]
#
# The page is published from the gh-pages branch of the repository, and the Pages of the repository
# are pointed at that branch. The files of the page are written in one commit, so that the page is
# never half published.

set -euo pipefail

site_dir=$(readlink -f "${1:?the directory with the page}")
repository=${2:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}

if [[ ! -f "${site_dir}/index.html" ]]; then
    echo "There is no page in ${site_dir}. Package the WebAssembly build first." >&2
    exit 1
fi

# The branch the page is published from. It holds nothing but the page.
if ! gh api "repos/${repository}/git/ref/heads/gh-pages" > /dev/null 2>&1; then
    default_branch=$(gh api "repos/${repository}" --jq .default_branch)
    default_sha=$(gh api "repos/${repository}/git/ref/heads/${default_branch}" --jq .object.sha)
    gh api --method POST "repos/${repository}/git/refs" \
        -f ref="refs/heads/gh-pages" -f sha="${default_sha}" > /dev/null
    echo "Created the gh-pages branch."
fi

parent=$(gh api "repos/${repository}/git/ref/heads/gh-pages" --jq .object.sha)

# The blobs of the files of the page.
entries_file="${TMPDIR:-/tmp}/entries.json"
: > "${entries_file}"
while IFS= read -r -d '' file; do
    path=${file#"${site_dir}/"}
    jq -n --rawfile content <(base64 -w 0 "${file}") \
        '{content: $content, encoding: "base64"}' > "${TMPDIR:-/tmp}/blob.json"
    blob=$(gh api --method POST "repos/${repository}/git/blobs" --input "${TMPDIR:-/tmp}/blob.json" --jq .sha)
    jq -n --arg path "${path}" --arg sha "${blob}" \
        '{path: $path, mode: "100644", type: "blob", sha: $sha}' >> "${entries_file}"
    echo "Prepared ${path}."
done < <(find "${site_dir}" -maxdepth 1 -type f -print0)

# The tree of the branch, with the files of the page in it.
jq -n --arg base "${parent}" --slurpfile entries "${entries_file}" \
    '{base_tree: $base, tree: $entries}' > "${TMPDIR:-/tmp}/tree.json"
tree=$(gh api --method POST "repos/${repository}/git/trees" --input "${TMPDIR:-/tmp}/tree.json" --jq .sha)

# The commit that holds the page.
jq -n --arg tree "${tree}" --arg parent "${parent}" \
    '{message: "Publish the WebAssembly build of Ladybird'"'"'s engine", tree: $tree, parents: [$parent]}' \
    > "${TMPDIR:-/tmp}/commit.json"
commit=$(gh api --method POST "repos/${repository}/git/commits" --input "${TMPDIR:-/tmp}/commit.json" --jq .sha)

# The branch, which now holds the page.
jq -n --arg sha "${commit}" '{sha: $sha, force: false}' > "${TMPDIR:-/tmp}/ref.json"
gh api --method PATCH "repos/${repository}/git/refs/heads/gh-pages" --input "${TMPDIR:-/tmp}/ref.json" --jq .object.sha

# The Pages of the repository, which serve the branch.
if ! gh api "repos/${repository}/pages" > /dev/null 2>&1; then
    gh api --method POST "repos/${repository}/pages" \
        -f source[branch]=gh-pages -f source[path]=/ > /dev/null
    echo "Enabled the Pages of the repository."
fi

gh api "repos/${repository}/pages" --jq '{url: .html_url, status: .status, branch: .source.branch}'
