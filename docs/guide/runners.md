# Runners

A runner is an Orca environment that the orchestrator can reach over ssh.

## Add another Mac

- To add another Mac that has the Ganger desktop app, pick **다른 맥 · 그 맥에 Ganger 앱이 있어요** (another Mac, it has the Ganger app) in onboarding or under Runners > **러너 추가** (add runner). A Ganger app on that Mac that is connected to this server (**다른 서버에 붙기**, connect to another server) asks **이 맥을 러너로 등록할까요?** (register this Mac as a runner?); press **등록하기** (register) there and the app runs the same setup script as the terminal command and shows its progress. The request lasts 10 minutes, and only one Mac can take it. The app on the Mac that runs the server never asks.
- To add another Mac as a runner, pick **다른 맥 · 터미널 명령으로** (another Mac, terminal command) in onboarding or under Runners > **러너 추가** (add runner). Ganger shows a one-line `curl … | sh` command that works once within 10 minutes. It needs Orca on that Mac, the same tailnet, and the address other devices use to reach this server (turn on **휴대폰에서 이 Mac 열기** (open this Mac from your phone) in Settings > **모바일** (mobile)).

## Install swarmpost for swarm team runs

A ticket with the swarm label goes to a team of agents instead of one agent. The team is run by swarmpost, which you install on the runner yourself; Ganger never installs it. Runners without swarmpost keep taking ordinary runs and are skipped for swarm team runs.

On the runner, signed in as the user that Ganger reaches over ssh:

1. Install Node 24 or later and [Claude Code](https://code.claude.com/docs), and log in to Claude Code. A team that works on a repository needs macOS.
2. Make sure git can push to your repositories, and log in to the [GitHub CLI](https://cli.github.com) (`gh auth login`) so the team can open pull requests.
3. swarmpost is not on npm yet. Clone the swarmpost repository, then run `pnpm install`, `pnpm build`, and `npm link` in it.
4. Check that `swarmpost --version` works.

Ganger looks for `swarmpost` on the ssh session's `PATH`, then in `/opt/homebrew/bin`, `/usr/local/bin`, and `~/.local/bin`. If it is somewhere else, for example under a Node version manager, open the runner under **Runners**, edit it, and enter the full path in **swarmpost 실행 파일 경로** (swarmpost executable path).

The runner's detail panel shows the result under **스웜 (swarmpost)**: the version, **swarmpost 없음** (no swarmpost), or why this swarmpost can't be used. Ganger checks every five minutes, and right away when you check the runner yourself.

A swarm team run takes one more slot than its concurrent agent limit, because the lead also runs. With the default limit of 4, the runner needs a capacity of at least 5. See [Swarm team runs](configuration.md#swarm-team-runs) for the label and the limits.

## Put the ticket key in pull request titles

The orchestrator does not change your projects' agent settings. We recommend adding a rule to each project's agent instructions (for example, `AGENTS.md`) to put the ticket key in the pull request title. Otherwise, if an agent opens the pull request from a branch other than the one the orchestrator created (including by renaming that branch), the orchestrator may not find it and may record the run's pull request as missing or closed.
