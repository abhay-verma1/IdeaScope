# Similarity evaluation results

Generated 2026-10-28 by `pnpm --filter @ideascope/eval pairs`.
99 pairs: 51 similar, 28 hard negatives, 20 easy negatives.

| Model             | Average precision | Threshold                                      | Cut-off | Precision | Recall | F1   |
| ----------------- | ----------------- | ---------------------------------------------- | ------- | --------- | ------ | ---- |
| nomic-embed-text  | 0.922             | Trend cut-off (M4)                             | 0.797   | 1.00      | 0.14   | 0.24 |
| nomic-embed-text  | 0.922             | Estimate cut-off (M7)                          | 0.617   | 0.87      | 0.92   | 0.90 |
| nomic-embed-text  | 0.922             | Best F1 on these pairs (in-sample, optimistic) | 0.616   | 0.87      | 0.94   | 0.91 |
| nomic-embed-text  | 0.922             | Best F1, leave-one-idea-out (honest)           | 0.617   | 0.87      | 0.92   | 0.90 |
| bge-small-en-v1.5 | 0.909             | Trend cut-off (M4)                             | 0.787   | 1.00      | 0.25   | 0.41 |
| bge-small-en-v1.5 | 0.909             | Estimate cut-off (M7)                          | 0.610   | 0.84      | 0.94   | 0.89 |
| bge-small-en-v1.5 | 0.909             | Best F1 on these pairs (in-sample, optimistic) | 0.615   | 0.84      | 0.94   | 0.89 |
| bge-small-en-v1.5 | 0.909             | Best F1, leave-one-idea-out (honest)           | 0.610   | 0.80      | 0.92   | 0.85 |

![Precision-recall curves](pr-curve.svg)

## nomic-embed-text: mistakes at the best-F1 threshold (0.616)

| Pair  | Label       | Kind          | Score | Idea                   | Repo                                |
| ----- | ----------- | ------------- | ----- | ---------------------- | ----------------------------------- |
| i11-4 | not similar | hard_negative | 0.736 | AI Discord bot         | sbdh11/KarmaBot                     |
| i12-4 | not similar | hard_negative | 0.731 | AI Telegram bot        | telegram-bot-sdk/telegram-bot-sdk   |
| i11-3 | not similar | hard_negative | 0.716 | AI Discord bot         | father-bot/chatgpt_telegram_bot     |
| i07-4 | not similar | hard_negative | 0.678 | Password manager       | efchatz/pandora                     |
| i16-3 | not similar | hard_negative | 0.665 | Realtime chat app      | minimaxir/simpleaichat              |
| i10-2 | not similar | hard_negative | 0.655 | Habit tracker          | DennisBauer/RecurringExpenseTracker |
| i18-4 | not similar | hard_negative | 0.639 | AI flashcard generator | srid/neuron                         |
| i16-1 | similar     | positive      | 0.604 | Realtime chat app      | fluxerapp/fluxer                    |
| i14-2 | similar     | positive      | 0.575 | Online store           | sadmann7/skateshop                  |
| i14-3 | similar     | positive      | 0.507 | Online store           | ethanniser/NextFaster               |

## bge-small-en-v1.5: mistakes at the best-F1 threshold (0.615)

| Pair  | Label       | Kind          | Score | Idea                   | Repo                                   |
| ----- | ----------- | ------------- | ----- | ---------------------- | -------------------------------------- |
| i11-3 | not similar | hard_negative | 0.781 | AI Discord bot         | father-bot/chatgpt_telegram_bot        |
| i12-4 | not similar | hard_negative | 0.743 | AI Telegram bot        | telegram-bot-sdk/telegram-bot-sdk      |
| i11-4 | not similar | hard_negative | 0.728 | AI Discord bot         | sbdh11/KarmaBot                        |
| i10-2 | not similar | hard_negative | 0.705 | Habit tracker          | DennisBauer/RecurringExpenseTracker    |
| i16-3 | not similar | hard_negative | 0.688 | Realtime chat app      | minimaxir/simpleaichat                 |
| i16-4 | not similar | hard_negative | 0.664 | Realtime chat app      | HKUDS/nanobot                          |
| i07-4 | not similar | hard_negative | 0.661 | Password manager       | efchatz/pandora                        |
| i09-3 | not similar | hard_negative | 0.649 | Markdown editor        | prathamVaidya/supercode-tinymce-plugin |
| i18-4 | not similar | hard_negative | 0.617 | AI flashcard generator | srid/neuron                            |
| i14-3 | similar     | positive      | 0.584 | Online store           | ethanniser/NextFaster                  |
| i07-1 | similar     | positive      | 0.580 | Password manager       | aliasvault/aliasvault                  |
| i05-2 | similar     | positive      | 0.546 | To-do list app         | wisnukurniawan/Compose-ToDo            |
