import { describe, expect, it } from 'vitest';
import { contentHash } from './hash';
import { languageSignals, looksEnglish } from './language';

describe('contentHash', () => {
  it('ignores case and whitespace differences', () => {
    expect(contentHash('Hello   World\n')).toBe(contentHash('hello world'));
  });

  it('differs for different text and is 64 hex chars', () => {
    const h = contentHash('a');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toBe(contentHash('b'));
  });
});

const english =
  'This is a simple expense tracker built with React and Node. It lets you add expenses, ' +
  'group them by category and see a monthly chart of where your money goes. The backend ' +
  'stores data in Postgres and the frontend is deployed on Vercel. You can also export ' +
  'your data as CSV from the settings page, which is useful for taxes.';

const spanish =
  'Este proyecto es una aplicación para controlar los gastos personales. Permite agregar ' +
  'gastos, agruparlos por categoría y ver un gráfico mensual de dónde se va el dinero. El ' +
  'servidor guarda los datos en Postgres y la interfaz está desplegada en Vercel. También ' +
  'se pueden exportar los datos como CSV desde la página de ajustes, lo cual es útil.';

describe('looksEnglish', () => {
  it('accepts English prose', () => {
    expect(looksEnglish(english)).toBe(true);
  });

  it('rejects Spanish prose (Latin script, but Spanish stopwords win)', () => {
    const s = languageSignals(spanish);
    expect(s.latinShare).toBeGreaterThan(0.9);
    expect(s.otherLanguage).toBe('es');
    expect(looksEnglish(spanish)).toBe(false);
  });

  // Seen in the live crawl: an English README that is mostly feature lists has few
  // function words. The old fixed 6% threshold wrongly rejected it.
  it('accepts list-heavy technical English', () => {
    const listy = [
      'Interactive portfolio with AI chatbot and agentic RAG',
      'FastAPI backend',
      'Postgres pgvector search',
      'Redis cache',
      'Docker deploy',
      'GitHub Actions CI',
      'OpenTelemetry tracing',
      'Grafana dashboards',
      'Voice input',
      'Streaming responses',
      'Prompt injection defense',
      'Rate limiting',
      'JWT auth',
      'Admin panel',
      'Analytics',
      'CSV export',
      'Dark mode',
      'Mobile layout',
      'Automated evals',
      'LLMOps dashboard',
      'Next.js frontend',
      'Tailwind styling',
    ].join('\n');
    expect(languageSignals(listy).stopwordShare).toBeLessThan(0.06);
    expect(looksEnglish(listy)).toBe(true);
  });

  it('rejects Portuguese prose', () => {
    const pt =
      'Este projeto é um sistema de vendas com agentes de IA que atendem os clientes no ' +
      'WhatsApp. O painel mostra os dados do funil e permite configurar as respostas. Para ' +
      'rodar o projeto, configure as variáveis de ambiente e inicie o servidor com Docker. ' +
      'Não é necessário instalar nada além do Docker e do Node na sua máquina.';
    expect(languageSignals(pt).otherLanguage).toBe('pt');
    expect(looksEnglish(pt)).toBe(false);
  });

  it('labels a bilingual README by whichever language dominates', () => {
    const mostlyEnglish = `${english} ${english} Este proyecto es una aplicación para gastos.`;
    expect(looksEnglish(mostlyEnglish)).toBe(true);
  });

  it('rejects non-Latin scripts', () => {
    expect(looksEnglish('这是一个用于管理个人开支的应用程序，可以按类别分组并查看图表。')).toBe(
      false,
    );
  });

  it('accepts short English text without applying the stopword check', () => {
    expect(looksEnglish('Kanban board with drag and drop')).toBe(true);
  });

  it('rejects text with no letters', () => {
    expect(looksEnglish('1234 5678 !!!')).toBe(false);
  });
});
