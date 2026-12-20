// Builds eval/pairs.json from the compact list below. Labels were assigned by reading each
// repo's own description (see README "Evaluation"); candidates came from keyword search,
// not from the embedding search being evaluated. Run: node eval/build-pairs.mjs
import { writeFileSync } from 'node:fs';

/** [idea title, idea description, [[repo, kind, reason], ...]] */
const IDEAS = [
  [
    'Chat with your PDFs',
    'Upload PDF documents and ask questions about them; an LLM answers using retrieved passages, with citations to the pages.',
    [
      ['bhaskatripathi/pdfGPT', 'positive', 'Chat with the contents of a PDF using GPT.'],
      ['datvodinh/rag-chatbot', 'positive', 'Chat with multiple PDFs locally.'],
      ['mayooear/ai-pdf-chatbot-langchain', 'positive', 'AI PDF chatbot built with LangChain.'],
      [
        'lancedb/vectordb-recipes',
        'hard_negative',
        'Tutorials and examples for vector search, not a PDF chat app.',
      ],
      ['xitanggg/open-resume', 'hard_negative', 'Parses PDFs, but is a resume builder.'],
      ['Veirt/weathr', 'easy_negative', 'Terminal weather app.'],
    ],
  ],
  [
    'Personal expense tracker',
    'Log daily spending by category and see monthly charts of where the money goes.',
    [
      ['Tanq16/ExpenseOwl', 'positive', 'Self-hosted expense tracker.'],
      ['Spikeysanju/Expenso', 'positive', 'Minimal expense tracker app.'],
      ['eddyharrington/Tendie-Tracker', 'positive', 'Web app for tracking expenses and budgets.'],
      [
        'kaushikjadhav01/Stock-Market-Prediction-Web-App-using-Machine-Learning-And-Sentiment-Analysis',
        'hard_negative',
        'Finance, but stock prediction.',
      ],
      ['datarobot/syftr', 'hard_negative', '"Budget" means compute budget for agent workflows.'],
      ['bedimcode/portfolio-responsive-complete', 'easy_negative', 'Portfolio website.'],
    ],
  ],
  [
    'URL shortener',
    'Turn long links into short ones with custom aliases and click statistics.',
    [
      ['SinTan1729/chhoto-url', 'positive', 'Self-hosted URL shortener.'],
      ['pheralb/slug', 'positive', 'Open-source URL shortener (T3 stack).'],
      ['vincenzo-afk/SnapLink', 'positive', 'URL shortener with aliases and click analytics.'],
      ['Kyrela/FixTweetBot', 'hard_negative', 'Rewrites social links in Discord; not a shortener.'],
      ['rocksdanister/weather', 'easy_negative', 'Windows weather app.'],
    ],
  ],
  [
    'Weather app',
    'Show the current weather and a 7-day forecast for your location with clear visuals.',
    [
      ['breezy-weather/breezy-weather', 'positive', 'Feature-rich weather app.'],
      ['bmaroti9/Overmorrow', 'positive', 'Material design weather app.'],
      ['m-sehrawat/Weather-App', 'positive', 'Web app showing a weather forecast from an API.'],
      [
        'Soham-Deshpande/Stock-TFT',
        'hard_negative',
        'Time-series forecasting, but of stock prices.',
      ],
      ['Tanq16/ExpenseOwl', 'easy_negative', 'Expense tracker.'],
    ],
  ],
  [
    'To-do list app',
    'Add, complete and organise daily tasks with due dates and reminders.',
    [
      ['sabinbajracharya/fluttery-todo', 'positive', 'Todo app in Flutter.'],
      ['wisnukurniawan/Compose-ToDo', 'positive', 'Android to-do app.'],
      ['maciekt07/TodoApp', 'positive', 'React todo app.'],
      [
        'Ratimon/openquok-monorepo',
        'hard_negative',
        'Social media scheduling suite, not a task list.',
      ],
      ['rendercv/rendercv', 'easy_negative', 'Resume builder.'],
    ],
  ],
  [
    'Resume builder',
    'Fill in your experience and export a clean, professional PDF resume from templates.',
    [
      ['reactive-resume/reactive-resume', 'positive', 'Resume builder.'],
      ['sadanandpai/resume-builder', 'positive', 'Single-page resume builder.'],
      ['rendercv/rendercv', 'positive', 'Resume builder for academics and engineers.'],
      [
        'ganainy/VibeHired-ai',
        'hard_negative',
        'Job application tracker that tailors CVs; not a builder.',
      ],
      ['craftzdog/react-native-animated-todo', 'easy_negative', 'Todo app.'],
    ],
  ],
  [
    'Password manager',
    'Store passwords in an encrypted vault and autofill them, synced across devices.',
    [
      ['aliasvault/aliasvault', 'positive', 'Encrypted, self-hostable password manager.'],
      ['AChep/keyguard-app', 'positive', 'Password manager for Bitwarden and KeePass.'],
      ['OneKeePass/desktop', 'positive', 'Desktop password manager.'],
      [
        'efchatz/pandora',
        'hard_negative',
        'Red-team tool that extracts credentials from password managers.',
      ],
      ['codewithsadee/vcard-personal-portfolio', 'easy_negative', 'Portfolio website.'],
    ],
  ],
  [
    'Recipe manager',
    'Save recipes, plan weekly meals and generate a grocery list.',
    [
      ['TomBursch/kitchenowl', 'positive', 'Grocery list and recipe manager.'],
      [
        'microsoft/computervision-recipes',
        'hard_negative',
        '"Recipes" are computer-vision code samples.',
      ],
      ['neuralmagic/sparseml', 'hard_negative', '"Recipes" for neural network sparsification.'],
      ['craftzdog/react-native-animated-todo', 'easy_negative', 'Todo app.'],
    ],
  ],
  [
    'Markdown editor',
    'A desktop markdown editor with live preview and folders of notes.',
    [
      ['fynnfluegge/rocketnotes', 'positive', 'Markdown editor (with AI features).'],
      ['hakanu/pervane', 'positive', 'Plain-text note taking and markdown editor.'],
      [
        'prathamVaidya/supercode-tinymce-plugin',
        'hard_negative',
        'Source-code plugin for a rich text editor.',
      ],
      ['sbdh11/KarmaBot', 'easy_negative', 'Discord bot.'],
    ],
  ],
  [
    'Habit tracker',
    'Track daily habits, streaks and reminders.',
    [
      ['kb019/sprout', 'positive', 'Habit tracker in the terminal.'],
      [
        'DennisBauer/RecurringExpenseTracker',
        'hard_negative',
        'Tracks recurring expenses, not habits.',
      ],
      ['microsoft/AzUrlShortener', 'easy_negative', 'URL shortener.'],
    ],
  ],
  [
    'AI Discord bot',
    'A Discord bot that answers questions in channels using ChatGPT.',
    [
      ['TuringAI-Team/chatgpt-discord-bot', 'positive', 'AI-powered Discord bot.'],
      ['iTzArshia/GPT-Discord-Bot', 'positive', 'Discord bot using OpenAI models.'],
      ['father-bot/chatgpt_telegram_bot', 'hard_negative', 'Same idea on Telegram, not Discord.'],
      ['sbdh11/KarmaBot', 'hard_negative', 'Discord bot for music and utilities, no AI.'],
      ['rafsoh/dimeApp', 'easy_negative', 'Expense tracker.'],
    ],
  ],
  [
    'AI Telegram bot',
    'A Telegram bot that chats with users through GPT.',
    [
      ['father-bot/chatgpt_telegram_bot', 'positive', 'Telegram bot with ChatGPT.'],
      ['nalgeon/pokitoki', 'positive', 'AI Telegram bot.'],
      ['yesbhautik/Master-AI-BOT', 'positive', 'Telegram bot powered by GPT-4 Turbo.'],
      [
        'telegram-bot-sdk/telegram-bot-sdk',
        'hard_negative',
        'A PHP SDK for building bots, not a bot.',
      ],
      ['bmaroti9/Overmorrow', 'easy_negative', 'Weather app.'],
    ],
  ],
  [
    'Developer portfolio website',
    'A responsive personal portfolio site showing projects, skills and contact details.',
    [
      [
        'codewithsadee/vcard-personal-portfolio',
        'positive',
        'Responsive personal portfolio website.',
      ],
      ['bedimcode/responsive-portfolio-website-Alexa', 'positive', 'Responsive portfolio website.'],
      [
        'codebucks27/Next.js-Developer-Portfolio-Starter-Code',
        'positive',
        'Next.js portfolio website.',
      ],
      ['zivong/jekyll-theme-hamilton', 'hard_negative', 'Blog theme, not a portfolio.'],
      ['efchatz/pandora', 'easy_negative', 'Credential extraction tool.'],
    ],
  ],
  [
    'Online store',
    'An e-commerce shop with a product catalogue, cart, checkout and admin dashboard.',
    [
      ['evershopcommerce/evershop', 'positive', 'TypeScript e-commerce platform.'],
      ['sadmann7/skateshop', 'positive', 'Open-source e-commerce shop.'],
      ['ethanniser/NextFaster', 'positive', 'E-commerce template.'],
      [
        'AgriciDaniel/claude-seo',
        'hard_negative',
        'SEO skill for Claude Code; mentions e-commerce.',
      ],
      [
        'apify/apify-mcp-server',
        'hard_negative',
        'MCP server for scraping, including e-commerce sites.',
      ],
      ['rendercv/rendercv', 'easy_negative', 'Resume builder.'],
    ],
  ],
  [
    'Movie recommendation system',
    'Recommend movies based on what a user liked, using content-based filtering.',
    [
      [
        'inboxpraveen/Movie-Recommendation-System',
        'positive',
        'Content-based movie recommendations.',
      ],
      ['a-partovii/MovieDude', 'positive', 'Content-based movie recommendation system.'],
      ['devaldaki3/CineMatch', 'positive', 'Movie recommendation engine.'],
      [
        'vojay-dev/gemini-movie-detectives-api',
        'hard_negative',
        'Movie quiz game, not recommendations.',
      ],
      ['Aryia-Behroziuan/neurons', 'hard_negative', 'Notes on neural networks.'],
      ['Voldrix/Tellor', 'easy_negative', 'Kanban todo app.'],
    ],
  ],
  [
    'Realtime chat app',
    'Group chat with rooms, typing indicators and message history over WebSockets.',
    [
      ['fluxerapp/fluxer', 'positive', 'Instant messaging and VoIP chat app.'],
      ['adrianhajdin/project_chat_application', 'positive', 'Realtime chat application tutorial.'],
      ['minimaxir/simpleaichat', 'hard_negative', 'Python package for talking to LLM chat APIs.'],
      ['HKUDS/nanobot', 'hard_negative', 'Personal AI agent framework.'],
      ['sadanandpai/resume-builder', 'easy_negative', 'Resume builder.'],
    ],
  ],
  [
    'Stock price prediction',
    'Predict stock prices from historical data with an LSTM or transformer model.',
    [
      [
        'hungchun-lin/Stock-price-prediction-using-GAN',
        'positive',
        'Stock prediction with LSTM and GAN.',
      ],
      [
        'Soham-Deshpande/Stock-TFT',
        'positive',
        'Stock price prediction with a Temporal Fusion Transformer.',
      ],
      ['mltrev23/snp500_stock_prediction', 'positive', 'S&P 500 prediction with a transformer.'],
      ['Zproger/Aurum', 'hard_negative', 'Personal finance tracker, no prediction.'],
      ['kb019/sprout', 'easy_negative', 'Habit tracker.'],
    ],
  ],
  [
    'AI flashcard generator',
    'Turn lecture notes into flashcards and quizzes for spaced repetition.',
    [
      ['thomashirtz/zhongwen-anki', 'positive', 'Turns vocabulary into Anki flashcards.'],
      [
        'ArunKumar200510/Edu-Quest',
        'positive',
        'AI learning app with personalised quizzes and flashcards.',
      ],
      [
        'CaviraOSS/PageLM',
        'positive',
        'Turns study materials into learning aids (NotebookLM-like).',
      ],
      ['srid/neuron', 'hard_negative', 'Zettelkasten note-taking, no flashcards.'],
      ['Kyrela/FixTweetBot', 'easy_negative', 'Discord link-fixing bot.'],
      ['breezy-weather/breezy-weather', 'easy_negative', 'Weather app.'],
    ],
  ],
  [
    'Kanban board',
    'A drag-and-drop kanban board for tasks with columns and labels.',
    [
      ['ramazancetinkaya/todolist', 'positive', 'Kanban-based todo list application.'],
      ['Voldrix/Tellor', 'positive', 'Single-user kanban todo app.'],
      ['ganainy/VibeHired-ai', 'hard_negative', 'Job application tracker.'],
      ['AChep/keyguard-app', 'easy_negative', 'Password manager.'],
    ],
  ],
  [
    'Personal finance dashboard',
    'A self-hosted app showing net worth, budgets and income across accounts.',
    [
      ['Zproger/Aurum', 'positive', 'Self-hosted personal finance OS: net worth, budgets, income.'],
      ['letehaha/moneymatter', 'positive', 'Self-hosted budget tracker and personal finance app.'],
      ['mltrev23/snp500_stock_prediction', 'hard_negative', 'Finance, but stock prediction.'],
      ['datarobot/syftr', 'hard_negative', '"Budget" means compute budget.'],
    ],
  ],
];

const pairs = IDEAS.flatMap(([title, description, rows], i) =>
  rows.map(([repo, kind, reason], j) => ({
    id: `i${String(i + 1).padStart(2, '0')}-${j + 1}`,
    idea: { title, description },
    repo,
    similar: kind === 'positive',
    kind,
    reason,
  })),
);
writeFileSync(new URL('./pairs.json', import.meta.url), JSON.stringify(pairs, null, 2) + '\n');
const similar = pairs.filter((p) => p.similar).length;
console.log(`${pairs.length} pairs: ${similar} similar, ${pairs.length - similar} not similar`);
