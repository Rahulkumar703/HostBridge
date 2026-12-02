// PreToolUse hook for Bash: blocks clearly dangerous commands.
// Reads the tool call as JSON on stdin. Exit code 2 = block, and stderr is shown to Claude.
let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let command = "";
  try {
    command = String(JSON.parse(raw).tool_input?.command ?? "");
  } catch {
    process.exit(0); // unreadable input: do not block
  }

  const patterns = [
    [/\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\b/i, "recursive force delete"],
    [/\bRemove-Item\b[^\n]*-Recurse[^\n]*-Force|\bRemove-Item\b[^\n]*-Force[^\n]*-Recurse/i, "recursive force delete (PowerShell)"],
    [/\bgit\s+push\b[^\n]*(--force\b|\s-f\b)/i, "force push"],
    [/\bgit\s+reset\s+--hard\b/i, "git reset --hard"],
    [/\bgit\s+clean\s+-[a-z]*f/i, "git clean -f"],
    [/(curl|wget|iwr|Invoke-WebRequest)[^\n]*\|\s*(sh|bash|iex|Invoke-Expression)\b/i, "download piped to a shell"],
    [/\b(format|diskpart)\b\s+[a-z]:/i, "disk format"],
    [/--dangerously-skip-permissions/i, "permission bypass"],
  ];

  for (const [re, label] of patterns) {
    if (re.test(command)) {
      console.error(`Blocked by HostBridge safety hook: ${label}. Ask the user to run this manually if it is really needed.`);
      process.exit(2);
    }
  }
  process.exit(0);
});
