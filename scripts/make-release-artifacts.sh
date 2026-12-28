#!/bin/bash
#
# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#  http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.
#

# Creates the following releases with archives (.tar.gz/.zip), signatures and checksums:
#   binary  (-bin)     - contains the userale dist binary release
#   source  (-src)     - contains all the source code files that are permitted to be released

set -e

# Import common script and run clone for useralejs
release_script_dir=$( cd $( dirname $0 ) && pwd )
[ -f "${release_script_dir}/common.sh" ] || {
    echo >&2 "Could not find common.sh in the same directory as this script"
    exit 1
}
. "${release_script_dir}/common.sh"

###############################################################################
show_help() {
    cat >&2 <<END
Usage: make-release-artifacts.sh [-v version] [-r rc_number]
Prepares and builds the source and binary distribution artifacts of an Apache Flagon
release.

  -v VERSION                 overrides the name of this version, if detection
                             from package.json is not accurate for any reason.
  -r RC_NUMBER               specifies the release candidate number. The
                             produced artifact names include the 'rc' suffix,
                             but the contents of the archive artifact do *not*
                             include the suffix. Therefore, turning a release
                             candidate into a release requires only renaming
                             the artifacts.
  -y                         answers "y" to all questions automatically, to
                             use defaults and make this suitable for batch mode
  -n                         dry run - NPM deployments and SVN commits will
                             NOT be done. This will still delete working and
                             temporary files, however.

Specifying the RC number is required. Specifying the version number is
discouraged; if auto detection is not working, then this script is buggy.

Additionally if APACHE_DIST_SVN_DIR is set, this will transfer artifacts to
that directory.
END
}

###############################################################################
# Argument parsing
rc_suffix=
OPTIND=1
while getopts "h?v:r:y?:n?" opt; do
    case "$opt" in
        h|\?)
            show_help
            exit 0
            ;;
        v)
            current_version=$OPTARG
            ;;
        r)
            rc_suffix=$OPTARG
            ;;
        y)
            batch_confirm_y=true
            ;;
        n)
            dry_run=true
            ;;
        *)
            show_help
            exit 1
    esac
done

shift $((OPTIND-1))
[ "$1" = "--" ] && shift

###############################################################################
# Prerequisite checks
assert_in_project_root

detect_version

###############################################################################
# Determine all filenames and paths, and confirm

release_name=apache-flagon-useralejs-${current_version}
if [ -z "$rc_suffix" ]; then
    fail Specifying the RC number is required
else
    artifact_name=${release_name}
    if [[ "$rc_suffix" =~ ^[0-9]+$ ]]; then
        rc_dir_name=$(printf "%s-RC-%02d" "${release_name}" "$((10#${rc_suffix}))")
    else
        rc_dir_name="${release_name}-RC-${rc_suffix}"
    fi
fi

userale_dir=$( pwd )
working_dir="$(mktemp -d "${TMPDIR:-/tmp}/flagon-release.XXXXXX")"
trap 'rm -rf "${working_dir}"' EXIT
staging_dir="${working_dir}/source"
src_staging_dir="${staging_dir}/${release_name}-src"
bin_staging_dir="${working_dir}/bin"
artifact_dir="${release_script_dir}/${rc_dir_name}"

echo "The version is ${current_version}"
echo "The rc directory is ${rc_dir_name}"
echo "The release name is ${release_name}"
echo "The artifact name is ${artifact_name}"
echo "The artifact directory is ${artifact_dir}"
if [ -z "${dry_run}" ] && [ -n "${APACHE_DIST_SVN_DIR}" ] ; then
  echo "The artifacts will be copied to ${APACHE_DIST_SVN_DIR}/${rc_dir_name} and readied for commit"
else
  echo "The artifacts will not be copied into a Subversion working copy"
fi
echo "The working directory is ${working_dir}"
echo ""
confirm "Is this information correct? [y/N]" || exit
if [ -z "${dry_run}" ] && [ -n "${APACHE_DIST_SVN_DIR}" ]; then
    echo ""
    confirm "Stage signed artifacts into ${APACHE_DIST_SVN_DIR}/${rc_dir_name}? [y/N]" || exit
fi

# Locate GPG binary portably
GPG_BIN=$(command -v gpg2 || command -v gpg || true)

if [ -z "${dry_run}" ]; then
    [ -n "${GPG_BIN}" ] || fail "Could not find gpg2 or gpg on PATH"
    export GPG_TTY=$(tty 2>/dev/null || true)
    if command -v gpgconf >/dev/null 2>&1; then
        gpgconf --launch gpg-agent || true
    fi
    # A GPG no-op, but causes the password request to happen. It should then be cached by gpg-agent.
    "${GPG_BIN}" -o /dev/null --sign /dev/null
else
    echo "Dry run (-n): skipping GPG signing and SVN staging."
fi

###############################################################################
# Source release
echo "Creating source release folder called ${src_staging_dir} for ${release_name}"
set -x
mkdir -p "${staging_dir}"
git archive --format=tar --prefix="${release_name}-src/" HEAD | tar -xf - -C "${staging_dir}"

rm -rf "${artifact_dir}"
mkdir -p "${artifact_dir}"
if [ -f "${src_staging_dir}/products/userale/packages/flagon-userale/CHANGELOG.md" ]; then
    cp "${src_staging_dir}/products/userale/packages/flagon-userale/CHANGELOG.md" "${artifact_dir}/CHANGELOG.md"
fi
set +x
echo "Creating artifact ${artifact_dir}/${artifact_name}-src.tar.gz and .zip"
set -x
( cd "${staging_dir}" && tar czf "${artifact_dir}/${artifact_name}-src.tar.gz" "${release_name}-src" )
( cd "${staging_dir}" && zip -qr "${artifact_dir}/${artifact_name}-src.zip" "${release_name}-src" )

# ###############################################################################
# Binary release
set +x
echo "Proceeding to build binary release in ${bin_staging_dir}"
set -x

mkdir -p "${bin_staging_dir}"

# Perform the build
if [ -f "${src_staging_dir}/products/userale/package.json" ]; then
    ( cd "${src_staging_dir}/products/userale" && pnpm install && pnpm build && pnpm -r test )
    built_dir="${src_staging_dir}/products/userale/packages/flagon-userale/build"
elif [ -d "${src_staging_dir}/packages/flagon-userale" ]; then
    ( cd "${src_staging_dir}" && pnpm install && pnpm build && pnpm -r test )
    built_dir="${src_staging_dir}/packages/flagon-userale/build"
else
    ( cd "${src_staging_dir}" && pnpm install && pnpm build && pnpm test )
    built_dir="${src_staging_dir}/build"
fi

set +x
echo "Make artifacts"
set -x

# copy js, min version of userale.js, and webExt files
mkdir -p "${bin_staging_dir}/${release_name}-bin"

cp -R "${built_dir}/"* "${bin_staging_dir}/${release_name}-bin"

# copy in the LICENSE, README, CHANGELOG and NOTICE
if [ -f "${src_staging_dir}/products/userale/packages/flagon-userale/README.md" ]; then
    cp "${src_staging_dir}/products/userale/packages/flagon-userale/README.md" "${bin_staging_dir}/${release_name}-bin"
else
    cp "${src_staging_dir}/README.md" "${bin_staging_dir}/${release_name}-bin"
fi
if [ -f "${src_staging_dir}/products/userale/packages/flagon-userale/CHANGELOG.md" ]; then
    cp "${src_staging_dir}/products/userale/packages/flagon-userale/CHANGELOG.md" "${bin_staging_dir}/${release_name}-bin"
fi
cp "${src_staging_dir}/LICENSE" "${bin_staging_dir}/${release_name}-bin"
cp "${src_staging_dir}/NOTICE" "${bin_staging_dir}/${release_name}-bin"


( cd "${bin_staging_dir}" && tar czf "${artifact_dir}/${artifact_name}-bin.tar.gz" "${release_name}-bin" )
( cd "${bin_staging_dir}" && zip -qr "${artifact_dir}/${artifact_name}-bin.zip" "${release_name}-bin" )

###############################################################################
# Signatures and checksums

( cd "${artifact_dir}" &&
    for a in *.tar.gz *.zip; do
        if [ -n "${GPG_BIN}" ]; then
            "${GPG_BIN}" --print-md SHA512 "${a}" > "${a}.sha512"
        elif command -v sha512sum >/dev/null 2>&1; then
            sha512sum "${a}" > "${a}.sha512"
        else
            shasum -a 512 "${a}" > "${a}.sha512"
        fi
        if [ -z "${dry_run}" ]; then
            "${GPG_BIN}" --armor --output "${a}.asc" --detach-sig "${a}"
        fi
    done
)

###############################################################################
# Publish to dist repo

if [ -z "${dry_run}" ] && [ -n "${APACHE_DIST_SVN_DIR}" ] ; then (
  cd "${APACHE_DIST_SVN_DIR}"
  [ -d "${rc_dir_name}" ] && ( svn --non-interactive revert -R "${rc_dir_name}"; svn --non-interactive rm --force "${rc_dir_name}"; rm -rf "${rc_dir_name}" )
  cp -r "${artifact_dir}" "${rc_dir_name}"
  svn --non-interactive add "${rc_dir_name}"
  )
  artifact_dir="${APACHE_DIST_SVN_DIR}/${rc_dir_name}"
fi

###############################################################################
# Conclusion

set +x
echo "The release is done - here is what has been created:"
ls "${artifact_dir}"
echo "You can find these files in: ${artifact_dir}"
echo "The git commit IDs for the voting emails are:"
echo -n "apache-flagon: " && git rev-parse HEAD
git submodule --quiet foreach 'echo -n "${name}: " && git rev-parse HEAD'
