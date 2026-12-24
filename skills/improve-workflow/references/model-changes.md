# Model changes: Claude Opus 5.5 to 5.6

Read this before proposing a rule, a skill change or a model pin when the digest shows a `Model change:` line,
a `not seen on … yet` label, a `model_changed` verdict or an `outdated_model` finding.

Checked on 2026-12-24 against Anthropic's
[What's new](https://platform.claude.com/docs/en/models/opus-5-6/whats-new-opus-5-6) and
[prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6).
For any other model pair, read that model's own pages; do not reuse this table.

Anthropic's advice is to keep prompts that work on 5.5 and change only what misbehaves on 5.6. Its sample
prompts are for apps that call the API directly, so do not paste them into CLAUDE.md or AGENTS.md.

| The user keeps typing | What differs on 5.6 | What to propose |
|---|---|---|
| "shorter", "summarize" | Writes more concisely, but can go slightly over a strict limit | Wait until it is seen on 5.6 |
| "more detail", "you left out …" | In rare cases too terse for detailed work | Ask for full detail in the one skill that needs it |
| "what are you doing", "what is the plan" | May call tools before it states its plan | One rule: say the plan in a sentence or two first |
| "go ahead", "proceed", "continue" | Can be more cautious than needed | Name the steps that need no approval, and keep the ones that do as explicit rules |
| "you read too much", or higher cost per use | May read more than the task needs with search or document tools | Narrow what the skill reads; Anthropic's sample text is not meant for coding |
| Time estimates look wrong | Usually assumes that the model does the work | Say in the prompt when people do the work |

Style rules written for older models, such as "drop grammar to be brief", can make 5.6 harder to read. If the
user says the writing is hard to follow, propose removing such a rule before adding a new one.

Effort levels have the same names, but a level is not the same amount of thinking on both models. When a pin
moves to 5.6, do not assume the old effort still fits: propose `medium` (the default) as the starting point and
say it needs a comparison on the user's own tasks.
