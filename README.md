# Folder Organiser

A self-hosted LAN file and folder management application for connected server storage drives, featuring an agentic AI workflow powered by local LLMs to standardize, rename, and organize media libraries.

## Tech Stack

- **Backend:** Node.js with TypeScript
- **Frontend:** React.js with TypeScript
- **AI / LLM Integration:** Network-connected local LLMs (hosted on a separate LAN device, e.g., Mac Mini M6)

## Planned Features

- **Storage Drive File Operations:** Browse connected storage drives and move, rename, delete, and manage files and folders from the UI.
- **Network Local LLM Integration:** Connect over the LAN to local LLM inference endpoints running on a dedicated machine (e.g., Mac Mini M6).
- **Agentic AI Organization Workflow:**
  - Analyze messy filenames and directory structures.
  - Propose and execute standardized naming conventions (e.g., movies, TV shows, seasons/episodes, music, or custom rules).
  - Batch-rename and reorganize files/folders safely with preview and confirmation before applying changes.
- **Standardization Rules & History:** Configurable naming templates and operation logs/undo support for safe file management.

## Part of Home Media Manager

This repository is a connected app submodule of the [Home Media Manager](https://github.com/09satishgs/home-media-manager) gateway repository.
