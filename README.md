# ask-user-question

**Let [Pi](https://pi.dev/) ask you to choose before it starts work.**

You ask Pi to write release notes. Are they for developers or end users? Should they cover every bug fix, or just the highlights and upgrade steps?

With `AskUserQuestion`, Pi can ask both questions at once. Pick an audience, check the sections you want and add a note about what matters most. If none of the options fit, write your own answer or talk it through with Pi.

![Pi asks which sections to include in the release notes. Highlights and Upgrade steps are checked.](assets/sections.png)

*Both examples show the extension’s dialog rendered with sample questions and Pi 1.12.0’s built-in dark theme.*

## Try it in Pi

You need the main interactive Pi terminal and a model you already use there. Tested on Windows with Pi 1.12.0 and Node.js 22.24.0. Pi supplies the runtime dependencies.

Try it for one session:

```sh
pi -e git:github.com/EarthanLuo/ask-user-question
```

Or install it for future sessions:

```sh
pi install git:github.com/EarthanLuo/ask-user-question
```

The Git commands use the version on GitHub. To try this checkout of **0.2.0** instead, run `pi -e .` from the repository root. If Pi is already open with the extension installed, run `/reload` while it’s idle.

There’s no slash command to remember. Just ask Pi:

> Before writing the release notes, use `AskUserQuestion` to ask me two questions together. Let me choose one audience (end users or developers) and any combination of sections (highlights, bug fixes, upgrade steps).

1. **Audience:** Move with **↑ / ↓** and press **Enter** on **End users**.
2. **Sections:** Press **Space** on **Highlights** and **Upgrade steps**. Press **Enter** to review both answers.
3. **Review:** Press **n**, type `Lead with the new offline mode.` and press **Enter** to save the note.

![The Review tab shows End users, Highlights and Upgrade steps, and a note to lead with the new offline mode. Submit answers is highlighted.](assets/review.png)

The **2/2** means both questions have answers. **Nothing has been sent yet.** Press **Enter** on **Submit answers** to send your choices and note to Pi. Changed your mind? Use **← / →** to revisit a question without losing the other answer.

## When does Enter send my answer?

**One question** skips Review. For a single choice, **Enter** or **Space** sends the option you’re on. For multiple choices, use **Space** to check or uncheck options, then press **Enter** on a regular option to send the checked items. Moving the cursor never checks an item.

**Two or more questions** always end at Review. Use **Tab / Shift+Tab** or **← / →** to move between questions and Review in any order. If you try to submit with a gap, Pi takes you to the first unanswered question. Press **n** on Review to add or edit a note. Save an empty note to remove it.

## What if none of the choices fit?

- **Write your own answer.** Choose **Other** and type it. For a single choice, saving works just like choosing a listed option. For multiple choices, you can combine your text with checked items. Saving returns you to the list; press **Enter** to confirm.
- **Talk it through.** Choose **Chat about this** to discard the whole draft and tell Pi you’d rather discuss the question. For example, you might want to know which bug fixes affect end users before deciding what to include.
- **Back out.** In an editor, **Esc** discards only your latest edit and restores the previous answer or note. Outside an editor, **Esc** cancels the entire dialog.

## What gets shared?

When you submit, Pi gives the model your answers and any note. The questions and submitted answers are part of the Pi conversation. Press **Ctrl+O** to expand the tool result and read the full text.

If you cancel or choose **Chat about this**, Pi can still record the questions and how you exited. **No draft selections, custom answers or notes go into the tool result, session record or model request.** The extension keeps no separate history. Text is visible while you type, so don’t enter passwords or tokens.

<details>
<summary>Keyboard shortcuts, limits and troubleshooting</summary>

- **Prefer letter keys?** Use **j / k** to move down or up. On narrow terminals, the active tab replaces the full tab strip. Use **Page Up / Page Down** to read long content. If the focused row scrolls out of view, **Enter** or **Space** brings it back without activating it.
- **No Other option?** Pi can limit a question to its listed choices. **Chat about this** is still available. To remove a custom answer from a multi-select question, edit it and save it empty.
- **No dialog?** Ask Pi to use `AskUserQuestion` by name. Only the model in the main interactive session can open it. Subagents, RPC, print and JSON modes can’t. If the tool fails, Pi can ask in plain text instead.
- **Limits:** Pi can ask 1–4 questions at a time with 1–8 distinct options each. Each custom answer and the note can contain up to 2,000 characters. An overlong edit stays open for correction.
- **Upgrading from 0.1.0?** Version 0.2.0 blocks nested calls from other tools and codemode. It does not rewrite old session files, which may still contain cancelled drafts. See the [changelog](CHANGELOG.md).
- **Managing the extension:** Check with `pi list`, update with `pi update git:github.com/EarthanLuo/ask-user-question` or remove with `pi remove git:github.com/EarthanLuo/ask-user-question`.

</details>

<details>
<summary>Example tool input for prompt authors</summary>

Pi supplies this input when it calls the tool. You don’t need to write JSON to answer a question.

```json
{
  "questions": [
    {
      "header": "Audience",
      "question": "Who will read the release notes?",
      "options": [{ "label": "End users" }, { "label": "Developers" }]
    },
    {
      "header": "Sections",
      "question": "Which sections should the release notes include?",
      "multiSelect": true,
      "options": [
        { "label": "Highlights", "description": "Show what people can do in the new version." },
        { "label": "Bug fixes", "description": "List the problems this release solves." },
        { "label": "Upgrade steps", "description": "Explain what to do before updating." }
      ]
    }
  ]
}
```

`header` defaults to `Q1`, `Q2`, etc. `multiSelect` defaults to `false` and `allowOther` to `true`. Maximum lengths in Unicode code points: question 500, header 20, label 100, description 500. Invalid questions fail before the dialog opens.

</details>

## Development and contributing

Have an idea or found a bug? [Open an issue](https://github.com/EarthanLuo/ask-user-question/issues). To run the extension locally, test a change or send a pull request, start with the [developer guide](DEVELOPMENT.md).

- Design principles: [PHILOSOPHY.md](PHILOSOPHY.md)
- Release history: [CHANGELOG.md](CHANGELOG.md)
