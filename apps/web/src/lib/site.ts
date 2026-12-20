export const SITE_NAME = 'IdeaScope';

export interface NavItem {
  label: string;
  href: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Home', href: '/' },
  { label: 'Analyze', href: '/analyze' },
  { label: 'Benefits', href: '/#benefits' },
];

export interface Benefit {
  title: string;
  body: string;
}

export const BENEFITS: readonly Benefit[] = [
  {
    title: 'Measured uniqueness',
    body: 'Your idea is embedded and compared with tens of thousands of GitHub repos (and Reddit posts, when that source is enabled). The score comes from nearest-neighbour distances and local density, not an LLM guess.',
  },
  {
    title: 'Crowding trends',
    body: 'See how many similar projects appeared each quarter, so you know whether a space is emerging, saturated, or fading.',
  },
  {
    title: 'Evidence you can click',
    body: 'Every score links to the closest existing projects, so you can judge the overlap yourself.',
  },
  {
    title: 'Interview value',
    body: 'A transparent breakdown of how the project is likely to land in interviews, with the questions you should be ready for.',
  },
  {
    title: 'Risk, time and cost',
    body: 'Named risks, time estimates based on similar repos, and expected infrastructure costs for your stack.',
  },
  {
    title: 'Progress tracking',
    body: 'Connect your repo and see what similar finished projects have that yours is still missing.',
  },
];

export interface ExampleIdea {
  id: string;
  title: string;
  tagline: string;
  description: string;
  features: readonly string[];
  techStack: readonly string[];
}

export const EXAMPLE_IDEAS: readonly ExampleIdea[] = [
  {
    id: 'pdf-chat',
    title: 'Chat with your PDFs',
    tagline: 'A classic RAG app. How crowded is it?',
    description:
      'Upload PDF documents and ask questions about them; an LLM answers using retrieved passages, with citations to the pages.',
    features: ['PDF upload', 'semantic search', 'citations'],
    techStack: ['python', 'langchain', 'streamlit'],
  },
  {
    id: 'habit-tracker',
    title: 'Team habit tracker',
    tagline: 'Realtime, payments and an LLM: big scope?',
    description:
      'A collaborative habit tracker where teams track daily habits in real time, get email reminders and pay a monthly subscription through Stripe.',
    features: ['login', 'realtime leaderboard', 'email reminders'],
    techStack: ['next.js', 'postgres', 'openai'],
  },
  {
    id: 'mcp-postgres',
    title: 'MCP server for Postgres',
    tagline: 'An emerging space for AI tooling.',
    description:
      'A Model Context Protocol server that lets AI assistants query a Postgres database safely, with read-only mode, schema inspection tools and query limits.',
    features: ['schema inspection', 'read-only queries'],
    techStack: ['typescript', 'mcp', 'postgres'],
  },
  {
    id: 'url-shortener',
    title: 'URL shortener',
    tagline: 'Small, finishable, but is it memorable?',
    description:
      'Turn long links into short ones with custom aliases and click statistics, with a dashboard per user.',
    features: ['custom aliases', 'click analytics', 'QR codes'],
    techStack: ['next.js', 'redis'],
  },
  {
    id: 'movie-recommender',
    title: 'Movie recommender',
    tagline: 'Recommendations need data you may not have.',
    description:
      'Recommend movies based on what a user liked, using content-based filtering over plot summaries and genres.',
    features: ['ratings', 'similar movies', 'watchlist'],
    techStack: ['python', 'scikit-learn', 'fastapi'],
  },
  {
    id: 'stock-prediction',
    title: 'Stock price prediction',
    tagline: 'A common ML project. Does it stand out?',
    description:
      'Predict stock prices from historical data with an LSTM model and show the forecast on an interactive chart.',
    features: ['historical data import', 'forecast chart'],
    techStack: ['python', 'pytorch', 'react'],
  },
];
