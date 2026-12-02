#!/bin/bash

# Stays silent and exits 0 on every path, so it can never fail a session.

[ -n "${HC_TERMINAL_ID:-}" ] || exit 0

# The session's own PATH decides whether an agent can call hws by name.
command -v hws >/dev/null 2>&1 && export HWS_ON_PATH=1

# ~/.local/bin comes first, so hws resolves there before the rest of PATH.
export PATH="$HOME/.local/bin:$PATH"

command -v hws >/dev/null 2>&1 || exit 0
command -v node >/dev/null 2>&1 || exit 0

node "${0%/*}/session-start.mjs" 2>/dev/null
exit 0
