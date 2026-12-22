---
version: 1.2.2
---

# Scriptorium 1.2.2 - Docs Stay Reachable While They Refresh

A push no longer blocks the site while its docs are bundled, and only the versions that changed are built again.

Before upgrading, give the container at least `512Mi` of memory: bundling now runs in a process beside the server.
