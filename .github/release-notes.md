---
version: 2.0.0
---

# Scriptorium 2.0.0 - Several Projects on One Instance

One Scriptorium now serves the docs of several projects, each under its own host names, and a push no longer blocks a site while its docs are bundled. With a volume, a restart serves the last content at once.

Before upgrading:

- Write `scriptorium.json` in the new shape and mount it at `/app/scriptorium.json`. A single project is a list with one site; see [Configuration](https://github.com/whereareiam/scriptorium#configuration). The `SCRIPTORIUM_*` variables are gone.
- Keep secrets in environment variables of your choice and name them in the file (`secretVariable`, `tokenVariable`).
- Give the container at least `512Mi` of memory: bundling now runs in a process beside the server.
- To keep content across restarts, mount a volume at `runtime.dataDir`.
