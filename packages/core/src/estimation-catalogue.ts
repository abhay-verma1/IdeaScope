export const CATALOGUE_CHECKED_AT = '2026-10-28';
export type SourceQuality = 'official' | 'secondary' | 'unverified';
export type DeploymentPiece =
  | 'frontend'
  | 'api'
  | 'database'
  | 'cache_queue'
  | 'worker'
  | 'websocket'
  | 'object_storage'
  | 'gpu'
  | 'app_store';
export const DEPLOYMENT_PIECE_LABELS: Readonly<Record<DeploymentPiece, string>> = {
  frontend: 'Web frontend',
  api: 'API server',
  database: 'Database',
  cache_queue: 'Cache / queue (Redis)',
  worker: 'Background worker',
  websocket: 'WebSocket server',
  object_storage: 'File storage',
  gpu: 'GPU for model serving or training',
  app_store: 'Mobile app store release',
};
export type DataNeed = 'training_data' | 'usage_data' | 'scraped_data';
export interface Capability {
  label: string;
  weight: 0 | 1 | 2 | 3;
  pieces: readonly DeploymentPiece[];
  data?: DataNeed;
  terms: readonly string[];
  packages?: readonly string[];
}

export const CAPABILITIES = {
  database: {
    label: 'Database',
    weight: 0,
    pieces: ['api', 'database'],
    terms: ['database', 'postgres', 'postgresql', 'mysql', 'mongodb', 'sqlite', 'store data'],
    packages: [
      'pg',
      'postgres',
      'mysql2',
      'mongoose',
      'mongodb',
      'prisma',
      'drizzle-orm',
      'sqlalchemy',
      'psycopg2',
      'psycopg2-binary',
      'pymongo',
    ],
  },
  auth: {
    label: 'User accounts',
    weight: 1,
    pieces: ['api', 'database'],
    terms: [
      'login',
      'log in',
      'sign in',
      'sign up',
      'signup',
      'authentication',
      'oauth',
      'user accounts',
      'accounts',
      'profiles',
    ],
    packages: ['next-auth', 'passport', '@auth/core', 'lucia', 'django-allauth', 'flask-login'],
  },
  payments: {
    label: 'Payments',
    weight: 3,
    pieces: ['api', 'database'],
    terms: [
      'payment',
      'payments',
      'subscription',
      'subscriptions',
      'checkout',
      'billing',
      'paywall',
      'invoice',
      'invoices',
    ],
    packages: ['stripe', '@stripe/stripe-js', 'razorpay', 'paypal-rest-sdk'],
  },
  realtime: {
    label: 'Realtime updates',
    weight: 3,
    pieces: ['api', 'websocket', 'cache_queue'],
    terms: [
      'realtime',
      'real-time',
      'real time',
      'live updates',
      'live sync',
      'websocket',
      'websockets',
      'multiplayer',
      'collaborative',
      'live chat',
    ],
    packages: [
      'socket.io',
      'socket.io-client',
      'ws',
      'pusher',
      'ably',
      'channels',
      'python-socketio',
    ],
  },
  llm: {
    label: 'LLM calls',
    weight: 2,
    pieces: ['api'],
    terms: [
      'llm',
      'llms',
      'gpt',
      'chatgpt',
      'language model',
      'rag',
      'chatbot',
      'ai assistant',
      'generative ai',
      'langchain',
      'prompt',
      'prompts',
    ],
    packages: [
      'openai',
      '@anthropic-ai/sdk',
      'anthropic',
      'langchain',
      '@langchain/core',
      'llama-index',
      '@google/generative-ai',
    ],
  },
  ml_training: {
    label: 'Training a model',
    weight: 3,
    pieces: ['worker', 'gpu'],
    data: 'training_data',
    terms: [
      'train a model',
      'training a model',
      'train the model',
      'fine-tune',
      'fine-tuning',
      'finetune',
      'classifier',
      'deep learning',
      'neural network',
      'computer vision',
      'object detection',
      'image classification',
      'pytorch',
      'tensorflow',
    ],
    packages: ['torch', 'tensorflow', 'keras', 'scikit-learn', 'transformers', 'ultralytics'],
  },
  model_serving: {
    label: 'Self-hosted model',
    weight: 3,
    pieces: ['gpu'],
    terms: [
      'ollama',
      'llama',
      'self-hosted model',
      'local llm',
      'local model',
      'stable diffusion',
      'whisper',
    ],
    packages: ['ollama', 'vllm', 'llama-cpp-python', 'diffusers'],
  },
  scraping: {
    label: 'Web scraping',
    weight: 2,
    pieces: ['worker', 'cache_queue'],
    data: 'scraped_data',
    terms: [
      'scrape',
      'scrapes',
      'scraping',
      'scraper',
      'crawler',
      'crawl',
      'crawling',
      'puppeteer',
      'selenium',
      'beautifulsoup',
    ],
    packages: ['puppeteer', 'cheerio', 'selenium', 'beautifulsoup4', 'scrapy', 'crawlee'],
  },
  mobile: {
    label: 'Mobile app',
    weight: 3,
    pieces: ['app_store'],
    terms: ['mobile app', 'android', 'ios', 'react native', 'flutter', 'expo', 'swiftui'],
    packages: ['react-native', 'expo'],
  },
  file_upload: {
    label: 'File uploads',
    weight: 1,
    pieces: ['api', 'object_storage'],
    terms: ['upload', 'uploads', 'file upload', 'attachments', 'pdf', 'pdfs', 'documents'],
    packages: ['multer', 'formidable', '@aws-sdk/client-s3', 'boto3', 'pypdf', 'pdf-parse'],
  },
  search: {
    label: 'Search',
    weight: 1,
    pieces: ['api', 'database'],
    terms: [
      'full-text search',
      'search engine',
      'semantic search',
      'vector search',
      'elasticsearch',
      'meilisearch',
      'algolia',
      'embeddings',
    ],
    packages: [
      'meilisearch',
      '@elastic/elasticsearch',
      'algoliasearch',
      'chromadb',
      'faiss-cpu',
      'pgvector',
    ],
  },
  notifications: {
    label: 'Notifications',
    weight: 1,
    pieces: ['api', 'worker'],
    terms: [
      'notification',
      'notifications',
      'email alerts',
      'reminders',
      'reminder',
      'sms',
      'newsletter',
      'push notifications',
    ],
    packages: ['nodemailer', 'resend', '@sendgrid/mail', 'twilio', 'web-push'],
  },
  maps: {
    label: 'Maps and location',
    weight: 1,
    pieces: [],
    terms: ['map', 'maps', 'geolocation', 'gps', 'location-based', 'nearby'],
    packages: ['leaflet', 'react-leaflet', 'mapbox-gl', '@react-google-maps/api', 'geopy'],
  },
  recommendations: {
    label: 'Recommendations',
    weight: 2,
    pieces: ['api', 'database'],
    data: 'usage_data',
    terms: [
      'recommendation',
      'recommendations',
      'recommend',
      'recommends',
      'recommender',
      'personalized',
      'personalised',
    ],
  },
  media: {
    label: 'Audio / video streaming',
    weight: 3,
    pieces: ['api', 'object_storage', 'websocket'],
    terms: [
      'video streaming',
      'live stream',
      'livestream',
      'video call',
      'video calls',
      'webrtc',
      'audio streaming',
      'transcoding',
    ],
    packages: [
      'simple-peer',
      'mediasoup',
      'livekit-client',
      'hls.js',
      'ffmpeg-python',
      'fluent-ffmpeg',
    ],
  },
  background_jobs: {
    label: 'Background jobs',
    weight: 1,
    pieces: ['worker', 'cache_queue'],
    terms: [
      'background job',
      'background jobs',
      'job queue',
      'queue',
      'cron',
      'scheduled',
      'scheduler',
    ],
    packages: ['bullmq', 'bull', 'celery', 'rq', 'agenda', 'node-cron', 'apscheduler'],
  },
} as const satisfies Record<string, Capability>;

export type CapabilityId = keyof typeof CAPABILITIES;
export const CAPABILITY_IDS = Object.keys(CAPABILITIES) as CapabilityId[];

export type ServiceAccess = 'free_tier' | 'usage_billed' | 'paid_only' | 'approval_required';

export interface LlmPrice {
  kind: 'llm';
  model: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

export interface UnitPrice {
  kind: 'unit';
  unit: string;
  usdPerUnit: number;
}

export interface Service {
  label: string;
  access: ServiceAccess;
  note: string;
  price: LlmPrice | UnitPrice | null;
  implies?: CapabilityId;
  source: string;
  quality: SourceQuality;
  terms: readonly string[];
  packages?: readonly string[];
}

export const SERVICES = {
  anthropic: {
    label: 'Anthropic API (Claude)',
    access: 'usage_billed',
    note: 'Billed per token. Claude Haiku 5.5: $0.10 input / $0.50 output per million tokens.',
    price: {
      kind: 'llm',
      model: 'Claude Haiku 5.5',
      inputPerMillionUsd: 0.1,
      outputPerMillionUsd: 0.5,
    },
    implies: 'llm',
    source: 'https://platform.claude.com/docs/en/about-claude/pricing',
    quality: 'official',
    terms: ['claude', 'anthropic'],
    packages: ['@anthropic-ai/sdk', 'anthropic'],
  },
  openai: {
    label: 'OpenAI API',
    access: 'usage_billed',
    note: 'Billed per token. GPT-5.4 mini: $0.75 input / $4.50 output per million tokens.',
    price: {
      kind: 'llm',
      model: 'GPT-5.4 mini',
      inputPerMillionUsd: 0.75,
      outputPerMillionUsd: 4.5,
    },
    implies: 'llm',
    source: 'https://openai.com/api/pricing/',
    quality: 'secondary',
    terms: ['openai', 'gpt', 'chatgpt', 'gpt-4', 'gpt-5', 'dall-e'],
    packages: ['openai'],
  },
  gemini: {
    label: 'Google Gemini API',
    access: 'free_tier',
    note: 'Has a rate-limited free tier; paid usage is billed per token. Price not in the catalogue.',
    price: null,
    implies: 'llm',
    source: 'https://ai.google.dev/pricing',
    quality: 'unverified',
    terms: ['gemini'],
    packages: ['@google/generative-ai', '@google/genai', 'google-generativeai', 'google-genai'],
  },
  stripe: {
    label: 'Stripe',
    access: 'usage_billed',
    note: 'No monthly fee; a fee per successful payment (2.9% + $0.30 for US cards). Scales with revenue, so not in the monthly totals.',
    price: null,
    implies: 'payments',
    source: 'https://stripe.com/pricing',
    quality: 'unverified',
    terms: ['stripe'],
    packages: ['stripe', '@stripe/stripe-js'],
  },
  x_api: {
    label: 'X (Twitter) API',
    access: 'paid_only',
    note: 'Pay-per-use since Feb 2026; the free tier is closed to new developers. About $0.005 per post read.',
    price: { kind: 'unit', unit: 'post read', usdPerUnit: 0.005 },
    source: 'https://docs.x.com/x-api/getting-started/pricing',
    quality: 'secondary',
    terms: ['twitter', 'tweets', 'tweet', 'x api', 'x.com'],
    packages: ['twitter-api-v2', 'tweepy'],
  },
  reddit_api: {
    label: 'Reddit API',
    access: 'approval_required',
    note: 'New Data API access needs Reddit’s approval (since Nov 2025); the free tier is non-commercial only.',
    price: null,
    source: 'https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki',
    quality: 'secondary',
    terms: ['reddit', 'subreddit', 'subreddits'],
    packages: ['praw', 'snoowrap'],
  },
  spotify: {
    label: 'Spotify Web API',
    access: 'approval_required',
    note: 'Development mode only serves a short allow-list of users; wider access needs Spotify’s approval.',
    price: null,
    source: 'https://developer.spotify.com/documentation/web-api/concepts/quota-modes',
    quality: 'unverified',
    terms: ['spotify'],
    packages: ['spotipy', 'spotify-web-api-node'],
  },
  github_api: {
    label: 'GitHub API',
    access: 'free_tier',
    note: '5,000 requests/hour with a token; search is limited to 30 requests/minute.',
    price: null,
    source: 'https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api',
    quality: 'official',
    terms: ['github api', 'github repos', 'github repositories', 'pull requests'],
    packages: ['@octokit/core', '@octokit/rest', 'octokit', 'pygithub'],
  },
  youtube_api: {
    label: 'YouTube Data API',
    access: 'free_tier',
    note: 'Free daily quota (10,000 units by default); more quota needs an application to Google.',
    price: null,
    source: 'https://developers.google.com/youtube/v3/getting-started#quota',
    quality: 'unverified',
    terms: ['youtube'],
    packages: ['googleapis', 'google-api-python-client', 'youtube-transcript-api'],
  },
  google_maps: {
    label: 'Google Maps Platform',
    access: 'free_tier',
    note: 'A monthly free usage cap per API, then billed per request; needs a billing account.',
    price: null,
    implies: 'maps',
    source: 'https://mapsplatform.google.com/pricing/',
    quality: 'unverified',
    terms: ['google maps', 'places api'],
    packages: ['@react-google-maps/api', '@googlemaps/js-api-loader', 'googlemaps'],
  },
  mapbox: {
    label: 'Mapbox',
    access: 'free_tier',
    note: 'Free monthly map loads, then billed per load.',
    price: null,
    implies: 'maps',
    source: 'https://www.mapbox.com/pricing',
    quality: 'unverified',
    terms: ['mapbox'],
    packages: ['mapbox-gl', 'react-map-gl'],
  },
  openweather: {
    label: 'OpenWeather API',
    access: 'free_tier',
    note: 'Free plan with a daily call limit; higher limits are paid.',
    price: null,
    source: 'https://openweathermap.org/price',
    quality: 'unverified',
    terms: ['weather', 'forecast', 'openweather'],
  },
  twilio: {
    label: 'Twilio (SMS)',
    access: 'usage_billed',
    note: 'Billed per message after the trial credit. Price not in the catalogue.',
    price: null,
    implies: 'notifications',
    source: 'https://www.twilio.com/en-us/sms/pricing/us',
    quality: 'unverified',
    terms: ['twilio', 'sms', 'whatsapp'],
    packages: ['twilio'],
  },
  email: {
    label: 'Email sending (Resend, SendGrid…)',
    access: 'free_tier',
    note: 'Free tiers cover a few thousand emails a month.',
    price: null,
    implies: 'notifications',
    source: 'https://resend.com/pricing',
    quality: 'unverified',
    terms: ['email', 'emails', 'resend', 'sendgrid', 'mailgun'],
    packages: ['resend', '@sendgrid/mail', 'nodemailer', 'mailgun.js'],
  },
  firebase: {
    label: 'Firebase',
    access: 'free_tier',
    note: 'Free Spark plan with daily limits; some products need the pay-as-you-go plan.',
    price: null,
    source: 'https://firebase.google.com/pricing',
    quality: 'unverified',
    terms: ['firebase', 'firestore'],
    packages: ['firebase', 'firebase-admin'],
  },
  supabase: {
    label: 'Supabase',
    access: 'free_tier',
    note: 'Free projects pause after a week without activity.',
    price: null,
    implies: 'database',
    source: 'https://supabase.com/pricing',
    quality: 'unverified',
    terms: ['supabase'],
    packages: ['@supabase/supabase-js', 'supabase'],
  },
  pinecone: {
    label: 'Pinecone',
    access: 'free_tier',
    note: 'Free starter tier with storage limits.',
    price: null,
    implies: 'search',
    source: 'https://www.pinecone.io/pricing/',
    quality: 'unverified',
    terms: ['pinecone'],
    packages: ['@pinecone-database/pinecone', 'pinecone', 'pinecone-client'],
  },
} as const satisfies Record<string, Service>;

export type ServiceId = keyof typeof SERVICES;
export const SERVICE_IDS = Object.keys(SERVICES) as ServiceId[];

export interface HostingPrice {
  label: string;
  freeNote: string | null;
  paidMonthlyUsd: number | null;
  paidNote: string;
  source: string;
  quality: SourceQuality;
}

export const HOSTING = {
  frontend: {
    label: 'Web frontend (Vercel)',
    freeNote: 'Hobby plan is free but non-commercial.',
    paidMonthlyUsd: 20,
    paidNote: 'Pro plan, per team member.',
    source: 'https://vercel.com/pricing',
    quality: 'unverified',
  },
  container: {
    label: 'Container (Render)',
    freeNote:
      'Free web services sleep after 15 minutes idle, so the first request after a pause is slow.',
    paidMonthlyUsd: 7,
    paidNote: 'Starter instance (512 MB RAM), always on.',
    source: 'https://render.com/pricing',
    quality: 'secondary',
  },
  database: {
    label: 'Postgres (Neon)',
    freeNote: 'Free plan: 1 GB storage and 100 compute-hours a month per project.',
    paidMonthlyUsd: null,
    paidNote: 'Launch plan is pay-as-you-go at $0.106 per compute-hour, no minimum.',
    source: 'https://neon.com/pricing',
    quality: 'official',
  },
  cache_queue: {
    label: 'Redis (Upstash)',
    freeNote: 'Free plan: 500K commands a month, 250 MB.',
    paidMonthlyUsd: null,
    paidNote: 'Pay-as-you-go at $0.20 per 100K commands.',
    source: 'https://upstash.com/pricing/redis',
    quality: 'official',
  },
  object_storage: {
    label: 'File storage',
    freeNote: 'Small projects fit in free tiers (e.g. Cloudflare R2, Supabase Storage).',
    paidMonthlyUsd: null,
    paidNote: 'Billed per GB stored and transferred.',
    source: 'https://developers.cloudflare.com/r2/pricing/',
    quality: 'unverified',
  },
  gpu: {
    label: 'GPU hosting',
    freeNote: null,
    paidMonthlyUsd: null,
    paidNote:
      'Billed per GPU-hour; no free tier for always-on serving. Price not in the catalogue.',
    source: 'https://modal.com/pricing',
    quality: 'unverified',
  },
} as const satisfies Record<string, HostingPrice>;

export const REDIS_FREE_COMMANDS_PER_MONTH = 500_000;
export const REDIS_USD_PER_100K_COMMANDS = 0.2;

export const PACKAGE_TO_CAPABILITIES: ReadonlyMap<string, readonly CapabilityId[]> = invert(
  CAPABILITY_IDS.map((id) => [id, (CAPABILITIES[id] as Capability).packages ?? []] as const),
);
export const PACKAGE_TO_SERVICES: ReadonlyMap<string, readonly ServiceId[]> = invert(
  SERVICE_IDS.map((id) => [id, (SERVICES[id] as Service).packages ?? []] as const),
);

function invert<Id extends string>(
  entries: readonly (readonly [Id, readonly string[]])[],
): Map<string, Id[]> {
  const map = new Map<string, Id[]>();
  for (const [id, packages] of entries) {
    for (const p of packages) map.set(p, [...(map.get(p) ?? []), id]);
  }
  return map;
}
