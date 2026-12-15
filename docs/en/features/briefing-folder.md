# Briefing folder

[Deutsch](../../funktionen/chefmappe.md) · **English**

## Why

In the Jour fixe (your regular one-on-one with your manager) time is short. The briefing folder sorts your topics for your manager by what you need from him:

- **Entscheiden lassen** (for decision): He has to approve or decide something.
- **Eskalieren** (escalate): Something is stuck and you need his support.
- **Informieren** (for information): He should know about it; there is nothing to do.

That way the decisions come first, and information can be dropped at the end if necessary or sent by email.

## How it works

1. Collect topics for your manager as usual, e.g. `+Chef Budget 2027 freigeben` (approve budget 2027).
2. Open the topic (tap it). Under **Chef-Mappe** (briefing folder) choose **Entscheiden lassen**, **Eskalieren** or **Informieren**. The field only exists for topics, not for tasks.
3. Under **Personen → Chef** (People → manager) you find the **Chef-Mappe** section with the topics by category.
4. **Mappe kopieren** (copy folder) puts it on the clipboard as text, e.g. for the Jour fixe invitation (example below).
5. **Agenda kopieren** (copy agenda, at the top of the person detail) also groups the topics by category. Topics without a category appear there under „Weitere Themen“ (other topics).
6. In **Gesprächsmodus** (meeting mode, Jour fixe starten), the agenda for your manager is grouped the same way.

This is what the copied folder looks like (the app writes it in German):

```
Mappe für Chef, Stand 15.12.2026

Entscheiden lassen:
• Budget 2027 freigeben (bis Fr 18.12.)

Eskalieren:
• Dienstleister liefert Pentest-Bericht nicht

Informieren:
• Audit ISO 27001 bestanden
```

In English, roughly: "Folder for Chef, as of 15 Dec 2026. For decision: • Approve budget 2027 (by Fri 18 Dec). Escalate: • Service provider is not delivering the pentest report. For information: • ISO 27001 audit passed."

The section appears for every person with the relationship „Chef“ (manager) and for every person who has at least one topic with a category. So you can also use the folder for another manager or a customer.

## Examples

- **Jour fixe:** Three items for decision, one to escalate, four for information. You send the folder the evening before so he can prepare, and in the morning you go through the decisions first.
- **From the weekly with your team leads:** Max reports that a service provider is not delivering. You create `+Chef Dienstleister liefert nicht` (service provider not delivering) and set the category to **Eskalieren**.
- **Information only:** If time runs out, you copy the „Informieren“ part of the folder into a short email.

## Shorthand

You set the category in the topic, not in the shorthand. You create topics for your manager with `+Chef Thema` (or with his short code).

## Settings

Turn it on and off under **Einstellungen → Funktionen → Chef-Mappe** (Settings → Features → briefing folder). When it is off, the field in the topic, the section in the person detail and the grouping in meeting mode disappear. The saved categories are kept.

## Via API and MCP

- REST: `PATCH /api/aufgaben/{id}` with `{"mappe": "entscheiden" | "eskalieren" | "informieren" | null}`. `GET /api/agenda/{personId}` returns the agenda as Markdown, grouped by category.
- MCP:
  - `chef_mappe` (read): topics by category with ready-to-copy text. Without `person` it uses the person with the relationship „Chef“. Example: "What do I have for my manager to decide?"
  - `aufgabe_anlegen` and `aufgabe_aendern` with `mappe` set the category.
  - `gespraech_vorbereiten` includes the folder for your manager.

## Privacy

- The category is just an attribute of the topic (unencrypted, without content). Titles and notes stay encrypted as always.
- Confidential topics are included in the folder. When copying, the app points this out („enthält ein vertrauliches Thema“ (contains a confidential topic)).
- API tokens without the „vertraulich“ (confidential) permission see confidential topics in the folder only as „Vertraulich“, without title and note.
