---
description: At the beginning of each new chat regarding LF-Employee-Tabulator, read copilot-context.md to understand the project architecture, conventions, and constraints.
# applyTo: 'Describe when these instructions should be loaded by the agent based on task context' # when provided, instructions will automatically be added to the request context when the pattern matches an attached file
---

<!-- Tip: Use /create-instructions in chat to generate content with agent assistance -->

Read copilot-context.md to understand the project architecture, conventions, and constraints before investigating or modifying code. Treat it as background context, but verify relevant details against the current codebase.

Laserfiche Reference Material
Local reference documentation is available at:

.reference/lf-form-builder/

This directory contains third-party LFForm documentation and TypeScript definitions.

Rules:

Do not modify these files.
Do not include them in application builds.
Do not search them during routine application development.
Consult them when investigating LFForm API behavior, integration issues, or undocumented interfaces.
Prefer docs/ and types/src/ before examining implementation source code.
Treat this material as reference documentation, not as an application dependency.