# Aufgaben app for Claude Code

[Deutsch](LIESMICH.md) · **English**

This package is a plugin for Claude Code. It brings the MCP server for your tasks, the notebook reader, the backup and a guided setup.

## Installing

1. Unzip the archive, e.g. to `~/Aufgaben-Claude` (Mac) or `%USERPROFILE%\Aufgaben-Claude` (Windows). Do not delete the folder afterwards.
2. In Claude Code (terminal or desktop app), enter:

   ```bash
   claude plugin marketplace add ~/Aufgaben-Claude --scope user
   ```

   ```bash
   claude plugin install aufgaben@aufgaben-app --scope user
   ```

   `--scope user` installs the plugin and MCP server for **all** sessions and projects. In a running session you can also use `/plugin marketplace add ~/Aufgaben-Claude` and `/plugin install aufgaben@aufgaben-app`; choose the scope "User" there. In the desktop app: + next to the input field → Plugins, scope "User".
3. Restart Claude Code and enter `/aufgaben:einrichten`. Claude guides you through the rest: connection, API access, token, notebook reader, backup.

Requirement: Node.js version 24 or later. Everything runs over the web address (HTTPS) with your API access.

## What's included

| Part | Purpose |
|---|---|
| `/aufgaben:einrichten` | guided setup, check, repair, remove |
| MCP server `aufgaben` | tasks, people, agendas and backup as tools in Claude |
| `/aufgaben:scan` | upload photos of notebook pages (including HEIC) and have them read right away |
| `/aufgaben:tagesabschluss` | create an encrypted backup now (end-of-day wrap-up) |
| `/aufgaben:sicherung` | list, check and restore backups |
| `werkzeuge/einrichtung.ts` | helper used by the setup |

## Security

- You never enter tokens in the chat. They are stored in the macOS Keychain or, on Windows, encrypted with DPAPI.
- A quantum-safe connection path is preferred. Where the server cannot provide one, the setup explicitly asks you to approve the exception.
- Updates: download the new zip from the app, unzip it into the same folder, then `/plugin marketplace update aufgaben-app`.
