# Prompts for Copilot

[Deutsch](../../funktionen/prompts.md) · **English**

## Why

Many tasks come up in Teams meetings, chats and emails. With the prompts, you have Microsoft 365 Copilot summarise what is new. Claude then compares it with your tasks and creates whatever is missing.

## How it works

1. Open the speech bubble icon at the top right (on the iPhone under **Mehr** (More)) → **Prompts für Copilot** (prompts for Copilot).
2. Choose a template and tap **Kopieren** (copy). The app fills in placeholders such as `{{TEAM}}`, `{{CHEF}}` and `{{ROLLEN}}` with your roles and people.
3. Paste the prompt into Copilot, e.g. in Teams for the meeting (recap) or in Copilot Chat.
4. Copilot returns a block that starts with `AUFGABEN-IMPORT v1`.
5. Give the block to Claude (Claude Code or Claude Desktop with the Aufgaben MCP server). Claude
   - matches the names to your people,
   - looks for matching open tasks (something already known becomes an addendum instead of a duplicate task),
   - shows you the plan,
   - only creates, adds to or ticks off tasks after you say yes.

## The templates

| Template | For |
|---|---|
| Besprechung → Aufgaben (meeting → tasks) | Teams meeting with recording |
| Jour fixe → Aufgaben und nächste Agenda (Jour fixe → tasks and next agenda) | one-on-one, team round (e.g. weekly) or Jour fixe (regular one-on-one) with your manager |
| Morgens: Neues aus Teams und Outlook (mornings: what's new in Teams and Outlook) | everything since 5 pm yesterday, on Mondays since Friday |
| E-Mails → Aufgaben (emails → tasks) | an email thread or the last 7 days |
| Teams-Chat oder Kanal → Aufgaben (Teams chat or channel → tasks) | chats and channels of the last 14 days |
| Kalender: Woche vorbereiten (calendar: prepare the week) | what needs preparation next week |

Copilot does not get your task list. It only returns what is new or looks done. Claude does the matching.

## Your own prompts

- **Bearbeiten** (edit): change text and title.
- **Neu** (new): create your own templates, e.g. for a steering committee.
- **Zurücksetzen** (reset): reset a changed template to the shipped version.
- Every user has their own list.

## Settings

Under **Einstellungen → Funktionen → Prompts für Copilot** (Settings → Features → prompts for Copilot) you turn off the icon. Your prompts stay saved.

## Via API

`GET/PUT/DELETE /api/prompts`. Prompts are only reachable from a signed-in session, not with an API token.

## Privacy

Saved prompts are encrypted with your data key. Whatever you paste into Copilot is processed by Microsoft according to your company's rules.
