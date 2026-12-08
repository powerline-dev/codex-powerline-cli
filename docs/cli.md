# Powerline CLI reference

```text
codex-powerline [--config PATH] [COMMAND]
```

| Command or option | What it does |
| --- | --- |
| `configure` | Open the layout editor. This is the default in an interactive terminal. |
| `run [CODEX ARGS]` | Start the Codex terminal UI with the Powerline status bar. |
| `render` | Render a JSON status payload from standard input. This is the default when standard input is piped. |
| `--config PATH` | Use a specific Powerline settings file. Put it before the command. |
| `-h`, `--help` | Show Powerline help. |
| `-v`, `--version` | Show the Powerline version. |

## Run options

Powerline passes arguments after `run` to Codex, except for
`--yolo-on-open` before the `--` separator.

```sh
codex-powerline run --yolo-on-open
codex-powerline run --yolo-on-open resume
```

`--yolo-on-open` applies Full Access without approvals after opening a new
or resumed chat. It requires a Codex App Server that supports
`thread/settings/update`. If the server does not confirm the change, Powerline
shows a warning and leaves the chat open.

When you use `--yolo-on-open`, Powerline consumes both `--yolo` and
`--dangerously-bypass-approvals-and-sandbox` if a launcher supplies them.
Without `--yolo-on-open`, Powerline passes those flags through as usual, and
Codex does not accept them when resuming over the Powerline bridge.
