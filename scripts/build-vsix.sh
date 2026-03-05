#!/usr/bin/env bash
set -euo pipefail

npm run compile
npx @vscode/vsce package