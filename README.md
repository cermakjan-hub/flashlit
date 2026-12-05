# Flashlit for Claude Code

The Claude Code plugin for [Flashlit](https://flashlit.app), called Stackwarden before. Say "I want to use Flashlit" in a repo: it finds what the repo runs on, reads your accounts through the CLIs you're signed in to, such as Vercel's and Supabase's, and files the repo as a project, with one approval in your browser and no key to paste. A panel beside the chat shows your Flashlit organization.

What it runs, reads, writes, connects to and sends, each with the file that does it: [plugin-cli/README.md, "What it does on your computer"](plugin-cli/README.md#what-it-does-on-your-computer). The plugin is readable source, with no build step and no third-party packages.

## Install

In Claude Code 2.1.330 or newer, with Node.js 22 or newer, in a terminal:

```bash
claude plugin install flashlit --marketplace https://github.com/cermakjan-hub/flashlit.git
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `cermakjan-hub/flashlit`, then Add plugin.

## Updates

Claude Code leaves auto-update off for this marketplace. The Flashlit panel offers to turn it on with one click. It sets `autoUpdate` on this marketplace in your `~/.claude/settings.json`, adding the marketplace's entry with the source Claude Code recorded when there is none, and changes nothing else. You can do the same in `/plugin`, Marketplaces, flashlit. Without it, the panel says when a new version is out and updates it with "Update now".

## This repo

Each version is published here from Flashlit's private repository, so a change made here directly is overwritten by the next one. Report problems as issues here; for a security problem, see [plugin-cli/SECURITY.md](plugin-cli/SECURITY.md).

## License

Apache License 2.0; see [LICENSE](LICENSE).
