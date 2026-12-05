// `pack:win` has no environment on purpose: it used to build with the dev defaults (127.0.0.1).
console.error(
  'pack:win needs an explicit mode:\n' +
    '  pnpm --filter @hostbridge/desktop pack:win:preprod   installer for the preprod (Tailscale) setup\n' +
    '  pnpm --filter @hostbridge/desktop pack:win:prod      installer for production\n' +
    '  pnpm --filter @hostbridge/desktop pack:win:dev       unpacked dev build for local checks only (never ship)\n' +
    '  pnpm --filter @hostbridge/desktop pack:win:test      unpacked test build for the smoke test (never ship)',
);
process.exit(1);
