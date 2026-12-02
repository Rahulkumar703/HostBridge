---
name: documentation-research
description: Look up current official documentation, versions and breaking changes for a library or tool before using it. Use before choosing or using any dependency or API.
argument-hint: "<library or tool> <what to find out>"
---

Research: $ARGUMENTS

1. Use Context7 first: `resolve-library-id`, then `query-docs` with one specific question per call (no more than 3 calls per library). Pass the installed version when known.
2. If Context7 lacks the answer, use official vendor documentation or the package registry. Prefer official sources over blogs.
3. Report briefly:
   - Current stable version and release date, maintenance status
   - Compatibility notes (Node.js, Electron, other packages)
   - Breaking changes or deprecations that affect us
   - The answer to the question, with the source URL
4. Never guess a version. If it cannot be verified, say so.
